#!/usr/bin/env node
/**
 * 把一条「误判 / 漏判反馈」Issue 导出为 data/issues/issue-<编号>.json（供分析与后续模型训练）。
 *
 * 手动触发，只读 Issue，不自动执行；Issue 字段一律视为不可信文本，只经解析器提取白名单字段。
 * 隐私拦截：
 * - 隐私确认未勾选 / 正文片段超过 300 字：默认拒绝，确认后可加 --force；
 * - 片段或理由里疑似含手机号 / 邮箱：始终拒绝（--force 也不跳过），请先编辑 Issue 脱敏。
 *
 * 用法：
 *   node scripts/export-issue.js 12
 *   node scripts/export-issue.js https://github.com/Ayatme/Zhihu-AI-Blocker/issues/12
 *   node scripts/export-issue.js 12 --force
 *   node scripts/export-issue.js --body issue-body.md --out data/issues/issue-local.json
 *
 * 环境变量：GITHUB_TOKEN（Actions 里用 secrets.GITHUB_TOKEN；本地可选，提高 API 限额）
 * 本地网络需要代理时：node --use-env-proxy scripts/export-issue.js 12（Node 22+）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const core = require('./issue-triage-core.js');

require('../src/detector/lexicon.js');
require('../src/detector/features.js');
require('../src/detector/scorer.js');

const ZAB = globalThis.ZAB;
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'data', 'issues');
const DEFAULT_DOM = { boldCount: 0, listItemCount: 0, headingCount: 0 };
const MAX_REASON = 500;
const MAX_TITLE = 200;
const MAX_ENV = 120;
const MAX_LABELS = 12;
// 与 scripts/issue-triage-core.js 的提醒保持一致：手机号（含 +86）或邮箱
const SENSITIVE = /(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

function usage() {
  return [
    '用法：node scripts/export-issue.js <Issue 编号或链接> [--force] [--out <文件>]',
    '      node scripts/export-issue.js --body <表单正文 .md 文件> [--out <文件>]',
    '',
    '选项：',
    '  --force      跳过隐私确认 / 300 字上限检查（写入 forced: true；手机号 / 邮箱仍会拦截）',
    '  --out <文件> 自定义输出路径（默认 data/issues/issue-<编号>.json）',
    '',
    '环境变量：GITHUB_TOKEN（可选，提高 GitHub API 限额）'
  ].join('\n');
}

function parseArgs(argv) {
  const out = { ref: '', bodyFile: '', outFile: '', force: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--force') out.force = true;
    else if (a === '--body') {
      out.bodyFile = argv[++i] || '';
      if (!out.bodyFile) throw new Error('--body 后面需要文件路径');
    } else if (a.indexOf('--body=') === 0) out.bodyFile = a.slice(7);
    else if (a === '--out') {
      out.outFile = argv[++i] || '';
      if (!out.outFile) throw new Error('--out 后面需要文件路径');
    } else if (a.indexOf('--out=') === 0) out.outFile = a.slice(6);
    else if (!out.ref) out.ref = a;
    else throw new Error('多余的参数：' + a);
  }
  if (out.help) return out;
  if (!out.bodyFile && !out.ref) throw new Error('缺少 Issue 编号/链接，或 --body 文件');
  if (out.bodyFile && out.ref) throw new Error('Issue 编号/链接与 --body 只能二选一');
  return out;
}

function readVersion() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    return String(m.version || '');
  } catch (e) {
    return '';
  }
}

function clip(value, max) {
  const s = String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function normalizeLabels(labels) {
  const allowed = new Set(core.LABELS.map((l) => l.name));
  const out = [];
  (labels || []).forEach((l) => {
    const name = typeof l === 'string' ? l : l && l.name;
    if (allowed.has(name) && out.indexOf(name) === -1 && out.length < MAX_LABELS) out.push(name);
  });
  return out;
}

/**
 * 只基于 Issue 对象构建导出记录（不写文件、不联网）。
 * 返回 { ok, blocking, needsForce, warnings, record }：
 * - blocking：始终拒绝（模板不对、类型不支持、缺片段、疑似含手机号 / 邮箱）
 * - needsForce：默认拒绝，--force 可跳过（隐私确认未勾选、片段超过 300 字）
 * - warnings：写入 record.warnings 的提醒（非知乎链接、截断等）
 */
function buildExport(issue, opts) {
  const src = issue || {};
  const force = !!(opts && opts.force);
  const now = opts && opts.now ? opts.now : new Date();
  const exportedAt = now instanceof Date ? now.toISOString() : String(now);
  const parsed = core.parseIssueBody(src.body || '');

  const blocking = [];
  const needsForce = [];
  const warnings = [];

  if (src.pull_request || src.pull_request_url) blocking.push('这是 Pull Request，不是 Issue');

  if (parsed.template !== 'sample') {
    blocking.push('仅支持「误判 / 漏判反馈」表单（sample_report.yml）的 Issue');
  } else {
    if (!parsed.kind) blocking.push('类型缺失或不在模板选项内');
    else if (parsed.expect !== 'ai' && parsed.expect !== 'human') {
      blocking.push('类型为「页面结构异常 / 其他」，不导出为样本数据');
    }
    if (!parsed.snippet) blocking.push('缺少正文片段');
    if (SENSITIVE.test(parsed.snippet) || SENSITIVE.test(parsed.reason)) {
      blocking.push('正文片段或判定理由中疑似含手机号 / 邮箱，请先编辑 Issue 脱敏（--force 也不会跳过此项）');
    }
    if (!parsed.privacyChecked) {
      needsForce.push('隐私确认未勾选（核对片段已脱敏后可加 --force）');
    }
    if (parsed.snippet.length > core.MAX_SNIPPET) {
      needsForce.push('正文片段 ' + parsed.snippet.length + ' 字，超过 ' + core.MAX_SNIPPET + ' 字上限（--force 会截断到 ' + core.MAX_SNIPPET + ' 字）');
    }
    (parsed.warnings || []).forEach((w) => warnings.push(w));
  }

  const blocked = blocking.length > 0 || (needsForce.length > 0 && !force);
  if (blocked) {
    return { ok: false, blocking, needsForce: force ? [] : needsForce, warnings, record: null };
  }

  const snippet = parsed.snippet.length > core.MAX_SNIPPET ? parsed.snippet.slice(0, core.MAX_SNIPPET) : parsed.snippet;
  const reasonRaw = String(parsed.reason || '').replace(/\r\n?/g, '\n').trim();
  const reason = clip(reasonRaw, MAX_REASON);
  if (reasonRaw.length > MAX_REASON) warnings.push('判定理由 ' + reasonRaw.length + ' 字，已截断到 ' + MAX_REASON + ' 字');
  if (snippet !== parsed.snippet) warnings.push('正文片段已按 300 字上限截断');
  // 去重，保持原顺序
  const uniqWarnings = warnings.filter((w, i) => warnings.indexOf(w) === i);

  const scored = ZAB.scorer.score(snippet, DEFAULT_DOM);
  const number = Number(src.number) > 0 ? Number(src.number) : null;
  const issueUrl = src.html_url || (number ? 'https://github.com/' + core.REPO + '/issues/' + number : '');
  const record = {
    schema: 1,
    source: 'github_issue',
    repo: core.REPO,
    issue: number,
    issue_url: issueUrl,
    issue_title: core.oneLine(src.title, MAX_TITLE),
    issue_state: String(src.state || ''),
    labels: normalizeLabels(src.labels),
    exported_at: exportedAt,
    kind: parsed.kindRaw,
    category: parsed.kindLabel,
    label: parsed.expect,
    page_type: parsed.pageTypeValid || '',
    url: parsed.urlZhihu || '',
    snippet: snippet,
    snippet_length: snippet.length,
    snippet_hash: ZAB.features.hashText(snippet),
    reason: reason,
    env: clip(parsed.env, MAX_ENV),
    privacy_checked: !!parsed.privacyChecked,
    forced: force,
    warnings: uniqWarnings,
    baseline: {
      extension_version: readVersion(),
      threshold: ZAB.scorer.DEFAULT_THRESHOLD,
      score: scored.score,
      raw: scored.raw,
      signals: (scored.signals || []).map((s) => ({ id: s.id, label: s.label, delta: s.delta }))
    }
  };

  return { ok: true, blocking: [], needsForce: [], warnings: uniqWarnings, record };
}

async function fetchIssue(ref, token) {
  const url = 'https://api.github.com/repos/' + ref.repo + '/issues/' + ref.number;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Zhihu-AI-Blocker-export'
  };
  if (token) headers.Authorization = 'Bearer ' + token;

  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new Error(
      '请求 GitHub API 失败：' +
        e.message +
        '\n本地网络若需要代理，可试 node --use-env-proxy scripts/export-issue.js ...，或把 Issue 正文另存为文件用 --body。'
    );
  }
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      if (j && j.message) detail = '：' + j.message;
    } catch (e) {
      /* ignore */
    }
    throw new Error('GitHub API ' + res.status + detail);
  }
  return res.json();
}

async function loadIssue(args) {
  if (args.bodyFile) {
    return {
      number: 0,
      title: '本地表单正文',
      body: fs.readFileSync(args.bodyFile, 'utf8'),
      labels: [],
      html_url: '',
      state: ''
    };
  }
  const ref = core.parseIssueRef(args.ref);
  if (ref.repo.toLowerCase() !== core.REPO.toLowerCase()) {
    throw new Error('只支持导出本仓库 ' + core.REPO + ' 的 Issue，收到：' + ref.repo);
  }
  return fetchIssue(ref, process.env.GITHUB_TOKEN || '');
}

function outPathFor(issue, args) {
  if (args.outFile) return path.resolve(process.cwd(), args.outFile);
  const number = Number(issue.number) > 0 ? Number(issue.number) : 0;
  return path.join(OUT_DIR, number ? 'issue-' + number + '.json' : 'issue-local.json');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  const issue = await loadIssue(args);
  const result = buildExport(issue, { force: args.force });

  if (!result.ok) {
    const lines = [];
    const num = Number(issue.number) > 0 ? '#' + issue.number : '（本地表单正文）';
    lines.push('不能导出 Issue ' + num + '：');
    result.blocking.forEach((m) => lines.push('- ' + m));
    result.needsForce.forEach((m) => lines.push('- ' + m));
    if (result.needsForce.length) lines.push('确认片段已脱敏且符合 300 字上限后，可加 --force 重新导出。');
    throw new Error(lines.join('\n'));
  }

  const outPath = outPathFor(issue, args);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(result.record, null, 2) + '\n', 'utf8');
  const rel = path.relative(ROOT, outPath);
  const shown = rel && rel.indexOf('..') !== 0 ? rel.replace(/\\/g, '/') : outPath;
  const r = result.record;
  const num = r.issue ? '#' + r.issue : '（本地）';
  console.log(
    '[zab-export] 已写入 ' +
      shown +
      '（Issue ' +
      num +
      '，' +
      r.category +
      '，期望 ' +
      r.label +
      '，基线得分 ' +
      r.baseline.score +
      '，阈值 ' +
      r.baseline.threshold +
      '，提醒 ' +
      r.warnings.length +
      ' 条）'
  );
  if (r.warnings.length) r.warnings.forEach((w) => console.log('  提醒：' + core.oneLine(w, 200)));
}

module.exports = {
  buildExport,
  SENSITIVE,
  MAX_REASON,
  parseArgs,
  outPathFor,
  clip
};

if (require.main === module) {
  main().catch((e) => {
    console.error('错误：' + (e && e.message ? e.message : String(e)));
    process.exitCode = 1;
  });
}
