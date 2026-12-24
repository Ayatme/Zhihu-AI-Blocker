/**
 * 规则引擎自测：node tests/run.js
 * 只要 AI 样例全部被判定命中、真人样例全部放行，即通过。
 */
require('../src/detector/lexicon.js');
require('../src/detector/features.js');
require('../src/detector/scorer.js');

const fixtures = require('./fixtures.js');
const ZAB = globalThis.ZAB;
const threshold = ZAB.scorer.DEFAULT_THRESHOLD;

let failed = 0;
let minAi = Infinity;
let maxHuman = -Infinity;

console.log('阈值 threshold =', threshold);
console.log('');
console.log('id'.padEnd(24) + 'label'.padEnd(7) + 'score'.padEnd(8) + 'raw'.padEnd(8) + 'cv     top signals');
console.log('-'.repeat(120));

for (const f of fixtures) {
  const r = ZAB.scorer.score(f.text, f.dom);
  const predicted = r.score >= threshold ? 'ai' : 'human';
  const ok = predicted === f.label;
  if (!ok) failed++;
  if (f.label === 'ai') minAi = Math.min(minAi, r.score);
  else maxHuman = Math.max(maxHuman, r.score);

  const top = r.signals
    .slice(0, 4)
    .map((s) => s.id + ':' + s.delta)
    .join(' ');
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

// 基础工具断言
const assertions = [
  ['hashText 稳定', ZAB.features.hashText('知乎 AI 检测') === ZAB.features.hashText('知乎 AI 检测')],
  ['hashText 区分', ZAB.features.hashText('abc') !== ZAB.features.hashText('abd')],
  ['normalizeText 合并空白', ZAB.features.normalizeText('a  \n\n\n b') === 'a\n\n b'.replace(' ', '') || ZAB.features.normalizeText('a  \n\n\n b') === 'a\n\nb'],
  ['countMatches 统计正确', ZAB.features.countMatches('首先，其次，最后', /(?:^|[。！？；\n])(?:首先|其次|最后)/) === 1],
  ['空文本得 0 分', ZAB.scorer.score('', {}).score === 0],
  ['超短文本得 0 分', ZAB.scorer.score('太短了', {}).score === 0]
];
for (const [name, ok] of assertions) {
  if (!ok) {
    failed++;
    console.log('FAIL 断言：' + name);
  }
}

console.log('');
console.log(failed === 0 ? '全部通过' : '失败 ' + failed + ' 项');
process.exitCode = failed === 0 ? 0 : 1;
