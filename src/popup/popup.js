(function () {
  'use strict';

  const R = typeof ZAB !== 'undefined' && ZAB.report ? ZAB.report : null;

  const els = {
    statusText: document.getElementById('statusText'),
    enabledToggle: document.getElementById('enabledToggle'),
    hiddenCount: document.getElementById('hiddenCount'),
    scannedCount: document.getElementById('scannedCount'),
    error: document.getElementById('error'),
    empty: document.getElementById('empty'),
    list: document.getElementById('list'),
    missedBtn: document.getElementById('missedBtn'),
    exportBtn: document.getElementById('exportBtn'),
    settingsBtn: document.getElementById('settingsBtn'),
    toast: document.getElementById('toast'),
    // 提交漏报面板
    reportPanel: document.getElementById('reportPanel'),
    reportClose: document.getElementById('reportClose'),
    missedForm: document.getElementById('missedForm'),
    missedUrl: document.getElementById('missedUrl'),
    missedNote: document.getElementById('missedNote'),
    missedTarget: document.getElementById('missedTarget'),
    missedSnippetWrap: document.getElementById('missedSnippetWrap'),
    missedSnippet: document.getElementById('missedSnippet'),
    missedError: document.getElementById('missedError'),
    missedCancel: document.getElementById('missedCancel')
  };

  let activeTabId = null;
  let state = null;
  let toastTimer = null;
  let reportOpen = false;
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
    els.enabledToggle.disabled = false;
    els.enabledToggle.checked = !!s.enabled;
    els.missedBtn.disabled = !R;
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
    els.missedBtn.disabled = true;
    closeReport();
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

  // ---------------------------------------------------------------------------
  // 提交漏报：打开本仓库 GitHub Issue 表单并预填当前回答链接
  // ---------------------------------------------------------------------------

  function reportError(text) {
    els.missedError.textContent = text;
    els.missedError.classList.toggle('hidden', !text);
  }

  function pct(score) {
    const n = Number(score) * 100;
    if (!isFinite(n)) return '—';
    return Math.round(n * 10) / 10 + '%';
  }

  function inputUrl() {
    return R ? R.normalizeUrl(els.missedUrl.value) : '';
  }

  /** 只有输入链接指向的那条内容，才附带它的检测结果与正文片段 */
  function candidateFor(url) {
    const t = state && state.target;
    if (!t || !url || !R) return null;
    return R.targetIdFromUrl(url) === t.id ? t : null;
  }

  function refreshTarget() {
    if (!R) return;
    const url = inputUrl();
    const target = candidateFor(url);
    els.missedSnippetWrap.classList.add('hidden');
    els.missedSnippet.textContent = '';
    els.missedTarget.classList.remove('warn');

    if (!url) {
      els.missedTarget.textContent = '默认填入当前页面链接，也可以粘贴某条回答的分享链接。';
      return;
    }
    if (!R.isZhihuUrl(url)) {
      els.missedTarget.textContent = '仅支持知乎链接（zhihu.com）。';
      els.missedTarget.classList.add('warn');
      return;
    }
    const type = R.pageTypeFromUrl(url);
    if (target && !target.hidden) {
      const threshold = state ? Math.round(state.threshold * 100) : 78;
      els.missedTarget.textContent =
        '已定位《' + target.title + '》 · 当前得分 ' + pct(target.score) + '（阈值 ' + threshold + '%）';
      if (target.snippet) {
        els.missedSnippet.textContent = target.snippet;
        els.missedSnippetWrap.classList.remove('hidden');
      }
      return;
    }
    if (target && target.hidden) {
      els.missedTarget.textContent =
        '这条回答已被隐藏（得分 ' + pct(target.score) + '）；如果是误判，请关闭本面板后在列表里点“恢复显示”。';
      return;
    }
    if (type === R.PAGE_TYPES.answer || type === R.PAGE_TYPES.article || type === R.PAGE_TYPES.pin) {
      els.missedTarget.textContent =
        '页面中还没有这条内容的检测记录（可能未刷新或卡片没扫到）；仍可提交链接，正文片段请在 GitHub 表单里补充。';
    } else {
      els.missedTarget.textContent =
        '这是' + type + '链接，只提交页面地址；要反馈某条回答，请粘贴它的分享链接。';
    }
  }

  function openReport() {
    if (!R || !state) return;
    reportOpen = true;
    els.reportPanel.classList.remove('hidden');
    els.missedUrl.value = state.url || '';
    els.missedNote.value = '';
    reportError('');
    refreshTarget();
    setTimeout(function () {
      els.missedNote.focus();
    }, 0);
  }

  function closeReport() {
    if (!reportOpen) return;
    reportOpen = false;
    els.reportPanel.classList.add('hidden');
    reportError('');
  }

  function submitMissed(ev) {
    if (ev) ev.preventDefault();
    if (!R) return;
    const url = inputUrl();
    if (!url) {
      reportError('请填写回答链接');
      els.missedUrl.focus();
      return;
    }
    if (!R.isZhihuUrl(url)) {
      reportError('仅支持知乎链接（https://www.zhihu.com/… 或 https://zhuanlan.zhihu.com/…）');
      els.missedUrl.focus();
      return;
    }
    const target = candidateFor(url);
    const usable = target && !target.hidden ? target : null;
    const version =
      (chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '';
    let href;
    try {
      href = R.buildMissedIssueUrl({
        url: url,
        title: (state && state.title) || '',
        env: R.describeEnv(navigator.userAgent, version),
        note: els.missedNote.value,
        snippet: usable ? usable.snippet : '',
        score: usable ? usable.score : undefined,
        threshold: usable && state ? state.threshold : undefined
      });
    } catch (e) {
      reportError('生成提交链接失败，请重试');
      return;
    }
    reportError('');
    try {
      chrome.tabs.create({ url: href }, function () {
        if (chrome.runtime.lastError) {
          reportError('无法打开新标签页：' + chrome.runtime.lastError.message);
          return;
        }
        window.close();
      });
    } catch (e) {
      reportError('无法打开新标签页，请重试');
    }
  }

  els.enabledToggle.addEventListener('change', function () {
    chrome.storage.sync.set({ enabled: els.enabledToggle.checked }, function () {
      setTimeout(refreshState, 320);
    });
  });

  els.exportBtn.addEventListener('click', exportFeedback);

  els.settingsBtn.addEventListener('click', function () {
    // Firefox 的 openOptionsPage 返回 Promise，失败时吞掉拒绝；Chrome 走回调/无返回
    try {
      const ret = chrome.runtime.openOptionsPage();
      if (ret && typeof ret.then === 'function') ret.then(null, function () {});
    } catch (e) {
      /* ignore */
    }
  });

  els.missedBtn.addEventListener('click', openReport);
  els.reportClose.addEventListener('click', closeReport);
  els.missedCancel.addEventListener('click', closeReport);
  els.missedForm.addEventListener('submit', submitMissed);
  els.missedUrl.addEventListener('input', function () {
    reportError('');
    refreshTarget();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && reportOpen) closeReport();
  });

  function init() {
    loadFeedbackCount();
    els.missedBtn.disabled = true;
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
