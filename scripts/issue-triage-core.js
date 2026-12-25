/**
 * 仓库侧 Issue 分诊的纯函数（无网络 / 无文件读写 / 无 GitHub 依赖）：
 * - 解析 Issue 表单正文（.github/ISSUE_TEMPLATE/sample_report.yml / feature_request.yml）
 * - 计算要增删的标签、生成固定回复（自动回复只使用白名单值，绝不回显 Issue 原文）
 * - 生成 CLI 用的回归样例骨架、解析 Issue 编号 / 链接
 *
 * 由 .github/workflows/issue-triage.yml、scripts/triage.js、tests/triage.js 共用（CommonJS）。
 * 改了模板里的字段 label 或下拉 options 时，要同步改这里的常量；tests/triage.js 会检查模板是否漂移。
 */
'use strict';

const report = require('../src/shared/report.js');

const REPO = 'Ayatme/Zhihu-AI-Blocker';

// 固定回复里的隐藏标记：工作流看到标记就跳过，避免每次 edit 都重复评论
const MARKERS = {
  ack: '<!-- zab-triage:ack:v1 -->',
  needsInfo: '<!-- zab-triage:needs-info:v1 -->'
};
const MARKER_PREFIX = {
  ack: '<!-- zab-triage:ack',
  needsInfo: '<!-- zab-triage:needs-info'
};

/**
 * 标签表（工作流会按需在仓库里创建；名称、颜色、描述改这里即可）。
 * 类型标签由工作流自动维护；状态标签里只有「待处理 / 待补充」由工作流自动切换，
 * 「已确认 / 已修复 / 暂不处理」由维护者手动标注（见 docs/ISSUE_TRIAGE.md）。
 */
const LABEL = {
  sample: { name: '样本', color: '1d76db', description: '误判 / 漏判 / 平台标注未识别等反馈样本' },
  missed: { name: '漏报', color: 'd93f0b', description: 'AI 生成内容没有被隐藏' },
  falsePositive: { name: '误判', color: 'fbca04', description: '真人内容被错误隐藏' },
  disclosure: { name: '平台标注', color: '5319e7', description: '平台已标注「包含 AI 辅助创作」却没被识别或隐藏' },
  layout: { name: '页面结构', color: 'c5def5', description: '页面结构异常或其他反馈样本' },
  feature: { name: '功能建议', color: 'a2eeef', description: '功能需求、规则或页面适配讨论' },
  needsInfo: { name: '待补充', color: 'e99695', description: '缺少正文片段或判定理由，等待报告人编辑补充' },
  pending: { name: '待处理', color: 'fef2c0', description: '已自动归类，等待维护者复现与处理' },
  confirmed: { name: '已确认', color: '006b75', description: '已复现或接受，等待修复或排期' },
  fixed: { name: '已修复', color: '0e8a16', description: '已在某个版本修复，等待或已经发布' },
  wontfix: { name: '暂不处理', color: 'cfd3d7', description: '重复、无法复现或不在处理范围内' }
};
const LABELS = Object.keys(LABEL).map((k) => LABEL[k]);

// 与 sample_report.yml 的选项逐字一致
const SAMPLE_KINDS = [
  { value: '漏判：AI 内容没有被隐藏', label: LABEL.missed.name, expect: 'ai' },
  { value: '误判：真人内容被隐藏', label: LABEL.falsePositive.name, expect: 'human' },
  { value: '平台标注未识别：带「包含 AI 辅助创作」却没有被隐藏', label: LABEL.disclosure.name, expect: 'ai' },
  { value: '页面结构异常 / 其他', label: LABEL.layout.name, expect: 'unknown' }
];
const PAGE_TYPES = [
  '首页 / 推荐流',
  '问题页回答列表',
  '回答详情页',
  '专栏文章',
  '想法',
  '搜索页',
  '个人主页',
  '其他'
];
// 与 feature_request.yml 的「涉及范围」选项逐字一致
const AREAS = [
  '检测规则 / 词库',
  '页面适配（知乎改版、卡片结构）',
  '弹窗 / 设置页',
  '安装 / 文档',
  '其他'
];

const SAMPLE_TYPE_LABELS = [LABEL.missed.name, LABEL.falsePositive.name, LABEL.disclosure.name, LABEL.layout.name];
const DONE_STATE_LABELS = [LABEL.confirmed.name, LABEL.fixed.name, LABEL.wontfix.name];
const MAX_SNIPPET = 300;

// ---------------------------------------------------------------------------
// 解析 Issue 表单
// ---------------------------------------------------------------------------

// 模板字段（按表单里的顺序，用来识别区块边界；正文片段里出现其他 ### 标题不会被误当字段）
const SAMPLE_FIELDS = ['类型', '页面类型', '页面链接', '正文片段', '你的判定与理由', '扩展版本与浏览器', '截图', '隐私确认'];
const FEATURE_FIELDS = ['涉及范围', '想解决什么问题', '建议的做法', '参与意愿'];

function normalizeHeading(label) {
  const s = String(label == null ? '' : label).trim();
  const sets = [
    ['sample', SAMPLE_FIELDS],
    ['feature', FEATURE_FIELDS]
  ];
  for (const [template, fields] of sets) {
    for (const prefix of fields) {
      if (s === prefix || s.indexOf(prefix + '（') === 0 || s.indexOf(prefix + '(') === 0) {
        return { template, prefix };
      }
    }
  }
  return null;
}

function detectTemplate(body) {
  const lines = String(body == null ? '' : body).replace(/\r\n?/g, '\n').split('\n');
  for (const line of lines) {
    const m = line.match(/^###\s+(.+?)\s*$/);
    if (!m) continue;
    const hit = normalizeHeading(m[1]);
    if (hit) return hit.template;
  }
  return 'unknown';
}

function parseSectionsForTemplate(body, template) {
  const order = template === 'sample' ? SAMPLE_FIELDS : FEATURE_FIELDS;
  const lines = String(body == null ? '' : body).replace(/\r\n?/g, '\n').split('\n');
  const sections = {};
  let current = null;
  let buf = [];
  let started = false;
  let maxIndex = -1;

  function flush() {
    if (current === null) return;
    if (!(current in sections)) sections[current] = cleanField(buf.join('\n'));
  }

  for (const line of lines) {
    const m = line.match(/^###\s+(.+?)\s*$/);
    if (m) {
      const hit = normalizeHeading(m[1]);
      if (hit && hit.template === template) {
        const idx = order.indexOf(hit.prefix);
        // 只接受排在当前字段之后的模板字段：正文片段里出现「### 类型」之类的标题不会截断片段
        if (idx > maxIndex) {
          flush();
          current = hit.prefix;
          maxIndex = idx;
          buf = [];
          started = true;
          continue;
        }
      }
    }
    if (started) buf.push(line);
  }
  flush();
  return sections;
}

function cleanField(value) {
  const s = String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim();
  if (!s) return '';
  if (/^_?No response_?$/i.test(s)) return '';
  return s;
}

function firstLine(s) {
  return String(s || '').split('\n')[0].trim();
}

function extractUrl(s) {
  const m = String(s || '').match(/https?:\/\/[^\s<>()]+/i);
  if (!m) return '';
  return m[0].replace(/[.,;!?，。；！？]+$/u, '');
}

function parseIssueBody(body) {
  const template = detectTemplate(body);
  const sections = template === 'unknown' ? {} : parseSectionsForTemplate(body, template);
  const has = (p) => Object.prototype.hasOwnProperty.call(sections, p);
  const get = (p) => sections[p] || '';

  if (template === 'sample') {
    const kindRaw = firstLine(get('类型'));
    const kind = SAMPLE_KINDS.find((k) => k.value === kindRaw) || null;
    const pageTypeRaw = firstLine(get('页面类型'));
    const pageType = PAGE_TYPES.indexOf(pageTypeRaw) !== -1 ? pageTypeRaw : '';
    const url = extractUrl(get('页面链接'));
    const urlZhihu = url && report.isZhihuUrl(url) ? report.normalizeUrl(url) : '';
    const snippet = get('正文片段');
    const reason = get('你的判定与理由');
    const env = firstLine(get('扩展版本与浏览器'));
    const privacyChecked = /- \[[xX]\]/.test(get('隐私确认'));
    const hasPrivacyField = has('隐私确认');

    const missing = [];
    if (!kind) missing.push('类型');
    if (!pageType) missing.push('页面类型');
    if (!snippet) missing.push('正文片段');
    if (!reason) missing.push('你的判定与理由');

    const warnings = [];
    if (snippet && snippet.length > MAX_SNIPPET) {
      warnings.push('正文片段 ' + snippet.length + ' 字，超过 ' + MAX_SNIPPET + ' 字上限，入库前请让报告人删减');
    }
    if (hasPrivacyField && !privacyChecked) {
      warnings.push('隐私确认未勾选，请先核对片段是否含个人信息或整篇转载');
    }
    if (/(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)/.test(snippet) || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(snippet)) {
      warnings.push('片段中疑似含手机号或邮箱，公开前请先让报告人脱敏');
    }
    if (url && !urlZhihu) warnings.push('链接不是知乎域名，已忽略');
    if (urlZhihu && pageType) {
      const computed = report.pageTypeFromUrl(urlZhihu);
      // report.js 的页面类型文案与 Issue 模板不完全相同（如 feed 是「首页 / 推荐流」），这里只做 answer / article / pin 的明显错配提醒
      if (
        (computed === '回答详情页' && pageType !== '回答详情页' && pageType !== '其他') ||
        (computed === '专栏文章' && pageType !== '专栏文章' && pageType !== '其他') ||
        (computed === '想法' && pageType !== '想法' && pageType !== '其他')
      ) {
        warnings.push('链接看起来是「' + computed + '」，但页面类型填的是「' + pageType + '」，请核对');
      }
    }

    return {
      template: 'sample',
      kindRaw,
      kind,
      kindLabel: kind ? kind.label : '',
      expect: kind ? kind.expect : 'unknown',
      pageType,
      pageTypeValid: pageType,
      url,
      urlZhihu,
      snippet,
      reason,
      env,
      privacyChecked,
      missing,
      warnings,
      sections
    };
  }

  if (template === 'feature') {
    const areaRaw = firstLine(get('涉及范围'));
    const area = AREAS.indexOf(areaRaw) !== -1 ? areaRaw : '';
    const problem = get('想解决什么问题');
    const proposal = get('建议的做法');
    const contribute = /- \[[xX]\]/.test(get('参与意愿'));
    const missing = [];
    if (!area) missing.push('涉及范围');
    if (!problem) missing.push('想解决什么问题');
    return {
      template: 'feature',
      area,
      areaRaw,
      problem,
      proposal,
      contribute,
      missing,
      warnings: [],
      sections
    };
  }

  return { template: 'unknown', missing: [], warnings: [], sections };
}

// ---------------------------------------------------------------------------
// 标签计划
// ---------------------------------------------------------------------------

function labelNames(labels) {
  return (labels || []).map((l) => (typeof l === 'string' ? l : l && l.name)).filter(Boolean);
}

function planIssue(issue) {
  const src = issue || {};
  const parsed = parseIssueBody(src.body || '');
  const existing = new Set(labelNames(src.labels));
  const add = [];
  const remove = [];

  function wantAdd(name) {
    if (name && !existing.has(name) && add.indexOf(name) === -1) add.push(name);
  }
  function wantRemove(name) {
    if (existing.has(name) && remove.indexOf(name) === -1) remove.push(name);
  }
  function hasAnyState() {
    return [LABEL.pending.name, LABEL.needsInfo.name].concat(DONE_STATE_LABELS).some((n) => existing.has(n));
  }
  function hasOpenState() {
    // 「待补充」不算占用状态：补齐后应回到「待处理」
    return [LABEL.pending.name].concat(DONE_STATE_LABELS).some((n) => existing.has(n));
  }

  if (parsed.template === 'sample') {
    wantAdd(LABEL.sample.name);
    wantRemove(LABEL.feature.name);
    if (parsed.kind) {
      wantAdd(parsed.kindLabel);
      SAMPLE_TYPE_LABELS.forEach((n) => {
        if (n !== parsed.kindLabel) wantRemove(n);
      });
    }
  } else if (parsed.template === 'feature') {
    wantAdd(LABEL.feature.name);
    [LABEL.sample.name].concat(SAMPLE_TYPE_LABELS).forEach(wantRemove);
  }

  const complete = parsed.missing.length === 0;

  if (parsed.template !== 'unknown') {
    if (!complete) {
      wantAdd(LABEL.needsInfo.name);
      wantRemove(LABEL.pending.name);
    } else {
      if (existing.has(LABEL.needsInfo.name)) wantRemove(LABEL.needsInfo.name);
      if (!hasOpenState()) wantAdd(LABEL.pending.name);
    }
  } else if (!hasAnyState()) {
    wantAdd(LABEL.pending.name);
  }

  return {
    parsed,
    add,
    remove,
    missing: parsed.missing.slice(),
    complete,
    ackKind: parsed.template === 'sample' ? 'sample' : parsed.template === 'feature' ? 'feature' : 'generic'
  };
}

// ---------------------------------------------------------------------------
// 固定回复（只使用白名单值；不要把 Issue 正文拼进来）
// ---------------------------------------------------------------------------

function isAckComment(body) {
  return String(body || '').indexOf(MARKER_PREFIX.ack) !== -1;
}

function isNeedsInfoComment(body) {
  return String(body || '').indexOf(MARKER_PREFIX.needsInfo) !== -1;
}

function ackComment(plan) {
  const p = plan.parsed;
  if (plan.ackKind === 'sample') {
    const typeText = p.kindLabel ? '样本 · ' + p.kindLabel : '反馈样本（类型待确认）';
    const pageText = p.pageTypeValid ? '（页面类型：' + p.pageTypeValid + '）' : '';
    const lines = [MARKERS.ack, '', '已收到，已自动归类为 **' + typeText + '**' + pageText + '。'];
    if (!plan.complete) {
      lines.push('', '目前信息还不完整，请按下方评论的清单直接编辑本 Issue 补齐。');
    }
    lines.push(
      '',
      '### 接下来的处理',
      '',
      '1. 维护者用当前规则复现得分与信号：`node scripts/triage.js <Issue 编号或链接>`',
      '2. 补充回归样例、按需调整规则并跑 `node tests/run.js`',
      '3. 修复随新版本发布后会在本 Issue 回复下载地址；下载 zip 后在 `chrome://extensions` 重新加载并刷新知乎页面',
      '',
      '> 等待期间可在扩展「设置」里临时调低阈值，但误判会增多。Issue 内容公开可见，如片段或截图含个人信息、大段原文，请直接编辑本 Issue 删改。'
    );
    return lines.join('\n');
  }

  if (plan.ackKind === 'feature') {
    const areaText = p.area ? '（涉及范围：' + p.area + '）' : '';
    const lines = [MARKERS.ack, '', '已收到，已自动归类为 **功能建议**' + areaText + '。'];
    if (!plan.complete) {
      lines.push('', '必要信息还不完整，请按下方评论的清单直接编辑本 Issue 补齐。');
    }
    lines.push(
      '',
      '维护者会评估可行性与优先级；如果纳入实现，会在本 Issue 更新进展。也欢迎直接提 PR，约定见 `CONTRIBUTING.md`。'
    );
    return lines.join('\n');
  }

  return [
    MARKERS.ack,
    '',
    '已收到，等待维护者进一步分诊。',
    '',
    '如果这是误判 / 漏判反馈，请编辑本 Issue 补充：类型、页面类型、1–3 段正文片段（总长 ≤300 字，先脱敏）和你的判定理由；功能需求可改用「功能建议 / 规则讨论」模板重新提交。'
  ].join('\n');
}

const SAMPLE_NEED = {
  类型: '类型：在「类型」下拉里选择 漏判 / 误判 / 平台标注未识别 / 页面结构异常',
  页面类型: '页面类型：在「页面类型」下拉里选择（回答详情页 / 问题页 / 专栏 / 想法…）',
  正文片段: '正文片段：1–3 段、总长 ≤300 字（建议改写，不要整篇转载；删掉手机号、姓名等个人信息）',
  你的判定与理由: '你的判定与理由：为什么觉得是 AI / 真人（例如明显是 AI 却没隐藏、自己是作者被误判…）'
};
const FEATURE_NEED = {
  涉及范围: '涉及范围：在「涉及范围」下拉里选择',
  想解决什么问题: '想解决什么问题：现在的表现，以及为什么觉得不方便或不准确'
};

function needsInfoComment(plan) {
  if (!plan || !plan.missing || !plan.missing.length) return '';
  const map = plan.parsed.template === 'feature' ? FEATURE_NEED : SAMPLE_NEED;
  const lines = [
    MARKERS.needsInfo,
    '',
    '这条 Issue 还缺少必要信息，暂时无法处理。请直接**编辑本 Issue** 补充（不要另开）：',
    ''
  ];
  plan.missing.forEach((m) => lines.push('- ' + (map[m] || m)));
  lines.push('', '补充完整后「待补充」标签会自动去掉，回到「待处理」；修改正文会重新触发自动分诊。');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// CLI 辅助
// ---------------------------------------------------------------------------

function parseIssueRef(input) {
  const s = String(input == null ? '' : input).trim();
  if (/^\d+$/.test(s)) return { repo: REPO, number: Number(s) };
  let m = s.match(/^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/issues\/(\d+)/i);
  if (m) return { repo: m[1] + '/' + m[2], number: Number(m[3]) };
  m = s.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (m) return { repo: m[1] + '/' + m[2], number: Number(m[3]) };
  throw new Error('无法识别 Issue：请传入编号或链接（如 12 或 https://github.com/' + REPO + '/issues/12）');
}

/**
 * 生成可粘贴到 tests/fixtures.js 的回归样例骨架。
 * 只对「漏报（期望 AI）」和「误判（期望真人）」且带正文片段的样本生成；片段截到 300 字。
 */
function fixtureStub(issueNumber, parsed) {
  if (!parsed || parsed.template !== 'sample') return null;
  if (parsed.expect !== 'ai' && parsed.expect !== 'human') return null;
  if (!parsed.snippet) return null;
  const num = issueNumber ? String(issueNumber) : 'local';
  const page = parsed.pageTypeValid || '页面类型未知';
  return {
    id: 'issue' + num + '_' + parsed.expect + '_snippet',
    label: parsed.expect,
    note: 'issue #' + num + '：' + (parsed.kindLabel || '反馈') + '（' + page + '）',
    text: parsed.snippet.slice(0, MAX_SNIPPET),
    dom: { boldCount: 0, listItemCount: 0, headingCount: 0 }
  };
}

/** 终端输出前去掉控制字符并截断（Issue 内容不可信，防止终端转义序列） */
function oneLine(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, typeof max === 'number' ? max : 160);
}

/** GitHub Actions 运行日志里的一行摘要（只包含白名单值，不含 Issue 原文） */
function logSummary(plan) {
  const summary = {
    template: plan.parsed.template,
    kind: plan.parsed.kindLabel || '',
    complete: plan.complete,
    add: plan.add,
    remove: plan.remove,
    missing: plan.missing
  };
  console.log('[zab-triage] ' + JSON.stringify(summary));
}

module.exports = {
  REPO,
  MARKERS,
  LABEL,
  LABELS,
  SAMPLE_KINDS,
  PAGE_TYPES,
  AREAS,
  MAX_SNIPPET,
  parseIssueBody,
  planIssue,
  ackComment,
  needsInfoComment,
  isAckComment,
  isNeedsInfoComment,
  parseIssueRef,
  fixtureStub,
  oneLine,
  logSummary
};
