/**
 * 内容脚本：扫描知乎页面上的回答 / 想法 / 文章卡片，命中后把整张卡片从版面中隐藏。
 *
 * 运行环境：
 * - 正式：Chrome 扩展 isolated world（可访问 chrome.storage / chrome.runtime）
 * - 演示：demo/mock-zhihu.html 直接以 <script> 引入（chrome 不存在时自动降级为纯本地逻辑）
 */
(function (global) {
  const ZAB = global.ZAB;
  if (!ZAB || !ZAB.scorer || !ZAB.features || !ZAB.lexicon) {
    console.warn('[ZAB] 检测模块未加载，内容脚本退出');
    return;
  }
  const F = ZAB.features;

  const hasChrome = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);

  const ITEM_SELECTOR = [
    '.ContentItem.AnswerItem',
    '.ContentItem.ArticleItem',
    '.ContentItem.PinItem',
    '.AnswerItem',
    '.ArticleItem',
    '.PinItem',
    '.SearchResult-Card',
    '.TopstoryItem',
    '.List-item',
    '.Post-Main'
  ].join(',');

  const CONTENT_SELECTOR = '.RichText, .Post-RichText, .RichContent-inner, [itemprop="articleBody"]';

  // 这些区域里的 RichText 不是回答正文，直接跳过
  const EXCLUDE_ANCESTOR =
    '.Comments-container, .CommentItem, .CommentContent, .QuestionHeader, .QuestionRichText, ' +
    '.Recommendations-container, .Reward, .KfeCollection-PaidConsultCard, .Post-Header';

  const STYLE_ID = 'zab-style';
  const MAX_SIGNALS_IN_STATE = 6;
  // 找平台标注时跳过的区域：正文、标题、评论区、作者信息。
  // 这些地方可能出现"如何评价包含 AI 辅助创作标签"之类的句子，不能当标注。
  const LABEL_EXCLUDE =
    '.Comments-container, .CommentItem, .RichText, .Post-RichText, .RichContent-inner, ' +
    '.ContentItem-title, .QuestionItem-title, .Post-Title, .AuthorInfo, .UserLink, h1, h2, h3';
  const LABEL_ATTRS = ['title', 'aria-label', 'data-tooltip'];
  const SKIP_TAGS = /^(?:SCRIPT|STYLE|NOSCRIPT|TEXTAREA|TEMPLATE)$/;

  const settings = Object.assign({}, ZAB.DEFAULTS);
  const records = new Map(); // id -> record
  const restored = new Set(); // 本页被用户手动恢复的条目 id，session 级

  let observer = null;
  let scanTimer = null;
  let pendingNodes = [];

  // ---------------------------------------------------------------------------
  // 文本 / DOM 提取
  // ---------------------------------------------------------------------------

  function hash(str) {
    return F.hashText(str);
  }

  function isVisible(el) {
    return !!(el && el.isConnected !== false);
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = '.zab-hidden{display:none!important}';
    (document.head || document.documentElement).appendChild(style);
  }

  /**
   * 从候选节点向上找到"整张卡片"的根元素。
   * 知乎经常是 .TopstoryItem > .ContentItem.AnswerItem 这种嵌套，要取最外层，
   * 否则只藏正文、作者栏和操作栏还留在页面上。
   */
  function resolveRoot(node) {
    if (!node) return null;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return null;
    let root = el.closest(ITEM_SELECTOR);
    if (!root) return null;
    let p = root.parentElement;
    let hops = 0;
    while (p && hops < 4) {
      if (p.matches && p.matches(ITEM_SELECTOR)) root = p;
      p = p.parentElement;
      hops++;
    }
    return root;
  }

  function pickContent(root) {
    if (!root || !root.querySelectorAll) return null;
    const nodes = root.querySelectorAll(CONTENT_SELECTOR);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (el.closest && el.closest(EXCLUDE_ANCESTOR)) continue;
      return el;
    }
    return null;
  }

  function extractText(contentEl) {
    // innerText 会保留段落 / 列表项之间的换行，也自动忽略 display:none 的内容
    const raw = (contentEl.innerText || contentEl.textContent || '').trim();
    return F.normalizeText(raw);
  }

  function extractDomFeatures(contentEl) {
    const cap = function (n) {
      return Math.min(n, 30);
    };
    return {
      boldCount: cap(contentEl.querySelectorAll('b, strong').length),
      listItemCount: cap(contentEl.querySelectorAll('li').length),
      headingCount: cap(contentEl.querySelectorAll('h1, h2, h3, h4').length)
    };
  }

  function parseZop(root) {
    const el = root.matches && root.matches('[data-zop]') ? root : root.querySelector && root.querySelector('[data-zop]');
    if (!el) return null;
    try {
      const raw = el.getAttribute('data-zop');
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function firstText(root, selector) {
    const el = root.querySelector(selector);
    if (!el) return '';
    return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function detectType(root, zopType) {
    if (zopType === 'answer') return '回答';
    if (zopType === 'article') return '文章';
    if (zopType === 'pin') return '想法';
    const cls = root.className || '';
    if (/ArticleItem/.test(cls)) return '文章';
    if (/PinItem/.test(cls)) return '想法';
    if (/AnswerItem|SearchResult-Card|TopstoryItem|List-item|Post-Main/.test(cls)) return '回答';
    return '内容';
  }

  function buildInfo(root, text) {
    const zop = parseZop(root) || {};
    const type = detectType(root, zop.type);

    let author = zop.authorName || firstText(root, '.AuthorInfo-name, a[itemprop="name"], .UserLink-link, .AuthorInfo');
    author = (author || '匿名用户').slice(0, 30);

    let title = zop.title || firstText(root, '.ContentItem-title, .QuestionItem-title');
    if (!title) {
      const qh = document.querySelector('.QuestionHeader-title');
      title = qh ? (qh.innerText || qh.textContent || '').trim() : '';
    }
    title = (title || '无标题内容').replace(/\s+/g, ' ').slice(0, 80);

    const id = zop.itemId ? String(zop.itemId) : 'h_' + hash(text);

    return { id: id, type: type, title: title, author: author };
  }

  /**
   * 在卡片元信息区里找平台的 AI 创作标注（如"包含 AI 辅助创作"）。
   * 只看正文 / 标题 / 作者 / 评论区之外的短文本，以及 title / aria-label 等属性，
   * 避免把正文里讨论"AI 辅助创作"的句子误当成标注。
   */
  function findDisclosureLabel(root, contentEl) {
    if (!root) return null;

    // 1) 短文本节点
    if (root.ownerDocument && root.ownerDocument.createTreeWalker) {
      const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
      let node;
      while ((node = walker.nextNode())) {
        const raw = node.nodeValue;
        if (!raw || raw.length > 80) continue;
        const hit = F.matchDisclosure(raw, 80);
        if (!hit) continue;
        const parent = node.parentElement;
        if (!parent) continue;
        if (SKIP_TAGS.test(parent.tagName)) continue;
        if (contentEl && (parent === contentEl || contentEl.contains(parent))) continue;
        if (parent.closest && parent.closest(LABEL_EXCLUDE)) continue;
        return { text: hit, via: 'text' };
      }
    }

    // 2) 属性兜底：有些标注只挂在 tooltip / aria-label 上
    const nodes = root.querySelectorAll('[title], [aria-label], [data-tooltip]');
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (contentEl && (el === contentEl || contentEl.contains(el))) continue;
      if (el.closest && el.closest(LABEL_EXCLUDE)) continue;
      for (let j = 0; j < LABEL_ATTRS.length; j++) {
        const val = el.getAttribute(LABEL_ATTRS[j]);
        const hit = val ? F.matchDisclosure(val, 80) : '';
        if (hit) return { text: hit, via: LABEL_ATTRS[j] };
      }
    }
    return null;
  }

  function makeLabelResult(label) {
    return {
      score: 1,
      raw: 99,
      hard: true, // 平台标注：无条件命中，不走阈值
      signals: [{ id: 'platformLabel', label: '平台标注："' + label.text + '"', delta: 0, hard: true }],
      meta: { label: label.text, via: label.via, length: 0, sentenceCV: 0 }
    };
  }

  // ---------------------------------------------------------------------------
  // 检测与隐藏
  // ---------------------------------------------------------------------------

  // 'short' / 'empty' 是可重试状态：知乎存在先渲染卡片骨架、后填充正文的情况，
  // 之后有新节点加入时会重新检测；其余状态（skip / clean / hidden）为终态。
  function isRetryableState(state) {
    return state === 'short' || state === 'empty';
  }

  function inspect(root) {
    if (!root) return null;
    const state = root.dataset.zabState;
    if (state && !isRetryableState(state)) return null;
    if (root.closest && root.closest('.Comments-container, .CommentItem')) {
      root.dataset.zabState = 'skip';
      return null;
    }

    const contentEl = pickContent(root);
    const label = findDisclosureLabel(root, contentEl);

    if (!label && !contentEl) {
      root.dataset.zabState = 'empty';
      return null;
    }

    const text = contentEl ? extractText(contentEl) : '';
    // 平台已标注的直接进入判定，不受最小正文长度限制（标注本身就是证据）
    if (!label && text.length < settings.minLength) {
      root.dataset.zabState = 'short';
      return null;
    }

    const info = buildInfo(root, text || (label ? label.text : ''));

    // 同一内容（同 id）可能因为 SPA 重渲染换成新的 DOM 节点
    const existing = records.get(info.id);
    if (existing) {
      let touched = false;
      if (existing.root !== root) {
        existing.root = root;
        existing.contentEl = contentEl;
        existing.info = info;
        root.classList.toggle('zab-hidden', existing.hidden);
        root.dataset.zabState = existing.hidden ? 'hidden' : 'clean';
        touched = true;
      }
      // 先前按正文判为正常，后来平台补上了 AI 标注：升级为直屏蔽
      if (label && !existing.result.hard) {
        existing.result = makeLabelResult(label);
        touched = true;
      }
      return touched ? existing : null;
    }

    const result = label ? makeLabelResult(label) : ZAB.scorer.score(text, extractDomFeatures(contentEl));
    const rec = {
      id: info.id,
      root: root,
      contentEl: contentEl,
      info: info,
      text: text,
      result: result,
      hidden: false,
      feedback: {}
    };
    records.set(info.id, rec);
    return rec;
  }

  function shouldHide(rec) {
    if (!settings.enabled || restored.has(rec.id)) return false;
    if (rec.result.hard) return settings.blockLabeled !== false;
    return rec.text.length >= settings.minLength && rec.result.score >= settings.threshold;
  }

  function applyRecord(rec) {
    const hide = shouldHide(rec);
    if (hide && !rec.hidden) {
      rec.root.classList.add('zab-hidden');
      rec.root.dataset.zabState = 'hidden';
      rec.hidden = true;
    } else if (!hide && rec.hidden) {
      rec.root.classList.remove('zab-hidden');
      rec.root.dataset.zabState = 'clean';
      rec.hidden = false;
    } else {
      rec.root.dataset.zabState = hide ? 'hidden' : 'clean';
    }
  }

  function applyDecisions() {
    for (const rec of records.values()) applyRecord(rec);
    notifyBadge();
    dispatchState();
  }

  function scanElement(scope) {
    if (!scope || (scope.nodeType !== 1 && scope.nodeType !== 9)) return;
    const candidates = [];
    if (scope.nodeType === 1 && scope.matches && scope.matches(ITEM_SELECTOR)) candidates.push(scope);
    if (scope.querySelectorAll) {
      const found = scope.querySelectorAll(ITEM_SELECTOR);
      for (let i = 0; i < found.length; i++) candidates.push(found[i]);
    }
    if (!candidates.length) return;

    const seen = new Set();
    const fresh = [];
    for (let i = 0; i < candidates.length; i++) {
      const root = resolveRoot(candidates[i]);
      if (!root || seen.has(root)) continue;
      seen.add(root);
      const state = root.dataset.zabState;
      if (!state || isRetryableState(state)) fresh.push(root);
    }
    if (!fresh.length) return;

    // 读阶段：只读 DOM 与文本，不做样式写入
    const touched = [];
    for (let i = 0; i < fresh.length; i++) {
      const rec = inspect(fresh[i]);
      if (rec) touched.push(rec);
    }
    // 写阶段：统一隐藏
    for (let i = 0; i < touched.length; i++) applyRecord(touched[i]);

    notifyBadge();
    dispatchState();
  }

  function rescanAll() {
    for (const rec of records.values()) {
      try {
        delete rec.root.dataset.zabState;
      } catch (e) {
        /* 节点已不在 DOM 中 */
      }
    }
    records.clear();
    scanElement(document.body);
    applyDecisions();
  }

  // ---------------------------------------------------------------------------
  // 对外状态 / 角标
  // ---------------------------------------------------------------------------

  function pageTitle() {
    const qh = document.querySelector('.QuestionHeader-title');
    const raw = (qh && (qh.innerText || qh.textContent)) || document.title || '';
    return String(raw)
      .replace(/\s+/g, ' ')
      .replace(/\s*[-–—|]\s*知乎\s*$/, '')
      .trim()
      .slice(0, 80);
  }

  /**
   * 当前地址指向的那条内容（/answer/<id>、/p/<id>、/pin/<id> 或 ?answer=<id>）的检测记录。
   * 弹窗「提交漏报」用它带出标题、得分与正文片段；不在详情页或没扫到该卡片时返回 null。
   */
  function targetForUrl() {
    const report = ZAB.report;
    if (!report || typeof report.targetIdFromUrl !== 'function') return null;
    const id = report.targetIdFromUrl(location.href);
    if (!id) return null;
    const rec = records.get(id);
    if (!rec) return null;
    return {
      id: rec.id,
      type: rec.info.type,
      title: rec.info.title,
      author: rec.info.author,
      hidden: !!rec.hidden,
      score: rec.result.score,
      raw: rec.result.raw,
      length: (rec.text || '').length,
      snippet: (rec.text || '').slice(0, 300)
    };
  }

  function publicState() {
    const hidden = [];
    for (const rec of records.values()) {
      if (!rec.hidden) continue;
      hidden.push({
        id: rec.id,
        title: rec.info.title,
        author: rec.info.author,
        type: rec.info.type,
        source: rec.result.hard ? 'label' : 'rule',
        score: rec.result.score,
        raw: rec.result.raw,
        hash: hash(rec.text || rec.info.title),
        snippet: (rec.text || '').slice(0, 200),
        reasons: rec.result.signals.slice(0, MAX_SIGNALS_IN_STATE).map(function (s) {
          return { label: s.label, delta: s.delta };
        })
      });
    }
    hidden.sort(function (a, b) {
      if (a.source !== b.source) return a.source === 'label' ? -1 : 1;
      return b.score - a.score;
    });
    return {
      url: location.href,
      title: pageTitle(),
      target: targetForUrl(),
      hidden: hidden,
      hiddenCount: hidden.length,
      labeledCount: hidden.filter(function (h) { return h.source === 'label'; }).length,
      scanned: records.size,
      enabled: settings.enabled,
      threshold: settings.threshold,
      minLength: settings.minLength
    };
  }

  function notifyBadge() {
    const state = publicState();
    if (hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
      try {
        chrome.runtime.sendMessage({ type: 'ZAB_BADGE', count: state.hiddenCount }, function () {
          void chrome.runtime.lastError;
        });
      } catch (e) {
        /* 扩展更新后旧页面会失联，忽略 */
      }
    }
  }

  function dispatchState() {
    try {
      document.dispatchEvent(new CustomEvent('zab:state', { detail: publicState() }));
    } catch (e) {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------------------
  // 反馈（仅本地，用户主动导出才离开浏览器）
  // ---------------------------------------------------------------------------

  function recordFeedback(kind, rec) {
    if (!hasChrome || !chrome.storage || !chrome.storage.local) return;
    if (rec.feedback[kind]) return; // 同一条目同类型只记一次
    rec.feedback[kind] = true;
    const entry = {
      kind: kind, // 'false_positive' | 'confirmed'
      ts: Date.now(),
      id: rec.id,
      type: rec.info.type,
      title: rec.info.title,
      author: rec.info.author,
      url: location.href.split('#')[0],
      hash: hash(rec.text || rec.info.title),
      source: rec.result.hard ? 'label' : 'rule',
      score: rec.result.score,
      raw: rec.result.raw,
      snippet: (rec.text || '').slice(0, 300),
      reasons: rec.result.signals.slice(0, MAX_SIGNALS_IN_STATE).map(function (s) {
        return s.label;
      }),
      detector: 'rules-v0.2.2'
    };
    try {
      chrome.storage.local.get({ zab_feedback: [] }, function (data) {
        const arr = data.zab_feedback || [];
        arr.push(entry);
        if (arr.length > 2000) arr.splice(0, arr.length - 2000);
        chrome.storage.local.set({ zab_feedback: arr });
      });
    } catch (e) {
      /* ignore */
    }
  }

  function restore(id) {
    const rec = records.get(id);
    if (!rec) return;
    restored.add(id);
    rec.hidden = false;
    rec.root.classList.remove('zab-hidden');
    rec.root.dataset.zabState = 'clean';
    // 平台标注不是检测器的误判，恢复时不记入误判样本
    if (!rec.result.hard) recordFeedback('false_positive', rec);
  }

  function confirm(id) {
    const rec = records.get(id);
    if (!rec) return;
    recordFeedback('confirmed', rec);
  }

  // ---------------------------------------------------------------------------
  // 消息通道（给 popup 用）
  // ---------------------------------------------------------------------------

  function registerMessaging() {
    if (!hasChrome || !chrome.runtime || !chrome.runtime.onMessage) return;
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.type) return;
      if (msg.type === 'ZAB_GET_PAGE_STATE') {
        sendResponse(publicState());
        return;
      }
      if (msg.type === 'ZAB_RESTORE') {
        restore(String(msg.id || ''));
        notifyBadge();
        sendResponse(publicState());
        return;
      }
      if (msg.type === 'ZAB_CONFIRM') {
        confirm(String(msg.id || ''));
        sendResponse(publicState());
        return;
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 设置
  // ---------------------------------------------------------------------------

  function applyStoredSettings(values) {
    if (!values) return;
    if (typeof values.enabled === 'boolean') settings.enabled = values.enabled;
    if (typeof values.blockLabeled === 'boolean') settings.blockLabeled = values.blockLabeled;
    const t = Number(values.threshold);
    if (isFinite(t) && t > 0 && t < 1) settings.threshold = t;
    const m = Number(values.minLength);
    if (isFinite(m) && m >= 20) settings.minLength = m;
  }

  function loadSettings(cb) {
    if (!hasChrome || !chrome.storage || !chrome.storage.sync) {
      cb();
      return;
    }
    try {
      chrome.storage.sync.get(ZAB.DEFAULTS, function (values) {
        applyStoredSettings(values);
        cb();
      });
    } catch (e) {
      cb();
    }
  }

  function watchSettings() {
    if (!hasChrome || !chrome.storage || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'sync') return;
      let changed = false;
      const patch = {};
      for (const key of Object.keys(ZAB.DEFAULTS)) {
        if (changes[key]) {
          patch[key] = changes[key].newValue;
          changed = true;
        }
      }
      if (!changed) return;
      applyStoredSettings(patch);
      rescanAll();
    });
  }

  // ---------------------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------------------

  function handleMutations(mutations) {
    for (let i = 0; i < mutations.length; i++) {
      const added = mutations[i].addedNodes;
      for (let j = 0; j < added.length; j++) {
        if (added[j].nodeType === 1) pendingNodes.push(added[j]);
      }
    }
    if (!pendingNodes.length || scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      const nodes = pendingNodes;
      pendingNodes = [];
      let changed = false;
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (!isVisible(node)) continue;
        scanElement(node);
        changed = true;
      }
      if (changed) dispatchState();
    }, 180);
  }

  function start() {
    injectStyle();
    loadSettings(function () {
      scanElement(document.body);
      notifyBadge();
      dispatchState();
      watchSettings();
      registerMessaging();
      if (observer) observer.disconnect();
      observer = new MutationObserver(handleMutations);
      observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
    });
  }

  ZAB.content = {
    start: start,
    getState: publicState,
    rescanAll: rescanAll,
    restore: restore,
    // 开发调试用：返回本页所有已检测条目的打分细节
    debugRecords: function () {
      return Array.from(records.values()).map(function (r) {
        return {
          id: r.id,
          title: r.info.title,
          hidden: r.hidden,
          source: r.result.hard ? 'label' : 'rule',
          score: r.result.score,
          raw: r.result.raw,
          length: r.text.length,
          cv: r.result.meta.sentenceCV,
          text: r.text,
          signals: r.result.signals
        };
      });
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
