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
  ],
  [
    '环境描述：Firefox（Windows）',
    R.describeEnv(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0',
      '0.2.4'
    ) === 'v0.2.4 / Firefox 141 / Windows'
  ],
  [
    '环境描述：Firefox（Android）',
    R.describeEnv(
      'Mozilla/5.0 (Android 15; Mobile; rv:141.0) Gecko/141.0 Firefox/141.0',
      '0.2.4'
    ) === 'v0.2.4 / Firefox 141 / Android'
  ]
);

// ---------- 跨浏览器 manifest（Chrome 121+ / Firefox 140+） ----------
const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const bgConf = manifest.background || {};
const gecko =
  (manifest.browser_specific_settings && manifest.browser_specific_settings.gecko) || {};
const dataPermissions =
  (gecko.data_collection_permissions && gecko.data_collection_permissions.required) || [];

assertions.push(
  ['manifest 版本与 package.json 同步', manifest.version === pkg.version && !!manifest.version],
  [
    'manifest：Chrome service_worker 与 Firefox scripts 指向同一后台脚本',
    bgConf.service_worker === 'src/background.js' &&
      Array.isArray(bgConf.scripts) &&
      bgConf.scripts.length === 1 &&
      bgConf.scripts[0] === bgConf.service_worker
  ],
  [
    'manifest：minimum_chrome_version >= 121（Chrome 121 起才忽略 background.scripts）',
    parseInt(manifest.minimum_chrome_version, 10) >= 121
  ],
  [
    'manifest：Firefox add-on id 合法（storage.sync 依赖 add-on id）',
    /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(gecko.id || '')
  ],
  ['manifest：Firefox strict_min_version >= 140', parseFloat(gecko.strict_min_version) >= 140],
  [
    'manifest：已声明 data_collection_permissions.required = ["none"]（AMO 新提交必填）',
    dataPermissions.length === 1 && dataPermissions[0] === 'none'
  ],
  ['manifest：权限仍只有 storage', JSON.stringify(manifest.permissions) === JSON.stringify(['storage'])],
  ['manifest 引用的 content_scripts 文件都存在', (manifest.content_scripts || []).every((cs) => (cs.js || []).every((rel) => fs.existsSync(path.join(ROOT, rel))))],
  ['安装说明：docs/FIREFOX.md 存在', fs.existsSync(path.join(ROOT, 'docs', 'FIREFOX.md'))]
);

// ---------- 后台脚本（src/background.js）：Service Worker / 事件页兼容 ----------
(function testBackgroundScript() {
  const backgroundPath = path.join(ROOT, 'src', 'background.js');
  delete require.cache[require.resolve(backgroundPath)];

  const calls = [];
  let onMessage = null;
  let onUpdated = null;
  let rejectionHandled = 0;

  // 模拟 Chrome/Firefox 的 MV3 action.* 返回 Promise；适配层必须挂上拒绝处理
  function fakePromise() {
    return {
      then: function (ok, err) {
        if (typeof err === 'function') rejectionHandled++;
        return this;
      }
    };
  }

  const fakeChrome = {
    runtime: {
      onMessage: {
        addListener: function (fn) {
          onMessage = fn;
        }
      }
    },
    tabs: {
      onUpdated: {
        addListener: function (fn) {
          onUpdated = fn;
        }
      }
    },
    action: {
      setBadgeText: function (details) {
        calls.push({ name: 'setBadgeText', details: details });
        return fakePromise();
      },
      setBadgeBackgroundColor: function (details) {
        calls.push({ name: 'setBadgeBackgroundColor', details: details });
        return fakePromise();
      }
      // 故意不提供 setBadgeTextColor：模拟缺少可选方法的浏览器
    }
  };

  global.chrome = fakeChrome;
  try {
    require(backgroundPath);
  } finally {
    delete global.chrome;
  }

  if (typeof onMessage === 'function' && typeof onUpdated === 'function') {
    onMessage({ type: 'ZAB_BADGE', count: 3 }, { tab: { id: 7 } });
    onMessage({ type: 'ZAB_BADGE', count: 0 }, { tab: { id: 7 } });
    onMessage({ type: 'OTHER', count: 3 }, { tab: { id: 7 } });
    onUpdated(7, { status: 'loading' });
    onUpdated(8, { status: 'complete' });
  }

  const named = (n) => calls.filter((c) => c.name === n).map((c) => c.details);
  const texts = named('setBadgeText');
  const colors = named('setBadgeBackgroundColor');

  assertions.push(
    [
      '后台：两种后台形态都能注册监听器',
      typeof onMessage === 'function' && typeof onUpdated === 'function'
    ],
    [
      '后台：正数写入角标文本与底色（按 tab 隔离）',
      texts.length === 3 &&
        texts[0].tabId === 7 &&
        texts[0].text === '3' &&
        colors.length === 1 &&
        colors[0].tabId === 7 &&
        colors[0].color === '#B3261E'
    ],
    [
      '后台：0 条时清空角标，loading 时也清空，无关更新不动',
      texts[1].tabId === 7 &&
        texts[1].text === '' &&
        texts[2].tabId === 7 &&
        texts[2].text === ''
    ],
    [
      '后台：无关消息被忽略',
      calls.filter((c) => c.name === 'setBadgeText').length === 3
    ],
    [
      '后台：缺少 setBadgeTextColor 时安全跳过（不抛错）',
      calls.every((c) => c.name !== 'setBadgeTextColor')
    ],
    [
      '后台：Promise 拒绝已挂处理函数（Firefox 不产生未处理拒绝）',
      rejectionHandled >= 4
    ]
  );
})();

for (const [name, ok] of assertions) {
  if (!ok) {
    failed++;
    console.log('FAIL 断言：' + name);
  }
}

console.log('');
console.log(failed === 0 ? '全部通过' : '失败 ' + failed + ' 项');
process.exitCode = failed === 0 ? 0 : 1;
