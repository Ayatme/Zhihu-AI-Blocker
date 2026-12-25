/**
 * 漏报提交：把当前回答链接组织成 GitHub Issue 表单（.github/ISSUE_TEMPLATE/sample_report.yml）
 * 可预填的 URL。纯函数，无 DOM / 无 chrome 依赖，弹窗与 Node 测试共用。
 *
 * 注意：
 * - 扩展本身不上传任何内容；这里只拼一个 https://github.com/... 的链接，由浏览器打开、
 *   用户登录 GitHub 并确认提交。
 * - 查询参数名必须等于 Issue 模板里的字段 id（kind / page_type / url / snippet / reason / env）；
 *   下拉选项文本必须与模板 options 逐字一致，tests/run.js 会校验，改模板时请同步这里。
 */
(function (root, factory) {
  const api = factory();
  if (root) {
    if (root.ZAB) root.ZAB.report = api;
    else root.ZAB = { report: api };
  }
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REPO = 'Ayatme/Zhihu-AI-Blocker';
  const NEW_ISSUE_BASE = 'https://github.com/' + REPO + '/issues/new';
  const TEMPLATE = 'sample_report.yml';

  // 与 sample_report.yml 的 options 逐字一致（全角冒号、空格都不能改）
  const KIND_MISSED = '漏判：AI 内容没有被隐藏';
  const PAGE_TYPES = {
    feed: '首页 / 推荐流',
    question: '问题页回答列表',
    answer: '回答详情页',
    article: '专栏文章',
    pin: '想法',
    search: '搜索页',
    people: '个人主页',
    other: '其他'
  };

  const TITLE_PREFIX = '[漏报] ';
  const DEFAULT_TITLE = '疑似 AI 回答未被隐藏';
  const DEFAULT_REASON = '疑似 AI 生成，但扩展没有隐藏。';
  const MAX_TITLE = 60;
  const MAX_NOTE = 500;
  const MAX_SNIPPET = 300;

  function parseUrl(url) {
    try {
      return new URL(String(url || '').trim());
    } catch (e) {
      return null;
    }
  }

  function isZhihuUrl(url) {
    const u = parseUrl(url);
    if (!u) return false;
    const host = u.hostname.toLowerCase();
    return host === 'zhihu.com' || host.endsWith('.zhihu.com');
  }

  /** 去掉首尾空白与 #hash，保留其余查询参数 */
  function normalizeUrl(url) {
    const raw = String(url || '').trim();
    const u = parseUrl(raw);
    if (!u) return raw;
    u.hash = '';
    return u.href;
  }

  /** 把知乎链接归类到 Issue 模板「页面类型」的选项文本 */
  function pageTypeFromUrl(url) {
    const u = parseUrl(url);
    if (!u) return PAGE_TYPES.other;
    const host = u.hostname.toLowerCase();
    const path = u.pathname || '/';

    if (/^\/p\/\d+/.test(path)) return PAGE_TYPES.article;
    if (host === 'zhuanlan.zhihu.com') return PAGE_TYPES.other;
    if (host !== 'www.zhihu.com' && host !== 'zhihu.com') return PAGE_TYPES.other;

    if (/^\/question\/\d+\/answer\/\d+/.test(path)) return PAGE_TYPES.answer;
    if (/^\/question\/\d+/.test(path)) return PAGE_TYPES.question;
    if (/^\/answer\/\d+/.test(path)) return PAGE_TYPES.answer;
    if (/^\/pin\/\d+/.test(path)) return PAGE_TYPES.pin;
    if (/^\/search(?:\/|$)/.test(path)) return PAGE_TYPES.search;
    if (/^\/people\/[^/]+/.test(path)) return PAGE_TYPES.people;
    if (path === '/' || /^\/follow(?:\/|$)/.test(path)) return PAGE_TYPES.feed;
    return PAGE_TYPES.other;
  }

  /**
   * 从链接里取内容 id（回答 / 文章 / 想法），用于在页面检测记录里定位对应条目。
   * 问题页 URL 没有具体回答时返回空串。
   */
  function targetIdFromUrl(url) {
    const u = parseUrl(url);
    if (!u) return '';
    const m =
      u.pathname.match(/\/answer\/(\d+)/) ||
      u.pathname.match(/\/p\/(\d+)/) ||
      u.pathname.match(/\/pin\/(\d+)/);
    if (m) return m[1];
    const q = u.search.match(/[?&]answer=(\d+)/);
    return q ? q[1] : '';
  }

  /** 形如 "v0.3.0 / Chrome 141 / Windows" 的环境描述，用于预填 env 字段 */
  function describeEnv(ua, version) {
    const s = String(ua || '');
    let browser = '';
    let m = s.match(/\bEdg\/(\d+)/);
    if (m) browser = 'Edge ' + m[1];
    else if ((m = s.match(/\bOPR\/(\d+)/))) browser = 'Opera ' + m[1];
    else if ((m = s.match(/\b(?:HeadlessChrome|Chromium|Chrome)\/(\d+)/))) browser = 'Chrome ' + m[1];
    else if ((m = s.match(/\bFirefox\/(\d+)/))) browser = 'Firefox ' + m[1];

    let os = '';
    if (/Windows/.test(s)) os = 'Windows';
    else if (/Mac OS X|Macintosh/.test(s)) os = 'macOS';
    else if (/CrOS/.test(s)) os = 'ChromeOS';
    else if (/Android/.test(s)) os = 'Android';
    else if (/Linux/.test(s)) os = 'Linux';

    const parts = [];
    const v = String(version || '').replace(/^v/i, '');
    if (v) parts.push('v' + v);
    if (browser) parts.push(browser);
    if (os) parts.push(os);
    return parts.join(' / ');
  }

  function cleanTitle(title) {
    const t = String(title || '')
      .replace(/\s+/g, ' ')
      .replace(/\s*[-–—|]\s*知乎\s*$/, '')
      .trim();
    return (t || DEFAULT_TITLE).slice(0, MAX_TITLE);
  }

  function buildReason(opts) {
    const note = String(opts.note || '').trim().slice(0, MAX_NOTE);
    const parts = [note || DEFAULT_REASON];
    const score = Number(opts.score);
    const threshold = Number(opts.threshold);
    if (opts.score !== undefined && opts.score !== null && isFinite(score)) {
      let line = '扩展本地得分 ' + (score * 100).toFixed(1) + '%';
      if (opts.threshold !== undefined && opts.threshold !== null && isFinite(threshold)) {
        line += '（阈值 ' + (threshold * 100).toFixed(0) + '%）';
      }
      parts.push(line);
    }
    return parts.join('\n\n');
  }

  /**
   * 生成预填好的 GitHub 新建 Issue 链接。
   * @param {object} opts { url, title?, note?, env?, snippet?, score?, threshold?, pageType? }
   */
  function buildMissedIssueUrl(opts) {
    const o = opts || {};
    const url = normalizeUrl(o.url);
    const pageType = o.pageType || pageTypeFromUrl(url);
    const params = [
      ['template', TEMPLATE],
      ['title', TITLE_PREFIX + cleanTitle(o.title)],
      ['kind', KIND_MISSED],
      ['page_type', pageType],
      ['url', url],
      ['reason', buildReason(o)]
    ];
    const snippet = String(o.snippet || '').trim().slice(0, MAX_SNIPPET);
    if (snippet) params.splice(5, 0, ['snippet', snippet]);
    if (o.env) params.push(['env', String(o.env).slice(0, 120)]);

    const query = params
      .map(function (kv) {
        return encodeURIComponent(kv[0]) + '=' + encodeURIComponent(kv[1]);
      })
      .join('&');
    return NEW_ISSUE_BASE + '?' + query;
  }

  return {
    REPO: REPO,
    NEW_ISSUE_BASE: NEW_ISSUE_BASE,
    TEMPLATE: TEMPLATE,
    KIND_MISSED: KIND_MISSED,
    PAGE_TYPES: PAGE_TYPES,
    isZhihuUrl: isZhihuUrl,
    normalizeUrl: normalizeUrl,
    pageTypeFromUrl: pageTypeFromUrl,
    targetIdFromUrl: targetIdFromUrl,
    describeEnv: describeEnv,
    buildMissedIssueUrl: buildMissedIssueUrl
  };
});
