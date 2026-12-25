/**
 * 后台脚本：只做两件事
 * 1. 把内容脚本上报的隐藏数量写到扩展图标角标上（按 tab 隔离）。
 * 2. 标签页发生整页跳转时清空角标，避免残留旧数字。
 * 不联网、不缓存任何正文内容。
 *
 * 跨浏览器说明（Chrome 121+ / Firefox 140+）：
 * - Chrome 把它当 Service Worker 运行，Firefox 把它当事件页（background.scripts）运行；
 *   两者都会在执行完顶层监听器后回收实例，所以这里不保存任何内存状态。
 * - 统一下用回调风格的 chrome.*（Firefox 的 chrome 命名空间同样可用）。
 * - 角标 API 做了存在性检查和异常 / Promise 拒绝吸收：Firefox 缺少某些方法、
 *   或标签页已关闭时，不让后台抛错或产生未处理拒绝。
 */
(function () {
  'use strict';

  const ext = typeof chrome !== 'undefined' && chrome && chrome.runtime ? chrome : null;
  if (!ext) return;

  /**
   * 安全调用 action 上的可选方法。
   * Chrome MV3 的 action.* 在不传回调时返回 Promise，Firefox 可能同步抛错或返回 Promise；
   * 这里把同步异常和 Promise 拒绝都吞掉（角标失败不影响屏蔽本身）。
   */
  function callAction(method, details) {
    try {
      const action = ext.action;
      if (!action || typeof action[method] !== 'function') return;
      const ret = action[method](details);
      if (ret && typeof ret.then === 'function') ret.then(null, function () {});
    } catch (e) {
      /* 忽略角标错误 */
    }
  }

  function clearBadge(tabId) {
    callAction('setBadgeText', { tabId: tabId, text: '' });
  }

  ext.runtime.onMessage.addListener(function (msg, sender) {
    if (!msg || msg.type !== 'ZAB_BADGE') return;
    const tabId = sender.tab && sender.tab.id;
    if (typeof tabId !== 'number') return;
    const count = Math.max(0, Number(msg.count) || 0);
    if (count > 0) {
      callAction('setBadgeText', { tabId: tabId, text: String(count) });
      callAction('setBadgeBackgroundColor', { tabId: tabId, color: '#B3261E' });
      callAction('setBadgeTextColor', { tabId: tabId, color: '#FFFFFF' });
    } else {
      clearBadge(tabId);
    }
  });

  ext.tabs.onUpdated.addListener(function (tabId, changeInfo) {
    if (changeInfo && changeInfo.status === 'loading') clearBadge(tabId);
  });
})();
