/**
 * 规则打分器：把一组可解释的"像 AI / 像真人"证据加权求和，再映射到 0~1 的置信度。
 *
 * 设计原则：
 * - 每个 delta 都对应一条人能看懂的理由，方便误判时向用户解释。
 * - 权重是 v0.2 的初始值，依据首批社区案例手工校准，仍需要用真实标注案例（data/）继续修正。
 * - 这是"基线层"。后续会加入本地小模型，这里只负责规则可覆盖的部分。
 */
(function (global) {
  const ZAB = (global.ZAB = global.ZAB || {});
  const L = ZAB.lexicon;
  const F = ZAB.features;

  const DEFAULT_THRESHOLD = 0.78;
  const CENTER = 4.6; // raw 分数等于 CENTER 时置信度为 0.5
  const SCALE = 1.5;

  function sigmoid(x) {
    return 1 / (1 + Math.exp(-x));
  }

  function round(n, digits) {
    const k = Math.pow(10, digits);
    return Math.round(n * k) / k;
  }

  function countList(text, list) {
    let n = 0;
    for (let i = 0; i < list.length; i++) n += F.countMatches(text, list[i]);
    return n;
  }

  function distinctTerms(text, terms, into) {
    for (let i = 0; i < terms.length; i++) {
      if (text.indexOf(terms[i]) !== -1) into.add(terms[i]);
    }
    return into;
  }

  /**
   * @param {string} inputText 回答 / 想法 / 文章的纯文本
   * @param {object} [dom] DOM 侧特征：{ boldCount, listItemCount, headingCount }
   * @param {object} [options] 预留：{ weights }
   * @returns {{score:number, raw:number, signals:Array<{id:string,label:string,delta:number}>, meta:object}}
   */
  function score(inputText, dom, options) {
    const d = dom || {};
    const text = F.normalizeText(inputText);
    const len = text.length;

    const sentences = F.splitSentences(text);
    const paragraphs = F.splitParagraphs(text);
    const sentenceCV = F.cv(sentences.map(function (s) { return s.length; }));
    const paragraphCV = F.cv(paragraphs.map(function (p) { return p.length; }));

    const meta = {
      length: len,
      sentenceCount: sentences.length,
      paragraphCount: paragraphs.length,
      sentenceCV: round(sentenceCV, 3),
      paragraphCV: round(paragraphCV, 3)
    };

    if (len < 30) {
      return { score: 0, raw: 0, signals: [], meta: meta };
    }

    const signals = [];
    function add(id, label, delta) {
      if (delta !== 0) signals.push({ id: id, label: label, delta: round(delta, 2) });
    }

    // ==================== AI 侧证据（正分） ====================

    // 1. 模板化开头
    const head = text.slice(0, 60);
    let openHits = 0;
    for (let i = 0; i < L.openingTemplates.length; i++) {
      if (L.openingTemplates[i].test(head)) openHits++;
    }
    add('opening', '模板化开头（"随着…""在当今…""作为一名…"）', openHits >= 2 ? 2.4 : openHits === 1 ? 1.8 : 0);

    // 2. 模板化结尾 / 升华
    const tail = text.slice(Math.max(0, len - 120));
    let closeHits = 0;
    for (let i = 0; i < L.closingTemplates.length; i++) {
      if (L.closingTemplates[i].test(tail)) closeHits++;
    }
    add('closing', '模板化结尾或升华（"希望对你有所帮助""综上"）', closeHits >= 2 ? 2.4 : closeHits === 1 ? 1.8 : 0);

    // 2.1 AI 资讯 / 工具推广体（短帖）：项目介绍套路多条同时出现
    const promoHits = L.promoClues.filter(function (re) { return re.test(text); }).length;
    if (len <= 600 && promoHits >= 4) {
      add('promoCopy', '工具推广 / 资讯体（"项目名叫…""作者…了""开源""GitHub："）', 2.8);
    } else if (len <= 600 && promoHits === 3) {
      add('promoCopy', '工具推广 / 资讯体', 1.6);
    } else if (len <= 600 && promoHits === 2) {
      add('promoCopy', '工具推介口吻', 0.6);
    }

    // 2.2 多项顿号并列 + "这些/都"收束（"像…、…、…，这些它都能…"）
    const enumHits = text.split(/[。！？!?\n]+/).filter(function (s) {
      return (s.match(/、/g) || []).length >= 3 && /(?:这些|以上|全都|都)/.test(s);
    }).length;
    if (len >= 150 && enumHits >= 1) add('enumSummary', '多项并列 + “这些/都”收束', 0.6);

    // 3. AI 腔连接词
    const connHits = countList(text, L.aiConnectors);
    const connDensity = len > 0 ? (connHits / len) * 100 : 0;
    let connDelta = 0;
    if (connHits >= 5 && connDensity >= 0.45) connDelta = 2.8;
    else if (connHits >= 3 && connDensity >= 0.4) connDelta = 2.0;
    // 短帖里两条 AI 腔连接词已经很密（2026-12-25 漏报 #6）
    else if (connHits >= 2 && connDensity >= 0.6) connDelta = 1.6;
    else if (connHits >= 2 && connDensity >= 0.35) connDelta = 1.2;
    else if (connDensity >= 0.7) connDelta = 1.0;
    add('connector', 'AI 腔连接词（首先/其次/值得注意/这意味着…）', connDelta);

    // 3.1 评价式判断框架（"最…的一点是 / 更…的是 / 真正的分水岭在于"）
    const evalHits = countList(text, L.evaluativeFrames);
    add(
      'evaluativeFrames',
      '评价式判断框架（"最…的一点是 / 更…的是"）',
      evalHits >= 3 ? 1.2 : evalHits === 2 ? 0.8 : evalHits === 1 ? 0.6 : 0
    );

    // 4. 残留 Markdown
    const md = countList(text, L.markdownPatterns);
    add('markdown', '残留 Markdown 标记（**加粗**、# 标题）', md >= 1 ? 2.2 : 0);

    // 5. 编号 / 小标题式分段
    const numbered = countList(text, L.boldHeadingPatterns);
    add('numbered', '编号 / 小标题式分段', numbered >= 3 ? 1.3 : numbered === 2 ? 0.7 : 0);

    // 5.05 标签式小标题（独占一行的"实践方法："等）、开头目录、箭头流程链
    // 排除对话引语（"他说："）和 "例如：" 这类正常行首。
    const labelHits = paragraphs.filter(function (p) {
      return (
        p.length >= 2 &&
        p.length <= 12 &&
        /[：:]$/.test(p) &&
        !/(?:说|问|答|道|喊|想|写|读|例如|比如|包括)[：:]$/.test(p)
      );
    }).length;
    if (len >= 300 && labelHits >= 3) add('labelHeadings', '标签式小标题（"实践方法："独占一行）', 1.4);
    else if (len >= 200 && labelHits >= 1) add('labelHeadings', '标签式小标题', 0.4);

    if (len >= 300 && /^\s*目\s*录\s*(?:\n|$)/.test(text)) {
      add('toc', '开头「目录」（疑似从 AI / Markdown 粘贴）', 0.8);
    }

    const arrows = (text.match(/→|➜|➡|->/g) || []).length;
    if (len >= 150 && arrows >= 4) add('arrowChain', '箭头流程链（A → B → C → D）', 1.2);
    else if (len >= 150 && arrows >= 2) add('arrowChain', '使用箭头流程', 0.5);

    // 5.1 总分式框架句
    const framingHits = countList(text, L.aiFraming);
    add('framing', '总分式框架句（"可以从以下几个方面入手"）', framingHits >= 2 ? 2.2 : framingHits === 1 ? 1.6 : 0);

    // 5.2 助手式补充信息请求 / 后续服务承诺。
    // 这类句子常见于直接复制的模型回答；单独一句可能只是礼貌表达。
    const assistantScaffoldHits = countList(text, L.assistantScaffolding);
    add(
      'assistantScaffolding',
      '助手式收尾（请求补充信息 / 承诺继续协助）',
      assistantScaffoldHits >= 2 ? 2.0 : assistantScaffoldHits === 1 ? 0.7 : 0
    );

    // 通用免责声明只有密集出现时才作为 AI 证据，避免误伤正常建议文。
    const caveatHits = countList(text, L.genericAdviceCaveats);
    if (len >= 200 && caveatHits >= 3) {
      add('genericCaveats', '通用免责声明 / 万能建议密集出现', 1.0);
    }

    // 5.2 小标题与正文交替：短行后面紧跟正文段，才算"小标题"
    const headingLike = paragraphs.filter(function (p, i) {
      const next = paragraphs[i + 1];
      return p.length <= 14 && !!next && next.length >= 16;
    }).length;
    if (paragraphs.length >= 5 && headingLike >= 2 && headingLike / paragraphs.length >= 0.2) {
      add('shortHeadings', '小标题与正文交替', 1.2);
    }

    // 6. 密集加粗（来自 DOM）
    const boldCount = d.boldCount || 0;
    if (boldCount >= 4 && paragraphs.length >= 3) add('bold', '密集加粗小标题', 1.4);
    else if (boldCount >= 2 && paragraphs.length >= 3) add('bold', '较多加粗', 0.6);

    // 7. 列表 / 标题化排版（来自 DOM）
    const listCount = d.listItemCount || 0;
    const headingCount = d.headingCount || 0;
    if (listCount >= 4 || headingCount >= 2) add('structure', '列表 / 标题化排版', 1.5);
    else if (listCount >= 2) add('structure', '带列表排版', 0.7);

    // 8. 句子长度过于均匀
    if (sentences.length >= 6) {
      if (sentenceCV < 0.3) add('uniformSentences', '句子长度过于均匀', 1.6);
      else if (sentenceCV < 0.42) add('uniformSentences', '句子长度较均匀', 0.8);
    }

    // 9. 段落长度过于均匀（排除短句排比 / 聊天式短段）
    if (paragraphs.length >= 4 && F.mean(paragraphs.map(function (p) { return p.length; })) >= 32) {
      if (paragraphCV < 0.38) add('uniformParagraphs', '段落长度过于均匀', 1.0);
      // 长文里大量一句一段、单段长度接近（观点随笔常见，2026-12-25 漏报 #8）
      else if (len >= 600 && paragraphs.length >= 10 && paragraphCV < 0.45) add('uniformParagraphs', '段落长度偏均匀', 0.6);
    }

    // 10. 排比 / 二元对立句式（"不是…而是…"是英文 not X, but Y 的硬翻）
    const parallel = countList(text, L.parallelismPatterns);
    add(
      'parallelism',
      '排比 / 二元对立句式（"不是…而是…"）',
      parallel >= 5
        ? 2.4
        : parallel === 4
          ? 2.0
          : parallel === 3
            ? 1.8
            : parallel === 2
              ? len <= 500
                ? 1.4
                : 1.0
              : parallel === 1
                ? 0.4
                : 0
    );

    // 10.0 泛化第二人称（"你去问任何一个…都会告诉你"）
    const genericYou = countList(text, L.genericYouPatterns);
    add('genericYou', '泛化第二人称（"你会发现 / 你去问任何一个…"）', genericYou >= 2 ? 0.8 : genericYou === 1 ? 0.4 : 0);

    // 10.1 断言式短段连排（"套利不是单点动作。它是一根链。"）
    const shortAssert = paragraphs.filter(function (p) {
      return p.length >= 6 && p.length <= 20 && /[。！？!?]$/.test(p);
    }).length;
    if (paragraphs.length >= 8 && shortAssert >= 4 && shortAssert / paragraphs.length >= 0.3) {
      add('staccato', '断言式短段连排', 0.8);
    }

    // 10.2 分点条目过于整齐（把每个点照顾得过于公平）
    const listParas = paragraphs.filter(function (p) {
      return p.length >= 12 && /^(?:首先|其次|再次|最后|第[一二三四五六七八九十]|其[一二三四五]|[一二三四五六七八九十][、.．]|\d+[.、．）)]|[（(]\d+[）)])/.test(p);
    });
    if (listParas.length >= 3 && F.cv(listParas.map(function (p) { return p.length; })) < 0.3) {
      add('balancedList', '分点条目长度过于整齐', 1.0);
    }

    // “精修经历体”：编号试错 + 重复操作 + 可量化结果 + 复盘转折同时出现，
    // 说明数字和第一人称很可能只是被补进 AI 生成的叙事中，不再当作强真人证据。
    const retrospectiveLabelHits = countList(text, L.retrospectiveLabels);
    const repeatedActionHits = countList(text, L.repeatedActionPatterns);
    const measuredOutcomeHits = countList(text, L.measuredOutcomePatterns);
    const reflectionHits = countList(text, L.retrospectiveReflectionPatterns);
    const polishedRetrospective =
      len >= 200 &&
      retrospectiveLabelHits >= 3 &&
      repeatedActionHits >= 3 &&
      measuredOutcomeHits >= 2 &&
      reflectionHits >= 2;
    if (polishedRetrospective) {
      add('iterativeNarrative', '连续复盘式叙事（编号试错、量化结果与复盘句同时出现）', 4.2);
    }

    // 10.3 超短段落成篇（一行一段 / 文案式排版）：爆款体、公众号体 AI 的典型版式
    const cleanParas = paragraphs.filter(function (p) {
      return !/^\*[ \t]+\*[ \t]+\*$/.test(p) && !/^[-—–]{3,}$/.test(p);
    });
    const microParas = cleanParas.filter(function (p) { return p.length <= 12; }).length;
    if (len >= 600 && cleanParas.length >= 20 && microParas >= 8) {
      const microRatio = microParas / cleanParas.length;
      if (microRatio >= 0.42) add('microParagraphs', '超短段落成篇（一行一段的文案式排版）', 1.4);
      else if (microRatio >= 0.32) add('microParagraphs', '短段落偏多（文案式排版）', 0.9);
    }

    // 10.3b 一句一段的短段随笔（段落数多、平均段长偏短、几乎每段只有一句）
    if (len >= 600 && cleanParas.length >= 12) {
      const meanPara = F.mean(cleanParas.map(function (p) { return p.length; }));
      if (meanPara >= 20 && meanPara <= 48) {
        const oneSentence = cleanParas.filter(function (p) {
          return (p.match(/[。！？!?]/g) || []).length <= 1;
        }).length;
        if (oneSentence / cleanParas.length >= 0.7) {
          add('shortParagraphEssay', '一句一段的短段随笔排版', 0.8);
        }
      }
    }

    // 10.4 排比式重复句首（"更早…更早…更早…" / "可能有…可能有…"）
    const startGroups = {};
    for (let i = 0; i < cleanParas.length; i++) {
      const p = cleanParas[i];
      if (p.length > 24) continue;
      const m = p.match(/^[\u4e00-\u9fa5]{2}/);
      if (!m) continue;
      startGroups[m[0]] = (startGroups[m[0]] || 0) + 1;
    }
    let anaphoraHits = 0;
    Object.keys(startGroups).forEach(function (k) {
      if (startGroups[k] >= 3) anaphoraHits += startGroups[k];
    });
    if (len >= 600 && anaphoraHits >= 6) add('anaphora', '排比式重复句首（"更早…更早…更早…"）', 1.2);
    else if (len >= 600 && anaphoraHits >= 4) add('anaphora', '部分重复句首排比', 0.6);

    // 10.5 密集比喻 / 明喻堆叠（"大脑就像…" "它更像一张…"）
    const simileCount = sentences.filter(function (s) {
      return (
        /(?:仿佛|宛如|如同|犹如|好似|活像|像)/.test(s) &&
        !/不像|好像|图像|影像|头像|画像|偶像|想象|想像|像素|肖像|雕像/.test(s)
      );
    }).length;
    const simileDensity = len > 0 ? simileCount / (len / 500) : 0;
    if (len >= 600 && simileCount >= 6 && simileDensity >= 1.2) {
      add('simile', '密集比喻 / 明喻堆叠（"就像…""更像…"）', 1.2);
    } else if (len >= 600 && simileCount >= 4 && simileDensity >= 1.0) {
      add('simile', '比喻偏多', 0.8);
    }

    // 10.5b 论证靠密集类比 / 俗喻（"就跟你…是一个道理""堪称…""就是个…"）
    const analogies = countList(text, L.analogyPatterns);
    if (len >= 500 && analogies >= 3) add('analogy', '密集类比 / 俗喻（"就跟你…是一个道理""堪称…"）', 1.2);
    else if (len >= 500 && analogies === 2) add('analogy', '较多类比 / 俗喻', 0.6);
    else if (len >= 500 && analogies === 1) add('analogy', '使用类比 / 俗喻', 0.3);

    // 10.6 高频第二人称"你"（对着读者讲道理，常见于观点输出型 AI 文）
    const youCount = F.countMatches(text, /你/);
    const youDensity = len > 0 ? youCount / (len / 500) : 0;
    if (len >= 600 && youCount >= 12 && youDensity >= 2.5) {
      add('youDensity', '高频第二人称"你"（对着读者讲道理）', 0.6);
    } else if (len >= 250 && len < 600 && youCount >= 5 && youDensity >= 1.8) {
      // 观点短文里 5 个以上"你"（2026-12-25 漏报 #6）
      add('youDensity', '高频第二人称"你"（对着读者讲道理）', 0.8);
    }

    // 10.7 分节线频繁
    const dividers = countList(text, L.sectionDividerPatterns);
    if (len >= 600 && dividers >= 4) add('dividers', '频繁使用分节线（* * * / ---）', 0.8);
    else if (len >= 600 && dividers >= 2) add('dividers', '使用分节线', 0.4);

    // 11. 破折号频繁（AI 拿它当英文 which is / 后补定语从句用）
    const emDash = F.countMatches(text, /——|--|—/);
    if (len > 180) {
      if (emDash >= 5) add('emDash', '破折号频繁（后补说明式）', 1.4);
      else if (emDash >= 3) add('emDash', '破折号偏多', 1.0);
      else if (emDash >= 2) add('emDash', '使用破折号', 0.5);
    }

    // 11.1 引号过多（拿引号给概念打光 / 制造"别有意味"）；中文弯引号与直引号都算，防漏（#5–#9）
    const quoteRe = /“[^”\n]{1,40}”|"[^"\n]{1,40}"|「[^」\n]{1,40}」/g;
    let quotePairs = 0;
    let qm;
    while ((qm = quoteRe.exec(text)) !== null) {
      if (/[\u4e00-\u9fa5]/.test(qm[0])) quotePairs++;
    }
    if (len >= 180 && quotePairs > 0) {
      const qDensity = quotePairs / (len / 500);
      if (quotePairs >= 6 && qDensity >= 1.2) add('quotes', '引号过多（强调 / 术语包装）', 1.2);
      else if (quotePairs >= 4 && qDensity >= 1.0) add('quotes', '引号偏多', 1.0);
      else if (quotePairs >= 6) add('quotes', '引号偏多', 0.6);
      else if (quotePairs >= 3 && qDensity >= 2.0) add('quotes', '引号偏密', 0.6);
    }

    // 11.2 刻意口语化：单独出现不算，正式框架里硬插"说白了 / 掰开揉碎"才算
    const perf = countList(text, L.performativeColloquial);
    if (len >= 200 && perf >= 2 && (connHits + framingHits >= 1 || parallel >= 2)) {
      add('performativeColloquial', '刻意口语化（正式论述里夹"说白了/掰开揉碎/翻译成人话"）', Math.min(1.4, 0.6 + perf * 0.3));
    } else if (len >= 200 && perf === 1 && connHits >= 3) {
      add('performativeColloquial', '刻意口语化（正式论述里夹口语）', 0.5);
    }

    // 11.3 公文 / 维基 / 教科书式固定搭配
    const formal = countList(text, L.formalCollocations);
    add('formalCollocation', '公文 / 维基 / 教科书式固定搭配', formal >= 3 ? 1.8 : formal === 2 ? 1.2 : formal === 1 ? 0.5 : 0);

    // 11.4 万能动词"进行 + 抽象名词"
    const uni = countList(text, L.universalVerbPatterns);
    add('universalVerb', '万能动词（"进行分析 / 进行优化"）', uni >= 2 ? 1.0 : uni === 1 ? 0.4 : 0);

    // 11.5 知识点 / 术语堆积（经济学、心理学、管理学重灾区）
    const jargonSet = new Set();
    distinctTerms(text, L.aiJargon, jargonSet);
    for (let i = 0; i < L.jargonSuffixPatterns.length; i++) {
      const r = new RegExp(L.jargonSuffixPatterns[i].source, 'g');
      let m;
      while ((m = r.exec(text)) !== null) {
        jargonSet.add(m[0]);
        if (m[0].length === 0) r.lastIndex++;
      }
    }
    const jn = jargonSet.size;
    add('jargon', '知识点 / 术语堆积（效应、偏差、理论…）', jn >= 5 ? 2.0 : jn === 4 ? 1.6 : jn === 3 ? 1.1 : jn === 2 ? 0.5 : 0);

    // 11.6 AI 腔比喻 / 商业黑话 / 宏大意象
    const metaSet = distinctTerms(text, L.aiMetaphors, new Set());
    const mn = metaSet.size;
    add('metaphor', 'AI 腔比喻 / 商业黑话（飞轮、护城河、闭环…）', mn >= 3 ? 1.4 : mn === 2 ? 0.9 : mn === 1 ? 0.3 : 0);

    // 12. emoji 偏多
    const emoji = (text.match(/\p{Extended_Pictographic}/gu) || []).length;
    if (emoji >= 4) add('emoji', 'emoji 偏多', 1.2);
    else if (emoji >= 2) add('emoji', '使用 emoji', 0.8);

    // 13. 泛化的"我们"；通篇没有第一人称"我"（不代表具体写作者，AI 泛论常见）
    // 引号里引用别人的"我"（"这个我能问 ChatGPT 吗"）不算作者本人。
    const woTotal = F.countMatches(
      text.replace(/“[^”\n]{1,40}”|"[^"\n]{1,40}"|「[^」\n]{1,40}」/g, ''),
      /我/
    );
    if (len >= 180 && woTotal === 0) add('noFirstPerson', '通篇没有第一人称“我”', 0.6);
    const women = F.countMatches(text, /我们/);
    if (women >= 4 && women / Math.max(1, woTotal) >= 0.5) {
      add('weDensity', '"我们"式泛化表达偏多', 0.6);
    }

    // 14. 通篇没有具体数字 / 细节
    const digits = (text.match(/\d/g) || []).length;
    if (digits === 0 && len >= 300) add('noSpecifics', '通篇没有具体数字或细节', 0.8);

    // 15. 套话 / 升华句
    const cliche = countList(text, L.clichePatterns);
    add('cliche', '套话 / 升华句', cliche >= 2 ? 2.0 : cliche === 1 ? 1.0 : 0);

    // 15.1 结尾强行升华 / 拔高（只看文末 200 字）
    const tailElev = text.slice(Math.max(0, len - 200));
    const elev = countList(tailElev, L.elevationPatterns);
    add('elevation', '结尾强行升华 / 拔高（"说到底""共勉""未来可期"）', elev >= 2 ? 2.0 : elev === 1 ? 1.4 : 0);

    // 15.2 设问式推进（"为什么…？为什么…？"）
    const qMarks = (text.match(/[？?]/g) || []).length;
    const whyQ = countList(text, L.rhetoricalQuestions);
    if (len >= 200 && qMarks >= 3 && whyQ >= 2) add('rhetorical', '设问式推进（"为什么…？为什么…？"）', 0.8);

    // ==================== 真人侧证据（负分） ====================

    // 16. 口语 / 网络用语
    // 注意：AI 也会刻意插口语（见 performativeColloquial），所以这里的减分不宜过重。
    const slang = countList(text, L.slang);
    add('slang', '口语 / 网络用语', slang >= 2 ? -1.2 : slang === 1 ? -0.6 : 0);

    // 17. 第一人称亲历叙事
    const personal = countList(text, L.personalExperience);
    let personalDelta = personal >= 2 ? -2.0 : personal === 1 ? -1.4 : 0;

    // 17.1 模板化第一人称（"我有个朋友 / 我曾经"）：既是 AI 证据，也抵消亲历减分
    const fake = countList(text, L.falsePersonalPatterns);
    if (fake > 0) {
      personalDelta = personalDelta * 0.5;
      add('falsePersonal', '模板化第一人称（"我有个朋友 / 我曾经"）', fake >= 2 ? 1.8 : 1.2);
    }
    add('personal', '第一人称亲历叙事', personalDelta);

    // 18. 知乎真人写作习惯
    const zhihu = countList(text, L.zhihuMarkers);
    add('zhihuMarkers', '知乎真人习惯（谢邀 / 利益相关 / 以上…）', zhihu >= 2 ? -2.2 : zhihu === 1 ? -1.2 : 0);

    // 19. 句长起伏大（AI 也会写短句制造节奏，所以这里减分要克制）
    if (sentences.length >= 5) {
      if (sentenceCV >= 0.85) add('sentenceVariety', '句长起伏大', -0.8);
      else if (sentenceCV >= 0.65) add('sentenceVariety', '句长起伏较大', -0.5);
    }

    // 20. 标点随意（段落常不带句末标点 / 重复标点）
    // 只看"正文段"：排除短行、列表项、编号小标题、加粗小标题等本来就常不带标点的行。
    const proseParas = paragraphs.filter(function (p) {
      if (p.length < 24) return false;
      if (/^(?:[-*•#>]|\d+[.、．]|[一二三四五六七八九十]+[、.．]|[（(][一二三四五六七八九十\d]+[）)])/.test(p)) return false;
      if (/\*\*$/.test(p)) return false;
      return true;
    });
    if (proseParas.length >= 2) {
      const noEnd = proseParas.filter(function (p) {
        return !/[。！？!?…）)】》」』.~～]$/.test(p);
      }).length / proseParas.length;
      if (noEnd >= 0.5) add('casualPunct', '段落常不带句末标点', -0.9);
      else if (noEnd >= 0.34) add('casualPunct', '标点较随意', -0.5);
    }
    if (/[，,]{2,}|。{2,}|！{2,}|？{2,}/.test(text)) add('repeatPunct', '重复标点', -0.6);

    // 21. 语气词
    const particles = F.countMatches(text, /[吧啊呢嘛呀哦呗咯](?=[。！？!?，,、…\s]|$)/);
    add('particles', '语气词', particles >= 2 ? -1.0 : particles === 1 ? -0.4 : 0);

    // 22. 具体年份 / 金额 / 比例
    // AI 也会编造精确数字和年份；当文章同时有 AI 式结构（标题 / 列表 / 加粗 / 小标题 / 箭头 / 多次对举）时，
    // 数字不再当作强真人证据，只做很小的抵消。
    const nums = countList(text, L.specificNumberPatterns);
    const aiStructured =
      polishedRetrospective ||
      boldCount >= 2 ||
      listCount >= 2 ||
      headingCount >= 1 ||
      labelHits >= 1 ||
      arrows >= 2 ||
      numbered >= 2 ||
      parallel >= 2;
    if (nums >= 3) {
      add('specificNumbers', '具体年份 / 金额 / 比例较多', aiStructured ? -0.25 : -0.6);
    } else if (nums >= 2) {
      add('specificNumbers', '有具体年份 / 金额 / 比例', aiStructured ? -0.15 : -0.3);
    }

    // 23. 篇幅过短，证据不足
    if (len < 220) add('short', '篇幅较短，证据不足', -0.8);

    // ==================== 汇总 ====================
    let raw = 0;
    for (let i = 0; i < signals.length; i++) raw += signals[i].delta;

    signals.sort(function (a, b) {
      const diff = Math.abs(b.delta) - Math.abs(a.delta);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    const prob = sigmoid((raw - CENTER) / SCALE);

    return {
      score: round(prob, 3),
      raw: round(raw, 2),
      signals: signals,
      meta: meta
    };
  }

  ZAB.scorer = {
    DEFAULT_THRESHOLD: DEFAULT_THRESHOLD,
    CENTER: CENTER,
    SCALE: SCALE,
    score: score
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
