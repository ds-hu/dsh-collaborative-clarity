# 0037 — 用户亲自做的那个决定，怎么落进代码仓库

**Status:** agreed（形状已拍板；**未实现**）
**Date:** 2026-12-09 开轮 → 2026-12-13 在聊天里拍板
**Real test:** 无（没有可跑的东西）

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

## 还没做的

[07-decision-archive.md](../../07-decision-archive.md) 已按 B 改写：一行里放哪些字段、
`archive` 参数的校验规则、settle 时写、`resultHash` 怎么算、重复 settle 怎么去重、
torn line 怎么读。文档状态仍是 `proposed`；代码一行没写。

实现之后要补的是一行真的落进仓库——`clarity_test` 那种真机闸门：真 settle 一轮，
`ledger.jsonl` 里多一行，用户看一眼那行对不对。

## Verification

没有。本轮没有实现任何代码，也没有跑过任何闸门；`07` 的测试点是设计，不是通过了的断言。
