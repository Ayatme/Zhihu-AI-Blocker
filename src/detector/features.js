/**
 * 纯文本 / DOM 无关的基础特征工具，可在浏览器与 Node 中复用。
 */
(function (global) {
  const ZAB = (global.ZAB = global.ZAB || {});

  function normalizeText(input) {
    if (!input) return '';
    return String(input)
      .replace(/[\u200b\ufeff]/g, '')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t\u00a0]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function splitSentences(text) {
    return text
      .split(/[。！？!?；;\n]+/)
      .map(function (s) {
        return s.replace(/\s+/g, ' ').trim();
      })
      .filter(function (s) {
        return s.length >= 2;
      });
  }

  function splitParagraphs(text) {
    return text
      .split(/\n+/)
      .map(function (s) {
        return s.trim();
      })
      .filter(function (s) {
        return s.length >= 2;
      });
  }

  function mean(nums) {
    if (!nums.length) return 0;
    let sum = 0;
    for (let i = 0; i < nums.length; i++) sum += nums[i];
    return sum / nums.length;
  }

  function std(nums) {
    if (nums.length < 2) return 0;
    const m = mean(nums);
    let acc = 0;
    for (let i = 0; i < nums.length; i++) acc += (nums[i] - m) * (nums[i] - m);
    return Math.sqrt(acc / nums.length);
  }

  /** 变异系数：衡量"均匀程度"，越小越整齐。AI 文本通常偏小。 */
  function cv(nums) {
    if (nums.length < 2) return 0;
    const m = mean(nums);
    if (m === 0) return 0;
    return std(nums) / m;
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  /** 统计正则命中次数；自动补 g 标志，避免共享 lastIndex。 */
  function countMatches(text, re) {
    const flags = re.flags.replace(/g/g, '') + 'g';
    const r = new RegExp(re.source, flags);
    let n = 0;
    let m;
    while ((m = r.exec(text)) !== null) {
      n++;
      if (m[0].length === 0) r.lastIndex++;
    }
    return n;
  }

  /** FNV-1a 32 位哈希，用于内容去重与本地缓存键，不可逆。 */
  function hashText(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * 判断一段短文本（或 title / aria-label 属性值）是否是平台的 AI 创作标注。
   * 只匹配短文本，避免把正文里讨论"AI 辅助创作"的句子误判成标注。
   * @param {string} text 待检测文本
   * @param {number} [maxLen=30] 允许的最大长度；正文文本节点默认 30，title 等属性可放宽到 80
   * @returns {string} 命中的标注原文；未命中返回空串
   */
  function matchDisclosure(text, maxLen) {
    if (!text) return '';
    const limit = typeof maxLen === 'number' ? maxLen : 30;
    const s = String(text).replace(/\s+/g, ' ').trim();
    if (!s || s.length > limit) return '';
    const regs = (global.ZAB && global.ZAB.lexicon && global.ZAB.lexicon.aiDisclosureLabels) || [];
    for (let i = 0; i < regs.length; i++) {
      const m = s.match(regs[i]);
      if (m) return m[0];
    }
    return '';
  }

  ZAB.features = {
    normalizeText: normalizeText,
    splitSentences: splitSentences,
    splitParagraphs: splitParagraphs,
    mean: mean,
    std: std,
    cv: cv,
    clamp: clamp,
    countMatches: countMatches,
    hashText: hashText,
    matchDisclosure: matchDisclosure
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
