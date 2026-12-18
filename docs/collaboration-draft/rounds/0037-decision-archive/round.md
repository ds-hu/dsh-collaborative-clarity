# 0037 — 用户亲自做的那个决定，怎么落进代码仓库

**Status:** tested（真机覆盖写路径；两个后加的字段只有合同测试，见 Verification）
**Date:** 2026-12-09 开轮 → 2026-12-13 在聊天里拍板，同日实现 → 12-13/14 真机
**Real test:** `D:\Projects\NextTHUxk\docs\clarity\ledger.jsonl`，8 行真实决定

## Decision

一轮 settle 之后，用户亲手做出的决定，怎么在仓库里留下痕迹？

**选 B（薄索引），并且目录由 agent 指定。** tab 里那一轮被取消了，所以没有 `tool/call` 的
决定记录；这两个结论来自用户在聊天里的一句话——「薄索引比较好，且最好由 agent 指定」。
取消的轮留在这里，是因为取消的不是这个问题，是当时那个答案的形状。

## Variants

| | A | B |
|---|---|---|
| 留下什么 | `<roundId>/` 目录：`record.json`（canonical）、`record.md`、`annotations.jsonl`、artifact 快照、`shots/<sha256>` 截图副本，外加 `ledger.jsonl` 一行 | 只有 `<dir>/ledger.jsonl`，一行 |
| 自包含 | 是：删掉原 artifact、清掉截图目录，档案仍是完整证据 | 否：只指向原文件，附当时的 hash |
| 体积 | 每轮一个目录，artifact 与截图都翻倍 | 一行 JSON |

A 的全文在 [variant-a.md](variant-a.md)，B 在 [variant-b.md](variant-b.md)。

**A 被拒的理由不是「太大了」，是它又多出一个描述。** 用户当时看到的字节已经有三个去处：
artifact 源文件（invariant 2 说它就是记录）、会话日志里的 `tool/call` + `tool/result`、
以及 agent 事后写的 `round.md`。再来一份 `record.json` 加渲染快照，是第四个描述；而四份描述
里只要有一份不同步，review 就要先判断哪一份是权威。B 选择不产生第四份：它只记「哪几个文件、
当时各自的 hash、用户按了什么」。

## 代价（写在明面上）

- **不能证明当时那一版。** artifact 被改、被移、被删之后，`sha256` 只能告诉你「变了」，
  不能把内容还回来。这是 B 换掉 A 的那部分证据的价钱。
- **没有人类可读的副本。** review 要打开 JSON，或者用工具读；A 的 `record.md` 那个便利没有了。
- **截图只留路径。** `.clarity/screenshots/` 被清理后，证据跟着走。
- **不传 `archive` 就什么都不写。** 这是有意的：落档要求 agent 明确指定目录，不靠一个默认路径
  悄悄往仓库里写文件。

## 落地（2026-12-13）

[07-decision-archive.md](../../07-decision-archive.md) 是实现的契约，状态 `built`：`clarity_round` /
`clarity_test` 上的可选 `archive` 目录、发布前的校验（`archive-outside`、`archive-missing`）、
两条 settle 路径汇到 store 的同一个 `settle`、追加一行 JSON。实现时补了契约漏掉的两样：

- **`question`**：这一轮问的是什么。没有它，`ledger.jsonl` 里只有「accept / 选了 b」，
  想不起来问的是什么；测试轮的值是 `Real test: <candidate>`。
- **批注上的 `artifactHash`**：这条批注是针对哪一版渲染写的。接口本来就收这个字段，
  原来的线把它丢了。

archive 目录和 `cwd` 都放在 store 的侧表里，不上 round、不上 `/clarity/api`、不进 SSE——
同一份代码的注释说路径不该出现在这两个地方，reviewer 抓到我们一度把 `cwd` 放了上去，现在有回归闸。

契约本身用 `clarity_round` 终审过一次（`clarity-mxkmq4yw-fba33d`，accept，工件就是 07 全文），
没有第二个变体：要审的是这一份，不是再选一次。

## 真机（2026-12-13 → 12-14）

用户在 `D:\Projects\NextTHUxk` 里把 `archive` 设成 `docs/clarity`，用了两轮：**8 次 settle 写出 8 行**，
从 `clarity-mxles2dw-92d1eb` 到 `clarity-mxmqrou5-2f6f0f`。这不是一个布置好的场景，是真实使用：

- 每行都带真批注：DOM selector 锚点 + 中文正文，有一轮一次 5 条；
- `artifacts` 一到两条，路径是 `docs/clarity/2026-12-1x-*.html`，各带 sha256；
- `verdict` 有 `accept` 也有 `revise`，`selected` 跟着变（`a` / `a2` / `b` / `b2` / `b3`）；
- `openedAt` → `decidedAt` 从 36 秒到 9 小时 39 分——有一轮开着过夜，两个时间都记成了真事；
- `session.origin` 是 `root`，`cwd` 是 `D:\Projects\NextTHUxk`。

12-18：Node.js 与 DSH 升级之后（Node 24.24 / DSH 0.3.0-rc.4），插件照常工作，用户实测确认。
这一条确认的是**兼容性**，不是下面那 8 行——那 8 行是升级之前写的。

## Verification

合同面：**9 个文件 199 条**全绿（`tests/ledger.test.mjs` 15 条），`pnpm verify` / `pnpm check`
退出 0；四道闸先破后立（`realpath` 包含检查、`resultHash` 比较、`question` 与批注渲染字段、
路径不上 round），每次按字节还原。

真机面：**覆盖写路径**——那 8 行证明 settle 时确实写了一行，字段来自真实的 round 与 result，
两轮之间文件只追加不重写。

**这 8 行不是最终字节写的。** 它们是加 `question`、加批注 `artifactHash` 之前的那一版写出来的
（行里没有这两个键，`cwd` 那时还挂在 round 上）。所以真机盖住的是写路径，两个后加的字段只有
合同测试盖住；要完全闭合，再 settle 一轮即可。

还只在合成文件上验过的：真 `clarity_test` 带截图（本轮 8 行都是 decision 轮、`screenshots` 全空）、
两个进程同时追加。
