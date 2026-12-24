/**
 * 扩展设置默认值（chrome.storage.sync）。content / options 共用。
 */
(function (global) {
  const ZAB = (global.ZAB = global.ZAB || {});
  ZAB.DEFAULTS = {
    enabled: true,
    blockLabeled: true, // 平台已标注"包含 AI 辅助创作"的内容直接屏蔽，不受阈值 / 最小长度限制
    threshold: 0.78, // 置信度阈值，高于它才隐藏
    minLength: 100 // 正文短于该长度不判定，避免误伤短回答
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
