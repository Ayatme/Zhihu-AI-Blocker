/**
 * Service Worker：只做两件事
 * 1. 把内容脚本上报的隐藏数量写到扩展图标角标上（按 tab 隔离）。
 * 2. 标签页发生整页跳转时清空角标，避免残留旧数字。
 * 不联网、不缓存任何正文内容。
 */
chrome.runtime.onMessage.addListener(function (msg, sender) {
  if (!msg || msg.type !== 'ZAB_BADGE') return;
  const tabId = sender.tab && sender.tab.id;
  if (typeof tabId !== 'number') return;
  const count = Math.max(0, Number(msg.count) || 0);
  chrome.action.setBadgeText({ tabId: tabId, text: count > 0 ? String(count) : '' });
  if (count > 0) {
    chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: '#B3261E' });
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ tabId: tabId, color: '#FFFFFF' });
    }
  }
});

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
  if (changeInfo.status === 'loading') {
    chrome.action.setBadgeText({ tabId: tabId, text: '' });
  }
});
