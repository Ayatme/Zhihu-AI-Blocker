<p align="center">
  <img src="assets/icon128.png" width="96" height="96" alt="知乎 AI 回答屏蔽图标：蓝色回答气泡里的 AI 被珊瑚红斜杠划掉">
</p>

# 知乎 AI 回答屏蔽（Zhihu AI Blocker）

[![CI](https://github.com/Ayatme/Zhihu-AI-Blocker/actions/workflows/ci.yml/badge.svg)](https://github.com/Ayatme/Zhihu-AI-Blocker/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/Ayatme/Zhihu-AI-Blocker)](https://github.com/Ayatme/Zhihu-AI-Blocker/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

浏览知乎时，在本地判断回答 / 想法 / 文章是否疑似 AI 生成；对平台已标注“包含 AI 辅助创作”的内容直接屏蔽，对其余内容按规则打分，命中后把整张卡片**彻底从页面中隐藏**（不留占位条）。误判可一键恢复，漏报可一键把回答链接提交到本仓库 Issue，也能把脱敏反馈导出，用于改进规则与模型。支持 **Chrome 121+** 与 **Firefox 桌面版 140+**。

> 当前版本 v0.2.4：同一份代码与压缩包新增 **Firefox 140+ 桌面版兼容**（Firefox 用 `background.scripts` 事件页；`gecko.id` 支撑 `storage.sync`；权限仍只有 `storage`）。同时按 2026-12-25 的 6 条真实漏报（#4–#9）校准规则：扩充“不是…而是 / 不在于…在于 / 前者…后者”等对举句式，新增评价式判断框架、标签式小标题 / 开头目录 / 箭头链、工具推广体、密集类比、一句一段随笔、无第一人称等信号，并下调“具体数字”对 AI 文的抵消；阈值仍为 78%，弹窗 **「提交漏报」** 不变。权重仍为手工先验，准确率以标注集为准。
>
> Firefox 安装、`about:debugging` 验证清单与 AMO 上架步骤见 [docs/FIREFOX.md](docs/FIREFOX.md)；仓库侧配套（不改变扩展行为）：Issue 自动分诊工作流、维护者分诊脚本 `scripts/triage.js` 与 [Issue 处理手册](docs/ISSUE_TRIAGE.md)。

## 效果演示

下图来自 `demo/mock-zhihu.html` 的模拟信息流（8 张卡片：4 条 AI、3 条真人、1 条带平台标注的短回答）：

![屏蔽前：8 张卡片全部显示](docs/screenshots/demo-before.png)

*屏蔽前：8 张卡片全部显示。*

![屏蔽后：5 张被隐藏，仅剩 3 条真人回答](docs/screenshots/demo-after.png)

*屏蔽后：AI 与平台标注卡片整卡消失，页面不留占位条，仅剩 3 条真人回答；实际安装后隐藏数量会显示在扩展图标角标上。*

## 特性

- **平台标注直屏蔽**：卡片带“包含 AI 辅助创作 / 由 AI 生成”等平台标注时直接隐藏，不受阈值和最小正文长度限制
- **彻底隐藏**：命中的卡片整张 `display: none`，页面无占位条、无闪烁提示
- **三类内容**：回答（问题页 / 首页 / 搜索 / 个人主页）、想法、专栏文章
- **本地运行**：零网络请求，不向任何服务器发送内容
- **双浏览器**：Chrome 121+ 与 Firefox 桌面版 140+ 共用同一份代码和压缩包（Chrome 走 Service Worker，Firefox 走事件页）
- **可解释**：每条判定给出命中的信号与权重，弹窗内可见
- **误判兜底**：图标角标显示本页隐藏数量，点开即可“恢复显示 / 确认是 AI”；平台标注的条目单独标识，可“仍要显示”
- **漏报入口**：弹窗底部「提交漏报」把当前回答的链接、页面类型、版本信息，以及（能定位到该回答时的）本地得分和正文片段 ≤300 字预填进 GitHub Issue 表单，由你确认后提交
- **可调参**：启用开关、平台标注开关、判定阈值、最小正文长度
- **数据飞轮**：本地记录反馈，导出 JSONL 提交 GitHub，用于校准规则与训练后续模型
- **动态页面适配**：`MutationObserver` 处理无限滚动、SPA 切页、懒加载骨架；平台后来补上的标注会把原本放行的卡片升级为屏蔽

## 标志

![标志设计说明：封答](docs/logo-preview.png)

标志把三件事收进一个 48×48 也读得清的图形里：

- **白色对话气泡**：取自知乎 App 图标的「口」形气泡，代表知乎回答
- **蓝色「AI」**：从气泡里镂空出来，代表 AI 生成内容
- **珊瑚红斜杠**：从右上贯穿到左下，像一张封条盖住整个图标，代表屏蔽；白色描边让斜杠经过蓝色底和「AI」时仍然清晰

配色：知乎蓝 `#0B7CFF`、纯白 `#FFFFFF`、屏蔽红 `#FF4B3E`。矢量主文件为 `assets/logo.svg`，16px 小尺寸切版为 `assets/logo-small.svg`；`assets/icon16.png`、`icon48.png`、`icon128.png` 由 `node scripts/make-icons.js` 生成（16px 使用单独加粗的切版）。

## 安装

浏览器要求：**Chrome 121+** 或 **Firefox 桌面版 140+**，同一份 `dist/zhihu-ai-blocker-v<version>.zip` 两边通用。

**Chrome：下载 Release 压缩包（推荐）**

1. 到 [Releases](https://github.com/Ayatme/Zhihu-AI-Blocker/releases) 下载最新的 `zhihu-ai-blocker-vX.Y.Z.zip`，解压到任意文件夹
2. Chrome 打开 `chrome://extensions`，打开右上角“开发者模式”
3. 点“加载已解压的扩展程序”，选择解压后的文件夹（含 `manifest.json` 的那一层）
4. 打开知乎，扩展图标出现红色数字即表示本页隐藏了 N 条

**Chrome：克隆仓库加载**

1. `git clone https://github.com/Ayatme/Zhihu-AI-Blocker.git`
2. Chrome 打开 `chrome://extensions`，打开右上角“开发者模式”
3. 点“加载已解压的扩展程序”，选择仓库根目录（含 `manifest.json` 的那一层）
4. 打开知乎，扩展图标出现红色数字即表示本页隐藏了 N 条

**Firefox（140+ 桌面版）**

1. 地址栏打开 `about:debugging#/runtime/this-firefox`
2. 点 **「临时载入附加组件…」**，选择解压后文件夹或仓库根目录里的 `manifest.json`
3. 工具栏出现扩展图标后打开知乎，图标出现红色数字即表示本页隐藏了 N 条
4. 临时载入的扩展在 Firefox 重启后会消失，需要重新载入；长期使用需经 Mozilla 签名（AMO 上架或 unlisted 自签名）

完整安装方式、`about:debugging` 逐步验证清单与 AMO 上架说明见 **[docs/FIREFOX.md](docs/FIREFOX.md)**。

不想装扩展也可以先看 `demo/mock-zhihu.html` 的效果。不需要构建步骤，没有 npm 依赖。

## 使用

- **图标角标**：当前标签页被隐藏的条数
- **点击图标**：查看本页隐藏列表；规则命中的条目可“恢复显示”（记为误判样本）或“确认是 AI”；平台标注的条目显示“平台标注”并只提供“仍要显示”
- **提交漏报**：遇到明显的 AI 回答没被隐藏，点弹窗底部“提交漏报”，确认自动填入的回答链接（可改成某条回答的分享链接），可补充一句理由，然后“打开 GitHub 提交”。会在新标签页打开本仓库的 Issue 表单并预填；需登录 GitHub、勾选隐私确认后手动提交
- **设置**：启用开关、直接屏蔽平台标注的内容、判定阈值（默认 78%）、最小正文长度（默认 100 字）
- 恢复是会话级的：刷新页面后会按当前设置重新判定

## 工作原理

流程：监听 DOM → 抽取卡片正文 → 先查平台标注（命中即整卡隐藏）→ 否则规则打分 → 阈值决策 → 整卡隐藏 / 角标计数。

### 平台标注识别

知乎会在部分内容的状态栏标注“包含 AI 辅助创作”。内容脚本在卡片的**元信息区域**（正文、标题、作者、评论区之外）查找短文本节点（≤80 字符）以及 `title` / `aria-label` / `data-tooltip` 属性，命中以下任一模式即 `score = 1` 并强制隐藏：

`包含 AI 辅助创作`、`AI 辅助创作`、`内容由 AI 生成`、`由 AI 生成`、`AI 生成内容`、`AI 创作声明`、`含有 AI 生成`

正文里的句子（如“这篇文章在讨论平台为什么要加包含 AI 辅助创作的标注……”）不会被当成标注：正文节点被排除，且文本节点默认要求短于 30 字符（`features.matchDisclosure` 可传长度上限）。

### 规则信号（v0.2.4）

AI 侧证据（正分）：

| 类别 | 信号 | 说明 |
| --- | --- | --- |
| 结构 | 模板化开头 / 结尾 | 在当今… / 随着…的发展 / 作为一名… / 希望对你有所帮助 / 建议收进收藏夹 / 建议先收藏 |
| 结构 | AI 腔连接词 | 首先 / 其次 / 再者 / 最后 / 值得注意的是 / 这意味着 / 这也是为什么 / 对于…而言 / 当…时， / 本质是… / 真正…的，不是… / 这才是我担心的：；短帖里 2 条即按密度加分 |
| 结构 | 总分式框架句 | 可以从以下几个方面入手 / 下面我展开讲 / 扒一扒 / 分三个维度 |
| 结构 | 助手式补充请求 | “如果你愿意补充信息，我可以继续分析”；单句轻计分，多条同时出现才明显加分 |
| 结构 | 编号 / 小标题 | 一、二、三、 / 1. 2. 3. / 弯路1： / 误区一 / 第一个优势，是… |
| 结构 | 标签式小标题 / 开头目录 / 箭头链 | 独占一行的“实践方法：”等标签 ≥3 个；开头“目录”；“A → B → C → D”流程箭头 |
| 结构 | 多项并列收束 | 同一句 ≥3 个顿号并列，并以“这些 / 都”收束（“像…、…、…，这些它都能…”） |
| 结构 | 人工化复盘的复合特征 | 连续编号、反复尝试、量化结果和复盘转折同时出现；数字本身不再被视为强真人证据 |
| 结构 | 小标题与正文交替、分点条目过于整齐 | 短行独立成段后接正文；分点条目长度几乎一致 |
| 结构 | 残留 Markdown、列表 / 加粗 / 标题密度 | `**加粗**`、`# 标题`、`- 列表`，DOM 中 `li`/`strong`/`h1-h4`（`* * *` 分节线不计入列表） |
| 版式 | 超短段落成篇 | 长文里大量 ≤12 字短段、一行一段的文案 / 公众号式排版 |
| 版式 | 一句一段的短段随笔 | 长文 ≥12 段、平均段长 20–48 字，且 ≥70% 的段落只有一句（软性观点随笔） |
| 版式 | 重复句首排比 | “更早…更早…更早…”“可能有…可能有…” |
| 版式 | 分节线频繁 | `* * *` / `---` 反复分节 |
| 节奏 | 句长 / 段长过于均匀、断言式短段连排 | 变异系数过小；长文段落 CV < 0.45 也会轻计；或大量 ≤20 字且带句号的短段 |
| 句式 | 二元对立 / 排比 | 不是…而是… / 不是…，是… / 并非…而是 / 不在于…在于 / 不再只是…而是 / 前者…后者 / 越…越… / 对 A 是…，对 B 是… / 与其说…不如说；短文里 2 条即加重 |
| 句式 | 评价式判断框架 | “最贴心的一点是 / 最狠的地方在于 / 更危险的是 / 最吸引人的地方，恰恰是” |
| 句式 | 泛化第二人称、设问式推进 | 你去问任何一个…都会告诉你 / 为什么…？…吗？ |
| 用词 | 刻意口语化 | 正式框架里硬插“说白了 / 掰开揉碎 / 说人话 / 翻译成人话 / 翻译一下 / 咱就是说”（RLHF 式反差） |
| 用词 | 公文 / 维基固定搭配 | 深入探讨 / 发挥着重要作用 / 提供了宝贵 / 具有重要意义 / 赋能 / 助力 / 高质量发展 |
| 用词 | 万能动词“进行 + 名词” | 进行分析 / 进行优化 / 进行全面梳理（perform / conduct 的直译） |
| 用词 | 知识点堆积 | 信号理论、柠檬市场、损失厌恶、沉没成本、习得性无助、锚定效应…以及“XX 效应 / 偏差 / 悖论 / 定律” |
| 用词 | AI 腔比喻 / 商业黑话 | 护城河、飞轮、闭环、底层逻辑、棱镜、里程碑、新篇章、深水区… |
| 修辞 | 模板化第一人称 | “我有个朋友 / 我曾经遇到 / 我认识一个… / 有个朋友让我帮他…”（倒装也算） |
| 修辞 | 密集明喻 / 类比俗喻 | 大量“像…/更像…”比喻堆叠；以及“跟…是一个道理 / 堪称… / 就是个…”式论证 |
| 人称 | 高频第二人称“你” | 对着读者讲道理（“你让一个…”“你本来…”）；250–600 字的观点短文里 ≥5 个“你”即计分 |
| 人称 | 通篇没有第一人称“我” | 引号里引用别人的“我”不计；AI 泛论 / 资讯推广常见 |
| 推广 | 工具推广 / 资讯体 | ≤600 字的短帖里同时出现“项目名叫… / 作者开发了… / 开源 Skill / GitHub：”≥3 条，配合收藏引导与并列收束 |
| 符号 | 破折号、引号、emoji | 破折号当英文 which is 用；中文弯引号与直引号都计入引号密度；emoji 偏多 |
| 收尾 | 套话 / 强行升华 | 愿你… / 说到底 / 共勉 / 未来可期 / 这才是…的意义 / 值得我们深思 |

真人侧证据（负分）：

口语与网络用语（可爱但 AI 也会模仿，减分已调轻；裸“踩坑”不再算口语，需要“踩了不少坑”一类）、第一人称亲历叙事（会被“模板化第一人称”抵消）、知乎习惯（谢邀 / 利益相关 / 以上 / 更新：…）、句长起伏大（权重调轻）、段落不带句末标点、语气词、重复标点、具体年份 / 金额 / 比例（带标题 / 列表 / 加粗 / 小标题 / 箭头 / ≥2 处对举时减分从 −1.0 收窄到 −0.25，避免 AI 编造数据反获真人分）、篇幅很短。

打分：`raw = Σ delta`，`置信度 = sigmoid((raw − 4.6) / 1.5)`，默认阈值 `0.78`（约 `raw ≥ 6.5`）。完整权重见 `src/detector/scorer.js`，词库见 `src/detector/lexicon.js`。

### 基准样例

- 普通样例 25 条（AI 16 条、真人 9 条）全部判对：AI 最低分 0.813，真人最高分 0.256
- 难例 1 条（`ai_polished_story`：带具体数字、口语和“弯路 1/2/3”结构的精修经历体）已被 v0.2.1 的连续复盘复合信号覆盖：score 0.924（`hard` 标记保留，漏判 0 条）
- 真实反馈样例（知乎回答，2026-12-25 第一波）：旧规则 0.769（若页面把分节线渲染成 `<hr>`，文本里没有 `* * *` 时仅 0.43），未过 0.78 阈值；v0.2.2 新增版式 / 排比 / 明喻信号后为 0.97–0.98。该回答原文不入库，仅以合成样例 `ai_staccato_essay` 作回归（0.989）
- 真实反馈样例（2026-12-25 第二波，Issue #4–#9，共 6 条：想法 1 条、回答 5 条）：旧规则 0.057–0.566，均未过 0.78；按公开全文复算，v0.2.4 为 **0.813–0.987**（#4 0.813、#5 0.987、#6 0.858、#7 0.951、#8 0.943、#9 0.832；#8 按页面实际 2 处加粗计）。原文不入库，以合成样例 `ai_tool_promo_pin`、`ai_howto_labeled`、`ai_aphorism_essay`、`ai_expert_persona`、`ai_soft_reflection`、`ai_data_essay` 作回归（0.813–0.999），并新增反向样例 `human_tool_recommend`（真人工具推荐，0.256）
- 演示页 8 张卡片：检出 8、隐藏 5（4 条规则命中 + 1 条平台标注直屏蔽，后者正文仅 89 字、低于最小长度仍被屏蔽）

### 为什么“彻底隐藏”还要有入口

页面上不留占位条，但误判必然存在。隐藏数量同步到扩展图标角标，点开弹窗即可恢复；规则命中的恢复时自动记为误判样本，平台标注的不计入误判。

## 项目结构

```
manifest.json
src/
  background.js         后台：Chrome Service Worker / Firefox 事件页（图标角标）
  shared/defaults.js    默认设置
  shared/report.js      漏报提交：定位链接里的内容 id、归类页面类型、组装预填 GitHub Issue 的链接（纯函数）
  detector/lexicon.js   词库与模式表（社区贡献主入口）
  detector/features.js  文本切分、统计、哈希、标注匹配
  detector/scorer.js    加权打分 → 0~1 置信度
  content/content.js    扫描、标注直屏蔽、隐藏、恢复、反馈、消息通道
  popup/                弹窗：隐藏列表 / 恢复 / 导出 / 提交漏报
  options/              设置页
tests/                  node tests/run.js（规则样例与弹窗链接断言）、node tests/triage.js（分诊逻辑）
demo/mock-zhihu.html    模拟知乎页面（无扩展也可看效果）
data/                   标注数据与反馈格式说明；data/issues/ 由导出工作流生成
docs/FIREFOX.md         Firefox 安装、about:debugging 验证清单与 AMO 上架说明
docs/ISSUE_TRIAGE.md    Issue 处理流程（维护者手册：标签、复现、发版、回复模板）
docs/screenshots/       README 演示截图
docs/logo-preview.png   标志设计说明图
assets/                 扩展图标（icon16/48/128.png）与标志源文件（logo.svg / logo-small.svg）
.github/                Issue 模板、PR 模板、Issue 自动分诊、CI 与 Release 工作流
scripts/make-icons.js   生成图标（标准版 48/128 + 16px 小尺寸切版）
scripts/pack.js         零依赖打包 Release 压缩包（输出到 dist/）
scripts/triage.js       维护者分诊脚本：读取 Issue / 本地表单正文，复现得分并生成回归样例骨架
scripts/export-issue.js 把样本 Issue 导出为 data/issues/issue-<编号>.json（隐私拦截 + 基线得分）
scripts/issue-triage-core.js  Issue 表单解析、标签计划、固定回复（工作流与脚本共用）
CONTRIBUTING.md         贡献指南
```

## 本地开发

- 测试：`node tests/run.js && node tests/triage.js`（Node 18+，无需安装依赖；规则样例、漏报链接生成、跨浏览器 manifest、后台角标兼容、分诊与导出逻辑、工作流模拟与模板同步）
- 分诊一条反馈：`node scripts/triage.js <Issue 编号或链接>`，或 `node scripts/triage.js --body 表单正文.md` 离线复现；用法与后续步骤见 [docs/ISSUE_TRIAGE.md](docs/ISSUE_TRIAGE.md)
- 导出一条反馈：`node scripts/export-issue.js <Issue 编号或链接>`（写入 `data/issues/issue-<编号>.json`），或 `node scripts/export-issue.js --body 表单正文.md --out data/issues/issue-local.json`
- 打包：`node scripts/pack.js`，自动读取 `manifest.json` 的版本号并校验 Chrome / Firefox 双端 manifest 字段，生成 `dist/zhihu-ai-blocker-v<version>.zip`（Chrome 与 Firefox 通用）
- Firefox 校验：解压 zip 到临时目录后 `npx --yes web-ext lint --source-dir <解压目录>`，再按 [docs/FIREFOX.md](docs/FIREFOX.md) 的 `about:debugging` 清单验证
- 演示：浏览器直接打开 `demo/mock-zhihu.html`（8 张卡片：4 条 AI 样例 + 3 条真人样例 + 1 条带“包含 AI 辅助创作”标注的短回答）
- 改词库 / 权重后先跑测试，再看演示页
- 调整页面选择器：`src/content/content.js` 顶部的 `ITEM_SELECTOR`、`CONTENT_SELECTOR`、`EXCLUDE_ANCESTOR`；调整标注识别范围：`LABEL_EXCLUDE`、`LABEL_ATTRS`
- 改标志：`assets/logo.svg` 是标准版矢量稿，`assets/logo-small.svg` 是 16px 切版；改完同步 `scripts/make-icons.js` 里的几何坐标，再运行 `node scripts/make-icons.js`

## 自动化与发布

- **CI**（`.github/workflows/ci.yml`）：push 到 `main`、所有 PR，以及手动派发（`workflow_dispatch`，供导出工作流给机器人 PR 补跑检查）会跑 JS 语法检查、JSON 校验、`node tests/run.js`、`node tests/triage.js` 和 `node scripts/pack.js`，并上传压缩包构建产物
- **Release**（`.github/workflows/release.yml`）：推送 `v*` 标签后自动跑测试、构建 `zhihu-ai-blocker-v<version>.zip`（同一份 zip 可用于 Chrome 121+ 与 Firefox 140+）并创建或更新对应 GitHub Release
- **Firefox 分发**：`docs/FIREFOX.md` 含 `about:debugging` 临时载入步骤、验证清单与 AMO 上架流程；上架后将 AMO 安装链接补充到 README「安装」
- **Issue Triage**（`.github/workflows/issue-triage.yml`）：反馈新建 / 编辑 / 重开时自动解析模板，同步「样本 / 漏报 / 误判 / 平台标注 / 页面结构 / 功能建议」与「待处理 / 待补充」标签，并发布固定回复；不回显 Issue 原文、不执行其中内容、不自动关闭。维护流程见 [docs/ISSUE_TRIAGE.md](docs/ISSUE_TRIAGE.md)
- **Export Issue to data**（`.github/workflows/issue-export.yml`，手动触发）：在 Actions 里填 Issue 编号或链接，把一条「误判 / 漏判反馈」导出为 `data/issues/issue-<编号>.json` 并开 PR；默认拦截隐私确认未勾选 / 超 300 字，含手机号或邮箱始终拒绝。机器人 PR 触发的 CI 会停在待批准状态，工作流会自动批准该次 CI 运行（失败时回退为 `workflow_dispatch` 派发）。格式见 [data/README.md](data/README.md)
- 分支保护：`main` 要求通过 PR 合并、必需检查「测试与打包」通过，禁止 force push 与删除分支（管理员可应急绕过；服务器端仍建议先跑 `node tests/run.js && node tests/triage.js`）
- 发版步骤：同步提升 `manifest.json` 与 `package.json` 的 `version` → 提交 → `git tag -a vX.Y.Z -m "vX.Y.Z"` → `git push origin vX.Y.Z`
- 用户应下载 Release 里的 zip，不要直接下载 `main` 分支源码

## 反馈数据

**提交漏报**：点弹窗底部「提交漏报」，扩展会拼好本仓库 `sample_report.yml` 的新建 Issue 链接并在新标签页打开。面板会默认带入当前页面链接；当能定位到本页那条未隐藏的回答时，还会显示当前得分与将附带的正文片段：

![提交漏报面板：回答链接、已定位条目的得分、补充说明与正文片段预览](docs/screenshots/missed-report.png)

*提交漏报面板：自动填入回答链接并显示本地得分（截图为模拟数据）。*

表单会预填：

- 类型：`漏判：AI 内容没有被隐藏`、页面类型（回答详情页 / 问题页回答列表 / 专栏文章 / 想法 / 搜索页 / 个人主页 / 首页 / 其他）
- 回答链接（默认当前页面地址，可改成某条回答的分享链接；自动去掉 `#hash`）
- 标题 `[漏报] …`、环境（扩展版本 / 浏览器 / 系统）、你的补充说明
- 本地检测信息：当前得分与阈值；链接能定位到本页那条回答时，附带它的正文片段（≤300 字，取自扩展本地读取的正文）

提交前在 GitHub 表单里核对并勾选隐私确认（复选框不会预填）。扩展自身不发起网络请求，也不会上传内容；真正提交发生在 GitHub 页面。

**提交之后**：新反馈会触发 Issue Triage 工作流，自动归类并回复处理流程；缺正文片段或判定理由会标「待补充」。维护者用 `node scripts/triage.js <编号>` 在本地复现、补回归样例并随新版本发布；也可以在 Actions 手动运行 **Export Issue to data**，把该 Issue 脱敏导出为 `data/issues/issue-<编号>.json`（生成 PR，合并后入库，供后续分析与模型训练）。完整标签说明、状态流转、修复步骤与回复模板见 [docs/ISSUE_TRIAGE.md](docs/ISSUE_TRIAGE.md)。

**导出反馈数据**：弹窗“导出反馈数据”会生成 `zab-feedback-YYYYMMDD.jsonl`，字段见 `data/README.md`：`kind`（`false_positive` | `confirmed`）、`source`（`rule` | `label`）、`url`、`title`、`author`、`score`、`snippet`（≤300 字）、`reasons`。数据仅保存在本地 `chrome.storage.local`（上限 2000 条），只有你主动提交才会公开。提交前请删掉片段中可能出现的手机号、真实姓名等个人信息。

## 已知局限（v0.2.4）

- **精修经历体仍有边界漏判**：规则现要求连续编号、反复操作、量化结果和复盘转折同时出现，才会削弱数字带来的真人倾向并加分；缺少其中几项的 AI 改写仍可能漏判，需要更多标注样本持续校准
- **一行一段的短句爆款体**已能识别（超短段落 / 重复句首 / 密集明喻 / 第 N 个优势式分节），但若同时具备大量具体数字和亲历细节，仍可能被真人侧负分拉回阈值以下
- 平台标注识别基于“元信息区短文本 + 属性”的启发式；若知乎把标注改成图片 / 纯图标 / 塞进正文节点，会退回规则打分。真实知乎 DOM 的标注位置尚未实测（抓取被反爬拦截），欢迎按页面截图反馈
- 规则基线对“没有明显模板痕迹”的流畅散文召回有限
- **新补的漏报信号边界还窄**：2026-12-25 的 6 条漏报（工具推广短帖、标签式方法文、金句随笔、专家人设长文、软性随笔、数据科普）刚过阈值，分数为 0.813–0.987，其中短帖（<600 字）证据少、离 0.78 较近；若抓取文本与真实页面差一句，排名靠后的几项可能回落
- **可能误伤真人同款写法**：工具推荐 / 开源项目介绍、用“最…的是”和“不是…而是”写观点的随笔，若同时缺少第一人称和具体使用细节，可能被新信号推高；已加入 `human_tool_recommend`（0.256）作反向样例，但样本仍少，误判请点“恢复显示”并反馈
- 信息流中被截断的摘要（“阅读全文”之前，约前 1200 字）在新样例上约 0.66，可能漏判；点进回答详情页拿到全文后会隐藏
- 短回答（短于最小正文长度且无平台标注）不参与判定
- **Firefox 仅桌面版 140+**：临时载入在重启后失效；已在 Firefox 162（Windows，无头）用模拟页面实测安装、屏蔽（8 张隐藏 5 张）、设置同步与弹窗渲染，真实知乎页面尚未在 Firefox 上逐页核对（与 Chrome 共用内容脚本）。详见 [docs/FIREFOX.md](docs/FIREFOX.md)
- 权重仍是手工先验，需要真实标注集持续校准

## 路线图

- ~~v0.2：平台标注直屏蔽 + 按首批案例校准词库与权重~~（已完成）
- ~~v0.2.3：弹窗「提交漏报」入口，预填 GitHub Issue~~（已完成）
- ~~仓库侧 Issue 处理流程：自动分诊标签 / 回复、`scripts/triage.js`、`docs/ISSUE_TRIAGE.md`~~（已完成）
- ~~v0.2.4：Firefox 140+ 兼容（同一份 manifest / 压缩包、事件页后台、跨浏览器打包校验与安装验证文档）~~（已完成）；依据 2026-12-25 漏报 #4–#9 扩充规则并补 7 条合成回归样例（已完成）
- **v0.3**：用 `data/` 标注集（含“精修经历体”等难例）训练中文小模型（char n-gram LR → 轻量 transformer），导出 ONNX / 权重 JSON 在扩展内本地推理，与规则融合；建立 precision / recall benchmark 与 GitHub Actions 回归
- **v0.4**：可选的用户自备 Key LLM 复核（仅对模糊区间，默认关闭）
- 持续：真实知乎 DOM 选择器与标注节点实测、误判 / 漏报样本回流、Firefox AMO 上架与实机回归、Edge 打包

## 贡献指南

完整流程、规则写法与发布约定见 **[CONTRIBUTING.md](CONTRIBUTING.md)**。快速版：

- **报告样本**：装了扩展的话，点图标 → 弹窗底部 **「提交漏报」**，当前回答链接、页面类型、版本信息和本地得分会自动带进 [误判 / 漏判反馈](https://github.com/Ayatme/Zhihu-AI-Blocker/issues/new?template=sample_report.yml) 模板；也可以直接打开模板附页面类型 + ≤300 字片段 + 你的判定，或从弹窗导出 JSONL 脱敏后提交
- **词条 / 规则**：改 `src/detector/lexicon.js` 或 `scorer.js`，跑 `node tests/run.js`，PR 里说明针对什么案例、影响哪类样本；新信号优先做成“可解释 + 有正负向制衡”，避免单靠堆积关键词
- **标注样本**：按 `data/README.md` 格式提交到 `data/`，优先补充难例（真人但结构工整、AI 但很短或被改过、精修经历体）
- **Bug**：附页面类型（回答页 / 首页 / 搜索 / 专栏 / 想法）+ 截图（可打码）
- 不要提交整篇转载的他人原创内容；标注片段尽量 ≤300 字并附原链接
- 提交前跑测试，并对改动过的 JS 执行 `node --check`；PR 模板里有检查清单

## 隐私

- 扩展不发起任何网络请求，无分析、无遥测
- 权限只有 `storage`（保存设置与本地反馈）；「提交漏报」通过浏览器新标签页打开 GitHub，不需要额外权限
- 判定完全在页面本地执行
- 「提交漏报」只拼好本仓库的 GitHub 新建 Issue 链接（链接、得分等都在 URL 里）；说明文字和正文片段由你核对后，在 GitHub 页面确认提交，扩展不收集、不上传

## 免责声明

本项目为个人开源工具，与知乎官方无关。仅在浏览器本地读取并渲染你本就能看到的页面内容，不修改知乎服务器数据、不调用写接口、不绕过登录或付费内容。使用第三方网站时请遵守其服务条款；因使用本工具产生的任何后果由使用者自行承担。

## License

[MIT](LICENSE)
