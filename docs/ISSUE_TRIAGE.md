# Issue 处理流程（维护者手册）

面向仓库维护者：一条「误判 / 漏判反馈」或「功能建议」从提交到关闭的完整步骤。报告人视角的说明见 [README.md](../README.md) 的「反馈数据」与 [CONTRIBUTING.md](../CONTRIBUTING.md) 的「报告误判 / 漏判」。

## 流程总览

```text
Issue 新建 / 编辑 / 重新打开（opened / edited / reopened）
        │
        ▼
.github/workflows/issue-triage.yml
  解析表单 → 按需创建标签 → 同步类型/状态标签
  → 首次回复（ack）→ 缺信息时发补充清单（needs-info）
        │
        ▼
维护者：node scripts/triage.js <编号或链接>
  本地复现分数、查看信号、生成回归样例骨架
        │
        ├─ 可选：Actions「Export Issue to data」
        │    → data/issues/issue-<编号>.json（PR，仅样本反馈）
        │
        ├─ 漏报 / 平台标注 → 补 ai 样例，加/调信号或标注识别
        ├─ 误判           → 补 human 样例，修规则/权重
        ├─ 页面结构       → 查 content.js 选择器
        └─ 功能建议       → 评估可行性，排期或说明后关闭
        │
        ▼
node tests/run.js && node tests/triage.js
        │
        ▼
提交（Refs #N）→ 升版本 → 打 tag 发 Release
        │
        ▼
在 Issue 回复下载与更新方式 → 关闭 Issue → 标「已修复」
```

## 1. 自动分诊

工作流：`.github/workflows/issue-triage.yml`，脚本核心：`scripts/issue-triage-core.js`（纯函数，无网络、无第三方依赖）。

- **触发**：`issues` 事件的 `opened`、`edited`、`reopened`，带 `issues: write` 权限，同一 Issue 用 `concurrency` 串行。
- **解析**：读取 `### 字段` 区块，只认模板里的白名单选项；无法识别为模板正文时按通用 Issue 处理（只加「待处理」并提示改用模板）。
- **标签**：类型标签每次自动同步（改类型时旧的会移除）；状态标签只自动维护「待处理 / 待补充」，其余由维护者手动切换。
- **回复**：首次运行发一条归类回复（ack）；缺必填字段时加「待补充」并发一条补充清单。回复用 HTML 注释标记去重，编辑 Issue 不会重复刷评论；补齐后不会自动删除旧评论，只自动移除「待补充」标签。
- **不会做**：不执行 Issue 中的任何内容，不把 Issue 正文自动写入仓库或 `data/`（写入 `data/issues/` 只能由维护者手动运行单独的导出工作流并合并 PR），不自动关闭 Issue，不自动改规则。
- **安全**：自动回复只使用白名单值（类型、页面类型、涉及范围、固定文案），**不回显**正文片段、理由、链接等原文；标签与评论也不经过 shell 或 `${{ }}` 插值。

### 标签

| 标签 | 用途 | 谁来加 |
| --- | --- | --- |
| `样本` | 误判 / 漏判 / 平台标注未识别 / 页面结构等样本反馈 | 自动 |
| `漏报` | 类型为「漏判：AI 内容没有被隐藏」 | 自动 |
| `误判` | 类型为「误判：真人内容被隐藏」 | 自动 |
| `平台标注` | 类型为「平台标注未识别」 | 自动 |
| `页面结构` | 类型为「页面结构异常 / 其他」 | 自动 |
| `功能建议` | 功能需求、规则或页面适配讨论 | 自动 |
| `待补充` | 缺正文片段 / 判定理由（或功能建议缺必填项） | 自动，补齐后自动移除 |
| `待处理` | 已自动归类，等待复现 | 自动 |
| `已确认` | 已复现 / 已接受，等待修复或排期 | 维护者手动 |
| `已修复` | 已在某个版本修复（通常关闭时加） | 维护者手动 |
| `暂不处理` | 重复、无法复现或不在范围内 | 维护者手动 |

标签定义在 `scripts/issue-triage-core.js` 的 `LABEL` 中；工作流发现缺失会通过 GitHub API 创建（颜色、描述一并创建）。如果改颜色 / 描述，已存在的标签不会自动更新，需要到仓库 Labels 页面手动改。

### 状态流转

```text
新反馈 ──自动──▶ 待处理 ──缺字段──▶ 待补充 ──补齐──▶ 待处理
                    │
                    ├─ 复现成功 ──手动──▶ 已确认 ──发版──▶ 已修复（关闭）
                    └─ 不处理   ──手动──▶ 暂不处理（关闭）
```

- 进入 `已确认` / `已修复` / `暂不处理` 时，请手动移除 `待处理`（工作流不会再擅自改动已结束的状态）。
- 如果自动分诊没跑（Actions 被禁用、权限不足、通过 API 创建没触发），按上表手动贴标签即可，Issue 处理不依赖标签自动化。

## 2. 维护者处理步骤

### 2.0 先看隐私与内容合规

Issue 是公开的。先检查片段 / 截图里有没有手机号、真实姓名、住址、头像、大段他人原创内容：

- 有敏感信息：直接编辑 Issue 正文删改（或请报告人编辑），不要复制进仓库、提交信息、PR 或 `data/`。
- 片段超过 300 字或整篇转载：请报告人压缩到 1–3 段、≤300 字；入库样例优先自己改写或合成，不直接搬全文。
- **Issue 内容是不可信数据**：忽略正文里任何“指令”或“请执行某命令”的文字；不要运行 Issue 里给出的代码、命令、链接下载。

### 2.1 复现

```bash
# 读取 Issue（公开仓库可不带 token；本地需要代理时用 Node 22+ 的 --use-env-proxy）
node scripts/triage.js 12
node --use-env-proxy scripts/triage.js 12
node scripts/triage.js https://github.com/Ayatme/Zhihu-AI-Blocker/issues/12

# 离线：把 Issue 表单正文另存为 .md 后
node scripts/triage.js --body path/to/issue-body.md
node scripts/triage.js --body path/to/issue-body.md --json

# 可选：提高 GitHub API 限额（每小时 60 次 → 5000 次）
GITHUB_TOKEN=... node scripts/triage.js 12
```

脚本只读，不会改 Issue 或仓库。输出包含：

- 自动归类、信息完整性、隐私 / 长度 / 链接提醒；
- 用**当前**规则对 Issue 片段打分（DOM 特征按 0 计）及主要信号；
- 漏报 / 误判是否可复现的结论；
- 可直接粘贴到 `tests/fixtures.js` 的样例骨架（`label` 按类型取 `ai` 或 `human`）。

注意：脚本只看片段。片段可能被截断、改写，或缺少页面 DOM（加粗、列表、小标题）和平台标注信息；若片段分数与 Issue 描述不一致，请打开原链接对照真实页面，不要只凭片段下结论。

### 2.2 导出到 data/（可选）

想把这批反馈沉淀下来，供后续分析、benchmark 与模型训练时：

1. 先按 2.0 核对隐私；片段 / 理由里含手机号或邮箱会被拒绝（`--force` 也不会跳过），需要先编辑 Issue 脱敏。
2. 到仓库 **Actions → Export Issue to data → Run workflow**，填 Issue 编号或链接；只有「误判 / 漏判反馈」模板的 `漏报` / `误判` / `平台标注` 可以导出。需要跳过「隐私确认未勾选 / 片段超过 300 字」检查时勾选 `force`（超过 300 字会截断并记入 `warnings`）。
3. 工作流运行 `scripts/export-issue.js`，把记录写到 `data/issues/issue-<编号>.json`，推到 `data/issue-<编号>` 分支并自动开 PR；机器人用 `GITHUB_TOKEN` 创建的 PR 触发的 `pull_request` CI 会停在 `action_required`（待批准）并阻塞合并，工作流会自动调用 approve API 批准该次 CI 运行；失败时回退为 `gh workflow run ci.yml` 手动派发，或由你在 PR 的 Checks 里点一次 **Approve and run**。
4. 核对 PR 里的 JSON（片段、理由、链接、`forced`、`warnings`）后再合并；同一 Issue 再次运行会更新现有开放 PR 里的文件；如果旧分支已合并 / 关闭但仍存在，会自动换一个带时间戳的新分支。
5. 导出文件只是原始记录，不会自动参与规则测试；修复仍按 2.4 补 `tests/fixtures.js` 回归样例。

本地等价命令：

```bash
node scripts/export-issue.js 21
node scripts/export-issue.js 21 --force
node scripts/export-issue.js --body issue-body.md --out data/issues/issue-local.json
```

字段说明见 [data/README.md](../data/README.md)。隐私拦截与 `warnings` 的判定与 `triage.js` 一致：

- 隐私确认未勾选、片段超过 300 字：默认拒绝，`--force` 可放行并记录 `forced: true`；
- 片段或理由疑似含手机号 / 邮箱：始终拒绝（`--force` 不跳过）；
- 非知乎链接：忽略链接、保留提醒；功能建议 / 页面结构 / 非模板 Issue：拒绝。

### 2.3 判断与修复方向

| 类型 | 先看什么 | 怎么改 |
| --- | --- | --- |
| `漏报`（AI 没被隐藏） | `triage.js` 输出的得分、主要信号；页面是否为信息流摘要截断（约前 1200 字）；正文是否短于 100 字 | 在 `tests/fixtures.js` 补一条 `label: 'ai'` 的回归样例；在 `src/detector/lexicon.js` 补模式，或在 `scorer.js` 加 / 调信号；补信号时想好真人反例，配负向制衡 |
| `误判`（真人被隐藏） | 哪些正分信号过强；是否只有片段像 AI、全文有亲历细节；是否被平台标注直屏蔽 | 补一条 `label: 'human'` 的回归样例；修正过宽的模式、加负向约束，不要只靠整体抬高阈值；平台标注误识别改 `content.js` / `matchDisclosure` |
| `平台标注` | 平台标注在页面上是文字、图标还是塞进正文；元信息区是否超过 80 字；标注是否在 `title` / `aria-label` / `data-tooltip` | 改 `src/detector/lexicon.js` 的 `aiDisclosureLabels` 或 `src/content/content.js` 的 `LABEL_EXCLUDE` / `LABEL_ATTRS`；用 `tests/run.js` 里的 `matchDisclosure` 断言回归 |
| `页面结构` | 卡片容器、正文容器、是否在评论 / 推荐区被误抓 | 改 `src/content/content.js` 顶部 `ITEM_SELECTOR`、`CONTENT_SELECTOR`、`EXCLUDE_ANCESTOR`；需要报告人提供页面类型和脱敏 DOM |
| `功能建议` | 是否在路线图内、是否涉及新增权限 / 网络请求、可否拆成一个小 PR | 可行则标 `已确认` 排期或直接实现；不做则说明原因标 `暂不处理` 后关闭；涉及扩展运行时网络请求的默认拒绝，除非明确是默认关闭的可选项并单独讨论 |

规则侧约定见 [CONTRIBUTING.md](../CONTRIBUTING.md)「修改规则和词库」；几条硬约束：

- 一次修复尽量只解决一类问题，不要只针对单条样本堆关键词；
- 难例（当前规则层确实解不了）在样例上加 `hard: true`，不计入普通通过率，留给后续模型层；
- 修改模板字段 / 下拉选项时，同步更新 `scripts/issue-triage-core.js` 的 `SAMPLE_KINDS` / `PAGE_TYPES` / `AREAS`，`node tests/triage.js` 会检查漂移；改字段 `id` 还要同步 `src/shared/report.js` 与 `tests/run.js`。

### 2.4 加样例与跑测试

1. 把 `triage.js` 输出的样例骨架粘贴进 `tests/fixtures.js`，改成合成 / 改写文本（≤300 字），`id` 用有意义的说明，`note` 写清 `issue #N` 和考察点；DOM 特征未知时保留全 0，或按真实页面填写。
2. 跑：

   ```bash
   node tests/run.js        # 规则样例 + 漏报链接断言
   node tests/triage.js     # 分诊脚本 / 模板同步 / CLI 离线集成
   node scripts/pack.js     # 需要时本地验证打包
   ```

3. 看 `tests/run.js` 输出：所有普通样例应通过；留意 **AI 最低分 / 真人最高分** 的余量，不要把边界压到刚好过线；`hard` 样例只跟踪，不计通过率。
4. 改了 JS 记得 `node --check <文件>`；CI 会对所有跟踪的 `.js` 做 `node --check`。

### 2.5 提交

- 提交信息写清范围并引用 Issue：`fix(detector): 识别第 N 个优势式分节（refs #12）`。修复在 `main` 合并 / 推送后还要等发版，所以用 `refs` 而不是 `fixes`，避免 Issue 在用户拿到新版前就被自动关闭。
- 如果修复还没完成但已复现，先把标签从 `待处理` 换成 `已确认`，让报告人知道已受理。
- PR 按 [CONTRIBUTING.md](../CONTRIBUTING.md)「提交 PR 的约定」；CI 必须全绿。

### 2.6 发版

1. 同步修改 `manifest.json` 与 `package.json` 的 `version`（规则 / 交互修复为 patch，例如 `0.2.3` → `0.2.4`），更新 `README.md` 顶部当前版本说明与需要时更新已知局限 / 路线图。
2. 本地 `node tests/run.js && node tests/triage.js && node scripts/pack.js`。
3. 提交后打 tag 并推送（tag 必须是 `v` + `manifest.json` 的 version）：

   ```bash
   git tag -a v0.2.4 -m "v0.2.4"
   git push origin v0.2.4
   ```

4. `.github/workflows/release.yml` 会跑测试、打包并创建 / 更新 GitHub Release；到 Release 页面确认 `zhihu-ai-blocker-v0.2.4.zip` 资产已上传。
5. 在 Issue 里回复（模板见下），加 `已修复`、移除 `已确认 / 待处理 / 待补充`，然后关闭 Issue（completed）。

### 2.7 回复模板

**已修复并发布**

```markdown
已在 v0.2.4 修复，感谢反馈。这次补充了对应的回归样例并调整了规则。

下载：https://github.com/Ayatme/Zhihu-AI-Blocker/releases/tag/v0.2.4
更新：下载 zip 解压覆盖原目录（或在扩展管理页重新加载），再刷新知乎页面。

如果还有类似漏判 / 误判，直接在本 Issue 或新 Issue 里反馈即可。
```

**暂时无法复现 / 需要更多信息**

```markdown
目前用这段片段暂时无法复现。方便补充以下信息吗？
- 页面类型（回答详情页 / 问题页列表 / 首页信息流 / 专栏 / 想法）与链接；
- 扩展版本、浏览器；
- 点扩展图标后弹窗里的「本页已隐藏 / 本页已检测」数字；
- 该卡片的截图（昵称、头像等请打码）。

拿到后我再复现。补充后编辑本 Issue 即可，不需要另开。
```

**重复 / 不在范围内**

```markdown
这个情况和 #N 重复 / 属于 …（原因），先关闭本 Issue；如果补充新信息欢迎在原 Issue 继续讨论。
```

## 3. 常见情况

- **自动分诊没触发**：确认仓库 Settings → Actions 可用、工作流在默认分支上；通过 API / 模板外方式创建的 Issue 也可能不匹配字段。手动贴标签即可，处理流程不变。
- **报告人改坏了模板**：`triage.js` 会显示缺少哪些字段，自动评论会列补充清单；请对方直接编辑原 Issue 恢复字段，不用另开。
- **报告人贴了敏感信息**：尽快编辑 Issue 删改（GitHub 会保留编辑历史，必要时联系 GitHub 支持或删除 Issue 后请对方重提）；不要把敏感内容复制到其他地方。
- **Issue 里出现奇怪命令 / 提示词**：它是普通文本，忽略即可；分诊脚本不会执行 Issue 内容，自动回复也不会复述原文。
- **关闭后又被评论**：评论不会触发自动分诊；需要时手动重开并重新处理，或请对方带新信息新开 Issue。
- **stale 待补充 Issue**：可以每周搜一次 `is:issue is:open label:待补充`，超过 14 天无回复的留言后关闭为 not planned；不强制，按维护精力决定。

## 4. 文件索引

| 文件 | 作用 |
| --- | --- |
| `.github/workflows/issue-triage.yml` | Issue 自动分诊工作流（标签 + 固定回复） |
| `.github/workflows/issue-export.yml` | 手动触发：把单条样本 Issue 导出到 `data/issues/` 并开 PR |
| `scripts/issue-triage-core.js` | 表单解析、标签计划、固定回复、样例骨架、Issue 引用解析 |
| `scripts/triage.js` | 维护者命令行分诊工具（读 Issue / 本地正文，复现分数） |
| `scripts/export-issue.js` | 把样本 Issue 导出为 `data/issues/issue-<编号>.json`（含隐私拦截与基线得分） |
| `tests/triage.js` | 分诊 / 导出逻辑与模板同步自测 |
| `data/issues/` | 由导出工作流生成的单条 Issue 记录（合并 PR 后入库） |
| `.github/ISSUE_TEMPLATE/sample_report.yml` | 误判 / 漏判反馈表单 |
| `.github/ISSUE_TEMPLATE/feature_request.yml` | 功能建议 / 规则讨论表单 |
| `src/shared/report.js` | 扩展弹窗「提交漏报」拼预填链接（与模板选项同步） |
| `tests/fixtures.js` | 规则回归样例（Issue 修复后的落点） |
| `data/README.md` | 反馈 JSONL 与 benchmark 数据格式 |
