/**
 * 扩展设置默认值（chrome.storage.sync）。content / options 共用。
 */
(function (global) {
  const ZAB = (global.ZAB = global.ZAB || {});
  ZAB.DEFAULTS = {
    enabled: true,
    threshold: 0.78, // 置信度阈值，高于它才隐藏
    minLength: 100 // 正文短于该长度不判定，避免误伤短回答
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
