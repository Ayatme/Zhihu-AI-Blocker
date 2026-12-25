#!/usr/bin/env node
/**
 * 维护者分诊脚本：读取一条 GitHub Issue（或本地保存的表单正文），
 * 用当前规则复现得分与信号，并给出可粘贴到 tests/fixtures.js 的回归样例骨架。
 *
 * 只读：不写 Issue、不写仓库、不发评论。Issue 正文只作为不可信数据交给解析器和打分器。
 *
 * 用法：
 *   node scripts/triage.js 12
 *   node scripts/triage.js 12 --json
 *   node scripts/triage.js https://github.com/Ayatme/Zhihu-AI-Blocker/issues/12
 *   node scripts/triage.js --body path/to/issue-body.md
 *
 * 说明：
 * - 公开仓库不设 GITHUB_TOKEN 也能读 Issue（每小时 60 次限额）；设 GITHUB_TOKEN 可提高限额。
 * - 本地网络需要代理时：node --use-env-proxy scripts/triage.js 12（Node 22+ 支持 --use-env-proxy），
 *   或把 Issue 正文另存为文件后走 --body（完全离线）。
 */
'use strict';

const fs = require('fs');
const core = require('./issue-triage-core.js');
require('../src/detector/lexicon.js');
require('../src/detector/features.js');
require('../src/detector/scorer.js');

const ZAB = globalThis.ZAB;

function usage() {
  return [
    '用法：node scripts/triage.js <Issue 编号或链接> [--json]',
    '      node scripts/triage.js --body <表单正文 .md 文件> [--json]',
    '',
    '示例：',
    '  node scripts/triage.js 12',
    '  node scripts/triage.js https://github.com/Ayatme/Zhihu-AI-Blocker/issues/12',
    '  node scripts/triage.js --body .\\issue-12.md',
    '',
    '环境变量：GITHUB_TOKEN（可选，提高 GitHub API 限额）'
  ].join('\n');
}

function parseArgs(argv) {
  const out = { ref: '', bodyFile: '', json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--json') out.json = true;
    else if (a === '--body') {
      out.bodyFile = argv[++i] || '';
      if (!out.bodyFile) throw new Error('--body 后面需要文件路径');
    } else if (a.indexOf('--body=') === 0) out.bodyFile = a.slice(7);
    else if (!out.ref) out.ref = a;
    else throw new Error('多余的参数：' + a);
  }
  if (!out.help && !out.bodyFile && !out.ref) throw new Error('缺少 Issue 编号/链接，或 --body 文件');
  if (out.bodyFile && out.ref) throw new Error('Issue 编号/链接与 --body 只能二选一');
  return out;
}

async function fetchIssue(ref, token) {
  const url = 'https://api.github.com/repos/' + ref.repo + '/issues/' + ref.number;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Zhihu-AI-Blocker-triage'
  };
  if (token) headers.Authorization = 'Bearer ' + token;

  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new Error(
      '请求 GitHub API 失败：' +
        e.message +
        '\n本地网络若需要代理，可试 node --use-env-proxy scripts/triage.js ...，或把 Issue 正文另存为文件用 --body。'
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
    let hint = '';
    if (res.status === 403) hint = '（可能是 API 限流，可设置 GITHUB_TOKEN）';
    if (res.status === 404) hint = '（Issue 不存在，或仓库/Issue 不可公开访问）';
    throw new Error('GitHub API ' + res.status + detail + hint);
  }
  return res.json();
}

function loadIssue(args) {
  if (args.bodyFile) {
    const body = fs.readFileSync(args.bodyFile, 'utf8');
    return {
      number: 0,
      title: '本地表单正文',
      body: body,
      labels: [],
      html_url: '',
      state: ''
    };
  }
  const ref = core.parseIssueRef(args.ref);
  return fetchIssue(ref, process.env.GITHUB_TOKEN || '');
}

function issueLabelNames(issue) {
  return (issue.labels || [])
    .map((l) => (typeof l === 'string' ? l : l && l.name))
    .filter(Boolean);
}

function describeExpect(expect) {
  if (expect === 'ai') return 'AI（应被隐藏）';
  if (expect === 'human') return '真人（不应被隐藏）';
  return '不确定';
}

function jsString(value) {
  return (
    "'" +
    String(value)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\t/g, '\\t')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029') +
    "'"
  );
}

function reproduceVerdict(parsed, scored, threshold) {
  if (!scored) return '';
  const below = scored.score < threshold;
  if (parsed.expect === 'ai') {
    if (parsed.kindLabel === '平台标注') {
      return below
        ? '平台标注未识别：正文本身也低于阈值；优先检查 content.js 的标注识别（元信息区短文本 / title / aria-label / data-tooltip）与真实 DOM'
        : '正文已达到阈值，但用户看到的是「平台标注未识别」：检查平台标注识别路径是否漏掉了该节点，或该条是否走了规则分支';
    }
    if (below) return '漏判可复现：当前规则分数低于阈值';
    return '片段本身已达到阈值：漏判更可能来自页面结构、信息流摘要截断、最小正文长度（默认 100 字）或标注识别路径，请对照真实页面';
  }
  if (parsed.expect === 'human') {
    if (!below) return '误判可复现：当前规则分数达到或超过阈值';
    return '片段本身低于阈值：误判可能因页面全文与片段不同、DOM 特征或平台标注直屏蔽导致；请对照真实页面（平台标注条目点「恢复显示」不会记入误判样本）';
  }
  return '页面结构 / 其他：不按正文判分，优先检查选择器与卡片结构';
}

function renderText(issue, plan, scored, stub) {
  const p = plan.parsed;
  const threshold = ZAB.scorer.DEFAULT_THRESHOLD;
  const labels = issueLabelNames(issue);
  const lines = [];

  lines.push('=== Issue #' + (issue.number || '本地') + ' 分诊摘要 ===');
  lines.push('标题：' + core.oneLine(issue.title, 120));
  if (issue.html_url) lines.push('链接：' + core.oneLine(issue.html_url, 200));
  lines.push('现有标签：' + (labels.join('、') || '（无）'));
  const plus = plan.add.length ? '+' + plan.add.join(' +') : '（无）';
  const minus = plan.remove.length ? '；-' + plan.remove.join(' -') : '';
  lines.push('自动分诊：' + plus + minus);
  lines.push('');

  if (p.template === 'sample') {
    lines.push('模板：误判 / 漏判反馈 → 样本 · ' + (p.kindLabel || '待分类') + ' · 期望 ' + describeExpect(p.expect));
    lines.push('页面类型：' + (p.pageTypeValid || '（缺失或不在模板选项内）'));
    if (p.urlZhihu) lines.push('页面链接：' + core.oneLine(p.urlZhihu, 220));
    else if (p.url) lines.push('页面链接：' + core.oneLine(p.url, 220) + '（非知乎域名，已忽略）');
    if (p.env) lines.push('环境：' + core.oneLine(p.env, 100));
    lines.push('信息完整性：' + (plan.complete ? '必填字段齐全' : '缺少 ' + plan.missing.join('、')));
    if (!p.privacyChecked) lines.push('隐私确认：未勾选或未识别到勾选（表单里通常已强制勾选，需人工核对）');
  } else if (p.template === 'feature') {
    lines.push('模板：功能建议' + (p.area ? '（' + p.area + '）' : ''));
    lines.push('信息完整性：' + (plan.complete ? '必填字段齐全' : '缺少 ' + plan.missing.join('、')));
    lines.push('参与意愿：' + (p.contribute ? '愿意提 PR' : '未勾选'));
    lines.push('');
    lines.push('建议：按 docs/ISSUE_TRIAGE.md 评估可行性；涉及规则 / 页面的建议，请对方补充最小样例或页面类型。');
  } else {
    lines.push('模板：无法识别为标准 Issue 表单（可能是手动编辑过，或通过 API 创建）');
    lines.push('建议：请报告人确认使用「误判 / 漏判反馈」或「功能建议 / 规则讨论」模板，并补齐页面类型、≤300 字片段与判定理由。');
  }

  if (p.warnings && p.warnings.length) {
    lines.push('');
    lines.push('提醒：');
    p.warnings.forEach((w) => lines.push('- ' + w));
  }

  if (p.template === 'sample' && p.snippet) {
    lines.push('');
    lines.push('--- 规则复现（只用 Issue 里的正文片段；DOM 特征按 0 计）---');
    lines.push(
      '片段长度：' +
        p.snippet.length +
        ' 字' +
        (p.snippet.length < 100 ? '（不足默认最小正文长度 100 字，真实页面不会只按规则触发）' : '')
    );
    if (scored) {
      const verdict = scored.score >= threshold ? '达到阈值' : '低于阈值';
      lines.push(
        '当前规则：score = ' +
          scored.score.toFixed(3) +
          '，raw = ' +
          scored.raw +
          '（阈值 ' +
          threshold +
          '）→ ' +
          verdict
      );
      lines.push('复现结论：' + reproduceVerdict(p, scored, threshold));
      if (scored.signals && scored.signals.length) {
        lines.push('主要信号：');
        scored.signals.slice(0, 8).forEach((s) => {
          const sign = s.delta > 0 ? '+' : '';
          lines.push('  ' + sign + String(s.delta).padEnd(6) + s.label + '（' + s.id + '）');
        });
      }
    }
  }

  if (stub) {
    lines.push('');
    lines.push('--- 建议回归样例（粘贴到 tests/fixtures.js，按实际改写去重）---');
    lines.push('{');
    lines.push('  id: ' + jsString(stub.id) + ',');
    lines.push('  label: ' + jsString(stub.label) + ',');
    lines.push('  note: ' + jsString(stub.note) + ',');
    lines.push('  text:');
    const parts = stub.text.split('\n');
    parts.forEach((line, i) => {
      const tail = i < parts.length - 1 ? ' +' : ',';
      const sep = i < parts.length - 1 ? '\n' : '';
      lines.push('    ' + jsString(line + sep) + tail);
    });
    lines.push('  dom: { boldCount: 0, listItemCount: 0, headingCount: 0 }');
    lines.push('}');
    lines.push('注意：片段来自公开 Issue 且可能被截断 / 改写，仓库样例优先用不超 300 字的合成或改写文本；跑 node tests/run.js 看是否命中预期。');
  } else if (p.template === 'sample' && p.snippet && p.expect === 'unknown') {
    lines.push('');
    lines.push('（页面结构 / 其他类型不生成规则样例；请检查 content.js 选择器或页面截图。）');
  }

  lines.push('');
  lines.push('下一步：见 docs/ISSUE_TRIAGE.md。修复提交用 "Refs #' + (issue.number || '<N>') + '"，发版并在 Issue 回复后再关闭。');
  return lines.join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(usage());
    return;
  }
  const issue = await loadIssue(args);
  if (issue.pull_request) throw new Error('这是 Pull Request，不是 Issue');
  if (issue.state === 'closed') {
    // 已关闭也允许复现，只是提示一下
    console.error('提示：该 Issue 状态为 closed。');
  }

  const plan = core.planIssue(issue);
  const p = plan.parsed;
  let scored = null;
  let stub = null;
  if (p.template === 'sample' && p.snippet) {
    const dom = { boldCount: 0, listItemCount: 0, headingCount: 0 };
    scored = ZAB.scorer.score(p.snippet, dom);
    stub = core.fixtureStub(issue.number || 'local', p);
  }

  if (args.json) {
    const out = {
      issue: {
        number: issue.number || null,
        title: issue.title || '',
        url: issue.html_url || '',
        labels: issueLabelNames(issue)
      },
      parsed:
        p.template === 'sample'
          ? {
              template: p.template,
              kind: p.kindLabel || '',
              expect: p.expect,
              pageType: p.pageTypeValid || '',
              url: p.urlZhihu || '',
              snippetLength: p.snippet ? p.snippet.length : 0,
              reasonLength: p.reason ? p.reason.length : 0,
              missing: plan.missing,
              warnings: p.warnings
            }
          : p.template === 'feature'
            ? {
                template: p.template,
                area: p.area || '',
                problemLength: p.problem ? p.problem.length : 0,
                missing: plan.missing,
                warnings: p.warnings
              }
            : { template: 'unknown', missing: [], warnings: [] },
      plan: { add: plan.add, remove: plan.remove, complete: plan.complete },
      score: scored
        ? { score: scored.score, raw: scored.raw, threshold: ZAB.scorer.DEFAULT_THRESHOLD, signals: scored.signals }
        : null,
      fixture: stub
    };
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  console.log(renderText(issue, plan, scored, stub));
}

main().catch((e) => {
  console.error('错误：' + (e && e.message ? e.message : String(e)));
  process.exitCode = 1;
});
