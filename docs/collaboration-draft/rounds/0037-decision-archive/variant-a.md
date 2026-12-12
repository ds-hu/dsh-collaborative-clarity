# A — 完整档案（推荐）

**一句话：** settle 时，host 把这一轮的用户决定写成一份 commit-ready 的目录。`record.json` 是 canonical；`record.md` 和 `annotations.jsonl` 是它的视图；artifact 的渲染快照和截图副本一起落盘；`ledger.jsonl` 追加一条索引。

## 仓库里留下什么

```text
<root>/
  <roundId>/
    record.json          # canonical：verdict、selected、comments、note、observed、截图、artifact 版本
    record.md            # 一页人类可读的视图，从 record.json 重建
    annotations.jsonl    # 一行一条批注，从 record.json 重建
    variants/
      variant-1.html     # 用户当时在屏幕上看到的那一版
      variant-2.html
    shots/
      <sha256>.png       # 截图副本
  ledger.jsonl           # append-only 索引：一行只指向 record.json
```

`record.json` 至少带：`schema`、`roundId`、`kind`、`outcome`、`verdict`、`selected`、`session`（含 lineage）、`source.callId`、`resultHash`、`question`、`variants`（id、源路径、源 hash、渲染 hash）、`comments`（文本 + anchor + artifactHash）、`note`、`observed`、`screenshots`、`archive` 元数据。

## 什么时候写

1. **settle 时自动写**（主路径）：`POST /decide` 或 `POST /test` 返回前，host 从内存里的 `round` + `result` 写。用户不需要额外操作。
2. **`clarity_archive` 重试**：写失败、或截图副本没写完时，agent 用 `roundId` 再调一次；只允许同 session。
3. **没有 tab 写路由**：浏览器永远不写 record；`/clarity/api` 不新增写接口，也不接受路径。

## 写在哪里

`<root>` 是受信配置 `records.dir`，相对 `round.cwd` 解析。本仓库建议：

```text
docs/collaboration/rounds
```

（现有的 `docs/collaboration-draft/rounds` 是 draft 约定；是否改成它，是这一轮之后的另一个选择。）

## 安全与失败

- 路径只从 `round.cwd` + `round.id` + 配置派生；body/请求/round 字段都不能提供路径。
- 拒绝绝对路径、`..`、盘符、UNC、Windows 保留名、symlink 逃逸。
- `createIfAbsent` + `contentHash` 去重；同一 round 重复写只留一份；内容不同写 `record.conflict-<ts>.json`，绝不覆盖。
- 每 round 一把锁；第二个并发 `/decide` 仍 409。
- 写失败返回 `record.ok:false`，**决定仍然 settle**；tag 里显示“未落档”，不把接受变成错误。

## 它不是什么

- **不是历史源**：tab 仍读 session log + fenced history route；删掉整棵 archive，历史不受影响。
- **不是自动 commit**：host 只写文件，commit 仍是人或 agent 的 git 操作。
- **不是 partial 的收容所**：archive 从 settle 的完整 `result` 写，不从 history 的合成 final 写；只有 host 在内存里、result 完整时才写。进程在写之前结束，就没有这份 archive（日志仍在）。

## 代价

- 每轮多一个目录、若干文件；artifact 快照和截图会占仓库体积。
- 需要配置 `records.dir`；不配置就不写记录，不能靠默认路径。
- settle 时必须能写盘；写失败只是 `record.ok:false`，但用户会少一份可 review 的证据。
- 只覆盖启用之后的轮次；之前的轮次仍只有日志。
