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

## 提交方式

- 直接提 PR，把导出的 JSONL 放进 `data/feedback/`，或整理成 benchmark 格式
- 不方便提 PR 时，可在 issue 里贴 JSONL 内容（注意先脱敏）
- 所有数据默认按 CC BY-SA 4.0 共享，提交即表示同意；如不愿共享请勿提交
