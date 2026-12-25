# data/ 数据约定

这个目录存放社区标注数据与反馈导出格式说明。**不要**提交整篇转载的他人原创内容；片段尽量 ≤300 字并附原链接，敏感信息请先删除。

## 用户反馈导出（JSONL）

由扩展弹窗的"导出反馈数据"生成，文件名 `zab-feedback-YYYYMMDD.jsonl`，每行一个 JSON 对象：

```json
{
  "kind": "false_positive",
  "ts": 1735000000000,
  "id": "1234567890",
  "type": "回答",
  "title": "如何提高自己的专注力？",
  "author": "某某",
  "url": "https://www.zhihu.com/question/xxx/answer/yyy",
  "hash": "a1b2c3d4",
  "source": "rule",
  "score": 0.91,
  "raw": 8.4,
  "snippet": "最多 300 字正文片段……",
  "reasons": ["AI 腔连接词（首先/其次/值得注意/综上…）", "残留 Markdown 标记（**加粗**、# 标题）"],
  "detector": "rules-v0.2"
}
```

- `kind`：`false_positive` 表示被隐藏但实际是真人；`confirmed` 表示用户确认是 AI
- `source`：`rule` 表示规则打分命中；`label` 表示平台标注直屏蔽（`label` 条目恢复时不记入 `false_positive`）
- `raw`：规则打分的原始加权和；平台标注条目固定为 99
- `hash`：正文的 FNV-1a 哈希，用于去重，不可逆
- `snippet`：正文前 300 字，用于复核判定

## 标注集（benchmark）

计划放在 `data/benchmark.jsonl`，每行：

```json
{"id":"b0001","label":"ai","text":"正文纯文本……","url":"https://www.zhihu.com/...","dom":{"boldCount":0,"listItemCount":4,"headingCount":0},"note":"标准的总-分-总结构"}
```

- `label`：`ai` 或 `human`
- `text`：正文纯文本，段落用换行分隔
- `dom`：可选，DOM 结构计数（加粗、列表项、标题数量）
- 优先收录难例：真人但结构工整、AI 但很短或被改过、当前规则判错的边界样本（例如“精修经历体”：有具体数字和口语的 AI 改写）
- 标注样本请自行改写或仅保留 ≤300 字片段，避免整篇转载他人回答；标注文件按 CC BY-SA 4.0 共享

## Issue 导出（`data/issues/issue-<编号>.json`）

由维护者手动触发的 `.github/workflows/issue-export.yml`（或本地 `node scripts/export-issue.js <编号>`）把一条「误判 / 漏判反馈」Issue 整理成单条 JSON，放在 `data/issues/`，用于后续分析、benchmark 与模型训练。**不会自动导出**，只在维护者运行工作流并合并对应 PR 后进入仓库。

```json
{
  "schema": 1,
  "source": "github_issue",
  "repo": "Ayatme/Zhihu-AI-Blocker",
  "issue": 21,
  "issue_url": "https://github.com/Ayatme/Zhihu-AI-Blocker/issues/21",
  "issue_title": "[漏报] …",
  "issue_state": "open",
  "labels": ["样本", "漏报", "待处理"],
  "exported_at": "2026-12-25T00:00:00.000Z",
  "kind": "漏判：AI 内容没有被隐藏",
  "category": "漏报",
  "label": "ai",
  "page_type": "回答详情页",
  "url": "https://www.zhihu.com/question/…/answer/…",
  "snippet": "≤300 字正文片段……",
  "snippet_length": 128,
  "snippet_hash": "a7fb6b52",
  "reason": "≤500 字判定理由……",
  "env": "v0.2.3 / Chrome 141 / Windows",
  "privacy_checked": true,
  "forced": false,
  "warnings": [],
  "baseline": {
    "extension_version": "0.2.3",
    "threshold": 0.78,
    "score": 0.744,
    "raw": 6.2,
    "signals": [{ "id": "framing", "label": "总分式框架句……", "delta": 2.2 }]
  }
}
```

- `kind` / `category` / `label`：模板里的类型原文、对应标签（`漏报` / `误判` / `平台标注`）、期望（`ai` / `human`）
- `url`：只保留知乎链接并去掉 `#hash`；非知乎链接会被忽略（记入 `warnings`）
- `snippet` / `reason`：正文片段最多 300 字、判定理由最多 500 字，超出会截断并记入 `warnings`
- `snippet_hash`：最终入库片段的 FNV-1a 哈希，用于去重
- `labels`：只保留仓库标签白名单，不含报告人用户名
- `privacy_checked` / `forced`：隐私确认是否勾选、导出时是否使用了 `--force`
- `baseline`：导出时用当前规则对片段打分的基线（DOM 特征按 0 计，只用于后续对比，不代替真实页面判定）
- `warnings`：隐私确认、长度、链接等提醒（如有）
- 只支持「误判 / 漏判反馈」模板的 `漏报` / `误判` / `平台标注`；功能建议、页面结构与其他模板会被拒绝
- 隐私拦截：隐私确认未勾选或片段超过 300 字默认拒绝，确认后可 `--force`；片段 / 理由疑似含手机号或邮箱**始终拒绝**（`--force` 也不跳过）
- 同一 Issue 重新导出会覆盖 `data/issues/issue-<编号>.json`；`data/issues/` 下的导出记录同其他数据默认按 CC BY-SA 4.0 共享

## 提交方式

- 直接提 PR，把导出的 JSONL 放进 `data/feedback/`，或整理成 benchmark 格式
- 维护者可在 Actions 手动运行 **Export Issue to data**，把单条 Issue 导出为 `data/issues/issue-<编号>.json` 的 PR
- 不方便提 PR 时，可在 issue 里贴 JSONL 内容（注意先脱敏）
- 所有数据默认按 CC BY-SA 4.0 共享，提交即表示同意；如不愿共享请勿提交
