/**
 * 规则引擎自测：node tests/run.js
 * 普通样例：AI 样例全部被判定命中、真人样例全部放行，即通过。
 * hard 样例（难例）：单独列出、不计入通过率，用来跟踪规则层还差多少，留给后续模型层和数据层解决。
 */
require('../src/detector/lexicon.js');
require('../src/detector/features.js');
require('../src/detector/scorer.js');
require('../src/shared/report.js');

const fixtures = require('./fixtures.js');
const ZAB = globalThis.ZAB;
const threshold = ZAB.scorer.DEFAULT_THRESHOLD;

let failed = 0;
let minAi = Infinity;
let maxHuman = -Infinity;
const hard = [];

console.log('阈值 threshold =', threshold);
console.log('');
console.log('id'.padEnd(24) + 'label'.padEnd(7) + 'score'.padEnd(8) + 'raw'.padEnd(8) + 'cv     top signals');
console.log('-'.repeat(120));

for (const f of fixtures) {
  const r = ZAB.scorer.score(f.text, f.dom);
  const predicted = r.score >= threshold ? 'ai' : 'human';
  const ok = predicted === f.label;
  const top = r.signals
    .slice(0, 4)
    .map((s) => s.id + ':' + s.delta)
    .join(' ');

  if (f.hard) {
    hard.push({ f, r, ok });
    console.log(
      (ok ? 'HARD✓ ' : 'HARD✗ ') +
        f.id.padEnd(24).slice(0, 24) +
        f.label.padEnd(7) +
        r.score.toFixed(3).padEnd(8) +
        String(r.raw).padEnd(8) +
        String(r.meta.sentenceCV).padEnd(7) +
        top
    );
    continue;
  }

  if (!ok) failed++;
  if (f.label === 'ai') minAi = Math.min(minAi, r.score);
  else maxHuman = Math.max(maxHuman, r.score);

  console.log(
    (ok ? 'PASS ' : 'FAIL ') +
      f.id.padEnd(24).slice(0, 24) +
      f.label.padEnd(7) +
      r.score.toFixed(3).padEnd(8) +
      String(r.raw).padEnd(8) +
      String(r.meta.sentenceCV).padEnd(7) +
      top
  );
}

console.log('-'.repeat(120));
console.log('AI 最低分 =', minAi.toFixed(3), '| 真人最高分 =', maxHuman.toFixed(3));
if (hard.length) {
  const missed = hard.filter((h) => !h.ok).length;
  console.log('难例 ' + hard.length + ' 条，规则层漏判 ' + missed + ' 条（不计入通过率，见 hard 标记）');
}

// 基础工具断言
const assertions = [
  ['hashText 稳定', ZAB.features.hashText('知乎 AI 检测') === ZAB.features.hashText('知乎 AI 检测')],
  ['hashText 区分', ZAB.features.hashText('abc') !== ZAB.features.hashText('abd')],
  ['normalizeText 合并空白', ZAB.features.normalizeText('a  \n\n\n b') === ZAB.features.normalizeText('a\n\nb')],
  ['countMatches 统计正确', ZAB.features.countMatches('首先，其次，最后', /(?:^|[。！？；\n])(?:首先|其次|最后)/) === 1],
  ['空文本得 0 分', ZAB.scorer.score('', {}).score === 0],
  ['超短文本得 0 分', ZAB.scorer.score('太短了', {}).score === 0],
  ['标注识别：包含 AI 辅助创作', ZAB.features.matchDisclosure('包含 AI 辅助创作') === '包含 AI 辅助创作'],
  ['标注识别：AI 辅助创作', ZAB.features.matchDisclosure('AI 辅助创作') === 'AI 辅助创作'],
  ['标注识别：内容由 AI 生成', !!ZAB.features.matchDisclosure('内容由 AI 生成')],
  ['标注识别：带空白变体', !!ZAB.features.matchDisclosure('包含AI辅助创作')],
  [
    '标注识别：长句不当作标注',
    ZAB.features.matchDisclosure(
      '这篇文章讨论的是平台为什么要给内容加一个包含 AI 辅助创作的标注以及它是否合理'
    ) === ''
  ],
  ['标注识别：无关文本', ZAB.features.matchDisclosure('谢邀，人在美国刚下飞机') === '']
];

// ---------- 漏报提交（src/shared/report.js） ----------
const fs = require('fs');
const path = require('path');
const R = ZAB.report;
const tplText = fs.readFileSync(
  path.join(__dirname, '..', '.github', 'ISSUE_TEMPLATE', 'sample_report.yml'),
  'utf8'
);
const ANSWER_URL = 'https://www.zhihu.com/question/653146478/answer/2048052111318030250';
const issueHref = R.buildMissedIssueUrl({
  url: ANSWER_URL + '#anchor',
  title: '如何评价某些 AI 味很重的回答？ - 知乎',
  env: R.describeEnv(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0',
    '0.2.3'
  ),
  note: '通篇排比，没有个人经历',
  snippet: '第一段文字。\n第二段文字。',
  score: 0.669,
  threshold: 0.78
});
const issueUrl = new URL(issueHref);
const issueQ = issueUrl.searchParams;
const bareQ = new URL(R.buildMissedIssueUrl({ url: ANSWER_URL })).searchParams;

assertions.push(
  [
    '漏报链接指向本仓库新建 Issue',
    issueUrl.origin === 'https://github.com' && issueUrl.pathname === '/Ayatme/Zhihu-AI-Blocker/issues/new'
  ],
  ['漏报链接使用 sample_report 模板', issueQ.get('template') === 'sample_report.yml'],
  ['漏报链接带出回答地址并去掉 #hash', issueQ.get('url') === ANSWER_URL],
  [
    '漏报 kind 与模板选项一致',
    issueQ.get('kind') === '漏判：AI 内容没有被隐藏' && tplText.includes('- ' + issueQ.get('kind'))
  ],
  [
    '漏报 page_type 与模板选项一致',
    issueQ.get('page_type') === '回答详情页' && tplText.includes('- ' + issueQ.get('page_type'))
  ],
  ['全部页面类型都能在模板里找到', Object.keys(R.PAGE_TYPES).every((k) => tplText.includes('- ' + R.PAGE_TYPES[k]))],
  ['漏报标题带 [漏报] 前缀并去掉知乎后缀', issueQ.get('title') === '[漏报] 如何评价某些 AI 味很重的回答？'],
  [
    '漏报理由包含用户说明与本地得分',
    issueQ.get('reason').includes('通篇排比，没有个人经历') &&
      issueQ.get('reason').includes('66.9%') &&
      issueQ.get('reason').includes('78%')
  ],
  ['漏报片段随链接带出（保留换行）', issueQ.get('snippet') === '第一段文字。\n第二段文字。'],
  ['未定位到回答时不带片段参数', !bareQ.has('snippet')],
  ['未填说明时仍带默认理由', (bareQ.get('reason') || '').length > 0],
  ['环境描述：版本 / 浏览器 / 系统', issueQ.get('env') === 'v0.2.3 / Edge 141 / Windows'],
  ['页面类型：回答详情页', R.pageTypeFromUrl(ANSWER_URL) === '回答详情页'],
  ['页面类型：问题页', R.pageTypeFromUrl('https://www.zhihu.com/question/653146478') === '问题页回答列表'],
  ['页面类型：专栏文章', R.pageTypeFromUrl('https://zhuanlan.zhihu.com/p/123456') === '专栏文章'],
  ['页面类型：想法', R.pageTypeFromUrl('https://www.zhihu.com/pin/123456') === '想法'],
  ['页面类型：搜索页', R.pageTypeFromUrl('https://www.zhihu.com/search?type=content&q=ai') === '搜索页'],
  ['页面类型：个人主页', R.pageTypeFromUrl('https://www.zhihu.com/people/foo') === '个人主页'],
  ['页面类型：首页 / 推荐流', R.pageTypeFromUrl('https://www.zhihu.com/') === '首页 / 推荐流'],
  ['页面类型：站外地址归其他', R.pageTypeFromUrl('https://example.com/question/1/answer/2') === '其他'],
  [
    '从链接定位内容 id',
    R.targetIdFromUrl(ANSWER_URL) === '2048052111318030250' &&
      R.targetIdFromUrl('https://www.zhihu.com/question/653146478') === ''
  ],
  [
    '链接校验与去 hash',
    R.isZhihuUrl(ANSWER_URL) &&
      !R.isZhihuUrl('https://example.com/') &&
      R.normalizeUrl(ANSWER_URL + '#x') === ANSWER_URL
  ]
);

for (const [name, ok] of assertions) {
  if (!ok) {
    failed++;
    console.log('FAIL 断言：' + name);
  }
}

console.log('');
console.log(failed === 0 ? '全部通过' : '失败 ' + failed + ' 项');
process.exitCode = failed === 0 ? 0 : 1;
