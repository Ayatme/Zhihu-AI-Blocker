(function () {
  'use strict';

  const els = {
    statusText: document.getElementById('statusText'),
    enabledToggle: document.getElementById('enabledToggle'),
    hiddenCount: document.getElementById('hiddenCount'),
    scannedCount: document.getElementById('scannedCount'),
    error: document.getElementById('error'),
    empty: document.getElementById('empty'),
    list: document.getElementById('list'),
    exportBtn: document.getElementById('exportBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    toast: document.getElementById('toast')
  };

  let activeTabId = null;
  let state = null;
  let toastTimer = null;
  const confirmed = new Set();

  function toast(text) {
    els.toast.textContent = text;
    els.toast.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.classList.add('hidden');
    }, 1800);
  }

  function queryActiveTab() {
    return new Promise(function (resolve) {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        resolve((tabs && tabs[0]) || null);
      });
    });
  }

  function sendToTab(tabId, msg) {
    return new Promise(function (resolve) {
      try {
        chrome.tabs.sendMessage(tabId, msg, function (resp) {
          if (chrome.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(resp || null);
        });
      } catch (e) {
        resolve(null);
      }
    });
  }

  function shortReason(label) {
    const s = String(label || '');
    if (s.indexOf('平台标注') === 0) return s.replace(/^平台标注[：:]\s*/, '');
    return s.split('（')[0];
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderList() {
    els.list.textContent = '';
    const hidden = (state && state.hidden) || [];
    els.empty.classList.toggle('hidden', hidden.length > 0);

    hidden.forEach(function (item) {
      const isLabel = item.source === 'label';
      const li = el('li', 'item');

      li.appendChild(el('p', 'item-title', item.title || '无标题内容'));

      const meta = el('p', 'item-meta');
      meta.appendChild(document.createTextNode(item.type + ' · ' + item.author + ' · '));
      if (isLabel) {
        meta.appendChild(el('span', 'score', '平台标注'));
      } else {
        meta.appendChild(document.createTextNode('置信度 '));
        meta.appendChild(el('span', 'score', Math.round(item.score * 100) + '%'));
      }
      li.appendChild(meta);

      const reasons = el('div', 'item-reasons');
      (item.reasons || []).slice(0, 3).forEach(function (r) {
        reasons.appendChild(el('span', 'chip', shortReason(r.label)));
      });
      li.appendChild(reasons);

      const actions = el('div', 'item-actions');

      const restoreBtn = el('button', 'btn', isLabel ? '仍要显示' : '恢复显示');
      restoreBtn.type = 'button';
      restoreBtn.addEventListener('click', function () {
        act('ZAB_RESTORE', item.id);
      });
      actions.appendChild(restoreBtn);

      if (!isLabel) {
        const confirmBtn = el('button', 'btn', confirmed.has(item.id) ? '已确认是 AI' : '确认是 AI');
        confirmBtn.type = 'button';
        if (confirmed.has(item.id)) confirmBtn.disabled = true;
        confirmBtn.addEventListener('click', function () {
          act('ZAB_CONFIRM', item.id);
        });
        actions.appendChild(confirmBtn);
      }

      li.appendChild(actions);
      els.list.appendChild(li);
    });
  }

  function renderState(s) {
    state = s;
    els.error.classList.add('hidden');
    els.enabledToggle.checked = !!s.enabled;
    els.statusText.textContent = !s.enabled
      ? '已暂停 · 不隐藏任何内容'
      : '已开启 · 阈值 ' +
        Math.round(s.threshold * 100) +
        '%' +
        (s.labeledCount ? ' · 平台标注 ' + s.labeledCount + ' 条' : '');
    els.hiddenCount.textContent = s.hiddenCount;
    els.scannedCount.textContent = s.scanned;
    renderList();
  }

  function renderUnavailable() {
    state = null;
    els.statusText.textContent = '仅在知乎页面生效';
    els.error.textContent = '当前标签页不是知乎，或页面尚未加载完成。打开知乎的回答 / 文章页后再点这里。';
    els.error.classList.remove('hidden');
    els.empty.classList.add('hidden');
    els.list.textContent = '';
    els.hiddenCount.textContent = '0';
    els.scannedCount.textContent = '0';
    els.enabledToggle.checked = false;
    els.enabledToggle.disabled = true;
  }

  function act(type, id) {
    if (!activeTabId) return;
    const item = ((state && state.hidden) || []).find(function (h) {
      return h.id === id;
    });
    const isLabel = !!item && item.source === 'label';
    sendToTab(activeTabId, { type: type, id: id }).then(function (s) {
      if (!s) {
        toast('页面未响应，请刷新后重试');
        return;
      }
      if (type === 'ZAB_CONFIRM') confirmed.add(id);
      renderState(s);
      if (type === 'ZAB_CONFIRM') toast('已确认，感谢反馈');
      else toast(isLabel ? '已恢复显示（平台标注内容）' : '已恢复显示，并记为误判样本');
    });
  }

  function refreshState() {
    if (!activeTabId) return;
    sendToTab(activeTabId, { type: 'ZAB_GET_PAGE_STATE' }).then(function (s) {
      if (s) renderState(s);
      loadFeedbackCount();
    });
  }

  function loadFeedbackCount() {
    chrome.storage.local.get({ zab_feedback: [] }, function (data) {
      const n = (data.zab_feedback || []).length;
      els.exportBtn.textContent = n > 0 ? '导出反馈数据 (' + n + ')' : '导出反馈数据';
    });
  }

  function exportFeedback() {
    chrome.storage.local.get({ zab_feedback: [] }, function (data) {
      const arr = data.zab_feedback || [];
      if (!arr.length) {
        toast('暂无反馈数据');
        return;
      }
      const jsonl = arr.map(function (x) { return JSON.stringify(x); }).join('\n') + '\n';
      const blob = new Blob([jsonl], { type: 'application/x-ndjson' });
      const url = URL.createObjectURL(blob);
      const d = new Date();
      const stamp =
        d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
      const a = document.createElement('a');
      a.href = url;
      a.download = 'zab-feedback-' + stamp + '.jsonl';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () {
        URL.revokeObjectURL(url);
      }, 5000);
      toast('已导出 ' + arr.length + ' 条反馈');
      loadFeedbackCount();
    });
  }

  els.enabledToggle.addEventListener('change', function () {
    chrome.storage.sync.set({ enabled: els.enabledToggle.checked }, function () {
      setTimeout(refreshState, 320);
    });
  });

  els.exportBtn.addEventListener('click', exportFeedback);

  els.settingsBtn.addEventListener('click', function () {
    chrome.runtime.openOptionsPage();
  });

  function init() {
    loadFeedbackCount();
    queryActiveTab().then(function (tab) {
      if (!tab) {
        renderUnavailable();
        return;
      }
      activeTabId = tab.id;
      return sendToTab(tab.id, { type: 'ZAB_GET_PAGE_STATE' }).then(function (s) {
        if (!s) {
          renderUnavailable();
          return;
        }
        renderState(s);
      });
    });
  }

  init();
})();
