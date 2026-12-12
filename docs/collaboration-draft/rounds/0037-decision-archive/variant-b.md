# B — 薄索引

**一句话：** settle 时只向 `<root>/ledger.jsonl` 追加一行。仓库里留下的是“这一轮决定了什么”的索引；artifact 仍是原文件，截图仍是原路径，不复制、不建 round 目录。

## 仓库里留下什么

```text
<root>/
  ledger.jsonl
```

一行大致是：

```json
{"schema":"clarity.ledger/1","roundId":"clarity-...","kind":"decision","outcome":"decided",
 "verdict":"accept","selected":"b","comments":[{"text":"...","anchor":{"kind":"text","quote":"..."}}],
 "note":"...","artifactPaths":["docs/rounds/a.html","docs/rounds/b.html"],
 "artifactHashes":["sha256:...","sha256:..."],"session":"session-...","decidedAt":"..."}
```

没有 `record.json`，没有 `record.md`，没有 `variants/` 快照，没有 `shots/` 副本。artifact 的源文件仍然是记录（invariant 2）。

## 什么时候写

和 A 一样：settle 时 host 自动追加；`clarity_archive` 可以重试；tab 不写。区别只在落盘的体积和形状。

## 安全与失败

和 A 共用同一套：路径只从 `round.cwd` + 配置派生，`createIfAbsent`/`contentHash`，每 round 锁，写失败只报 `record.ok:false`，不阻止 settle。

## 它不是什么

- 不是历史源；历史仍读日志。
- 不是自包含证据：它指向 artifact 的**当前**文件，而不是用户当时看到的那一版。
- 不复制截图；只记路径。

## 代价

- artifact 被改掉、移走或删掉后，索引无法证明当时那一版；`artifactHashes` 只能告诉你“变了”，不能把内容还回来。
- 没有人类可读的 `record.md`；review 时要打开 JSON 或工具。
- 截图只留路径；`.clarity/screenshots/` 被清掉后，证据就没了。
- 仍然需要 `records.dir`；仍然只覆盖启用之后的轮次。
