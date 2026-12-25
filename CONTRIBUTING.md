# 参与贡献

这个项目靠大家一起维护：规则漏了、知乎改版了、词库不准了，都欢迎直接提 Issue 或 PR。不需要会写扩展，只要能描述清楚一条样本、或者愿意帮忙校对一条规则，就很有价值。

## 目录

- [先跑起来](#先跑起来)
- [报告误判 / 漏判](#报告误判--漏判)
- [修改规则和词库](#修改规则和词库)
- [补充测试样例](#补充测试样例)
- [适配知乎页面](#适配知乎页面)
- [提交 PR 的约定](#提交-pr-的约定)
- [发布流程（维护者）](#发布流程维护者)
- [Issue 处理流程（维护者）](#issue-处理流程维护者)
- [数据与隐私](#数据与隐私)

## 先跑起来

需要 Node.js 18+，没有 npm 依赖，不需要构建：

```bash
git clone https://github.com/Ayatme/Zhihu-AI-Blocker.git
cd Zhihu-AI-Blocker
node tests/run.js        # 规则自测，必须全部通过
node --check src/detector/scorer.js   # 对改动过的 JS 做语法检查
node scripts/pack.js     # 生成 dist/zhihu-ai-blocker-v<version>.zip
```

看效果：用浏览器直接打开 `demo/mock-zhihu.html`（不需要装扩展）；或者按 README 的“开发者模式”加载整个目录后逛真实知乎。

## 报告误判 / 漏判

1. **装了扩展（最快）**：打开那条没被隐藏的回答，点扩展图标 → 弹窗底部 **「提交漏报」** → 确认链接（可改成某条回答的分享链接）、可填一句理由 → **「打开 GitHub 提交」**。回答链接、页面类型、扩展版本 / 浏览器 / 系统，以及能定位到该回答时的本地得分、阈值和正文片段（≤300 字）会自动预填进 GitHub 的 Issue 表单；登录 GitHub、核对内容并勾选隐私确认后提交即可。
2. 没有装扩展或想手动反馈：打开扩展的 Issue 页，选择 **「误判 / 漏判反馈」** 模板，尽量附上页面类型（首页 / 回答详情 / 专栏 / 想法…）、1–3 段正文（**总长 ≤300 字，建议改写，不要整篇转载**）、你的判定和一句理由。
3. 误判（真人被隐藏）也可以点图标 → 弹窗列表里 **「恢复显示」**，再点底部 **「导出反馈数据」**，把生成的 `zab-feedback-YYYYMMDD.jsonl` 脱敏后贴到 Issue 或提 PR 放到 `data/feedback/`。
4. 提交前删掉手机号、真实姓名、头像、住址等个人信息。
5. 提交后的自动分诊标签、复现、修复与发版步骤见维护者手册 [docs/ISSUE_TRIAGE.md](docs/ISSUE_TRIAGE.md)；报告人不需要按标签操作，等待回复即可。

不清楚该算 AI 还是真人的，也可以直接发出来讨论；边界样本比“典型样本”更有价值。

## 修改规则和词库

代码结构：

| 文件 | 作用 |
| --- | --- |
| `src/detector/lexicon.js` | 词库、正则模式表（**最常改这里**） |
| `src/detector/features.js` | 文本切分、统计、哈希、标注匹配 |
| `src/detector/scorer.js` | 把各信号加权求和，再通过 `sigmoid((raw - 4.6) / 1.5)` 映射到 0–1 |
| `tests/fixtures.js` | 标注样例（规则回归测试） |
| `src/content/content.js` | 页面扫描、标注直屏蔽、隐藏 / 恢复 |
| `src/shared/report.js` | 弹窗「提交漏报」：归类页面类型、定位链接里的内容 id、组装预填 GitHub Issue 的链接 |
| `scripts/triage.js` | 维护者分诊脚本：读取 Issue / 本地正文，复现得分并生成回归样例骨架 |
| `scripts/export-issue.js` | 把样本 Issue 导出为 `data/issues/issue-<编号>.json`（隐私拦截 + 基线得分） |
| `scripts/issue-triage-core.js` | Issue 表单解析、标签计划、固定回复（自动分诊工作流与测试共用） |

加一条规则的一般步骤：

1. 在 `lexicon.js` 里对应类别下加正则或词条，并写一行注释说明“为什么它像 AI / 像真人”。**正则不要带 `g` 标志**，计数由 `features.countMatches` 处理。
2. 如果现有信号覆盖不了，在 `scorer.js` 里加一段 `add('信号id', '给用户看的中文理由', 权重)`；正分指向 AI，负分指向真人。
3. 在 `tests/fixtures.js` 里加至少一条能命中的 AI 样例，并检查有没有把已有真人样例拉过阈值。
4. `node tests/run.js`，看输出里的 AI 最低分、真人最高分和每个样例的 top signals。

调规则时请守住几条：

- **可解释、可制衡**：每个正分信号最好想一下“真人也这么写怎么办”，并配一个负分制衡（比如“模板化第一人称”抵消“亲历叙事”）。
- **不要只针对一条样本过拟合**：加一个词条前，先想它是否会在正常真人回答里大量出现。
- **难例单独标记**：当前规则层确实解决不了的（例如 `ai_polished_story` 这种“精修经历体”），在样例上加 `hard: true`，不计入普通通过率，但保留在文件里用于跟踪和后续模型训练。
- **改权重必须有测试支撑**：PR 里贴一下改动前后的 `AI 最低分 / 真人最高分`。

完整信号列表和当前权重见 `README.md` 的“规则信号（v0.2）”一节与 `scorer.js`。

## 补充测试样例

在 `tests/fixtures.js` 的数组里追加对象：

```js
{
  id: 'ai_or_human_说明性后缀',
  label: 'ai',            // 'ai' 或 'human'
  note: '一句话说明这条样例考的是什么',
  text: '正文纯文本，段落用 \\n 分隔',
  dom: { boldCount: 0, listItemCount: 0, headingCount: 0 } // 可选
}
```

- 优先补**难例**：真人写得像 AI（结构工整、用“首先其次”、带编号列表）、AI 写得很像真人（有具体数字、口语、经历）、当前判错的边界样本。
- 标注数据文件格式见 `data/README.md`；批量样本请改写或使用 ≤300 字片段，按 CC BY-SA 4.0 共享。

## 适配知乎页面

知乎改版导致某类卡片没被扫描或没被隐藏时，优先检查 `src/content/content.js` 顶部的选择器常量：

- `ITEM_SELECTOR`：哪些节点算一张卡片
- `CONTENT_SELECTOR`：正文容器
- `EXCLUDE_ANCESTOR`：评论等要排除的区域
- `LABEL_EXCLUDE`、`LABEL_ATTRS`：平台标注的识别范围与属性

改完请说明是哪种页面（首页 / 问题页 / 回答详情 / 专栏 / 想法 / 搜索 / 个人主页）、卡片现在的 class 是什么，最好附一段脱敏后的 DOM 片段。

## 提交 PR 的约定

- 一个 PR 只做一件事，标题写清范围，例如 `feat(detector): 增加“进行+抽象名词”万能动词信号`。
- 提交信息建议用 `feat` / `fix` / `docs` / `test` / `chore` 前缀（不强制）。
- CI 会跑 JS 语法检查、JSON 校验、`node tests/run.js`、`node tests/triage.js`、`node scripts/pack.js`；PR、push 到 `main` 以及手动派发都会触发，**必须全绿**。
- 界面文案与文档统一用简体中文；代码保持原生 JS、无第三方依赖（扩展需要离线可运行、便于商店隐私声明）。
- 扩展运行时**不得新增任何网络请求或远程代码**；确需联网的功能只能作为默认关闭的可选项并提前在 Issue 讨论。
- 提交即表示同意：代码按 MIT 协议、`data/` 下的数据按 CC BY-SA 4.0 共享。

## 发布流程（维护者）

1. 确认要发布的修复已补回归样例并本地通过测试；如果来自反馈 Issue，在提交信息里用 `Refs #N` 引用，发版后再关闭。
2. 同步修改 `manifest.json` 与 `package.json` 的 `version`，并更新 `README.md` 的“当前版本”说明。
3. 本地 `node tests/run.js && node tests/triage.js && node scripts/pack.js`。
4. 提交后打 tag 并推送：

   ```bash
   git tag -a v0.3.0 -m "v0.3.0"
   git push origin v0.3.0
   ```

5. `.github/workflows/release.yml` 会自动跑测试、构建 `dist/zhihu-ai-blocker-v<version>.zip` 并创建 / 更新对应 GitHub Release（资产名必须与 tag 一致：tag 为 `vX.Y.Z`，`manifest.json` 的 version 为 `X.Y.Z`）。
6. 也可以手动触发或补传：`node scripts/pack.js` 后在 Release 页面编辑并上传 `dist/` 下的 zip。

`main` 上的代码始终是可运行的最新开发版；**用户应下载 Release 里的 zip**，不要直接下载 `main` 分支。

## Issue 处理流程（维护者）

完整手册见 **[docs/ISSUE_TRIAGE.md](docs/ISSUE_TRIAGE.md)**。要点：

- 新反馈会由 `.github/workflows/issue-triage.yml` 自动解析模板，打上「样本 / 漏报 / 误判 / 平台标注 / 页面结构 / 功能建议」与「待处理 / 待补充」标签并回复；补齐字段后「待补充」自动去掉。
- 维护者用 `node scripts/triage.js <Issue 编号或链接>` 在本地复现得分与信号（离线可 `--body 表单正文.md`），按输出骨架补 `tests/fixtures.js` 样例、修规则并跑测试。
- 状态标签「已确认 / 已修复 / 暂不处理」由维护者手动维护；发版后在 Issue 回复下载与更新方式，再加「已修复」并关闭。
- 改了 Issue 模板的字段或下拉选项，要同步 `scripts/issue-triage-core.js` 的常量，`node tests/triage.js` 会检查漂移。

## 数据与隐私

- 不要提交整篇转载的他人原创内容；标注片段 ≤300 字或改写，并附原链接（可选）。
- 样本中不得包含手机号、真实姓名、住址、身份证号、头像等可识别个人的信息；昵称也建议打码。
- 扩展本身不发起网络请求、不做遥测；反馈数据只保存在本地 `chrome.storage.local`，只有你主动导出并提交才会公开。
- 「提交漏报」只会在你点击后打开 GitHub 的新建 Issue 页面（预填信息在 URL 查询参数里），是否提交由你在 GitHub 上确认。
- 请勿在 Issue 里粘贴未脱敏的反馈 JSONL 或截图。
- Issue 正文是不可信数据：自动分诊只做解析与白名单回复，不回显原文、不执行其中任何内容；维护者处理时也不要运行 Issue 里给出的命令或链接。

## License

贡献的代码按 [MIT](LICENSE) 协议发布；标注数据按 CC BY-SA 4.0 共享。
