# 0036 — 子代理的 round，怎么到用户面前，settle 后又怎么还在

**Status:** tested（合同测试 + 用户日常使用，见 Verification）
**Date:** 2026-12-09
**Real test:** 用户在 12-09 之后连用几天，12-13 报「一切正常」；不是 `clarity_test` 记录里的闸门

## Decision

子代理开的 round，怎么到用户面前？settle 之后，怎么从持久日志回读？

## Variants

| | A | C |
|---|---|---|
| 归属 | round 归到根会话，job 的 owner 也是根 | 保留子代理归属，open rounds 聚合给祖先，settle 后走 fenced history fold |

**选 C。**

A 被拒的理由是证据不足，不是形状不优雅：根日志里只有 job 的 label 与 detail，
**没有 decision、没有 variants**；而且 `job_output` 的 owner 围栏让子代理收不到这个 job 的结果。
把 round 搬到根上，等于用一个更弱的记录去换一个能看见的入口。

C 的代价写在明面上：

- 历史从此依赖 `connection` 与 `sessionQuery` 两个可选服务；缺一个，路由就不存在。
- 子代理不再拥有真正的后台 round（见下面的子决定）。

## 子决定：子代理的 `blocking: false` 被 held

用户拍板：**降级为 blocking**。

一开始的写法是「子代理不能拥有 job」。reviewer 证明了这句话不对：job 在技术上可以创建。
真实的约束是**子代理被 dispose 时，它的 job 会被取消**——用户还没回答，job 就随子代理一起没了。
所以行为保留为「不注册 job、挂住等回答」，文案改成 dispose 取消 job，结果带 `downgraded: true`。

**Tradeoff：** 子代理失去后台并行——它的这一轮会像 blocking 调用一样等用户回答，而不是先返回
`pending`。换来的是这一轮不会在用户看到之前随着子代理的 dispose 一起消失；真正需要后台的轮次，
应当从根会话开。

## 实现

- **归属。** round 记下 opener 的 `session`：`id`、`parentSession`、`origin`、`delegationDepth`，
  子代理再带一条 root-first 的 `lineage`。`belongsTo(round, sessionId)` 认两种：自己的会话，
  或 `lineage` 里的任一祖先。`/rounds?sessionId=` 用它筛 open rounds；`/decide` 仍只认 `roundId`。
- **fork 的祖先修正。** `ancestorsOf` 只沿 `origin === 'subagent'` 的 header 往上爬。历史 fork
  有 `parentSession` 但没有 `origin`——它是同一条工作的另一个分支，不是委托，所以 lineage 在
  fork 那一层停下，不把 fork 的源算成祖先。
- **`GET /api/clarity.history`。** 由 `ctx.connection.fetch.register` 注册，`methods: ['GET']`，
  不在 `/clarity/api` 下。依赖以 `ctx.inject(['connection', 'sessionQuery'], …)` 取，两者都是可选的：
  缺服务、或 `fetch.register` 不可用，路由就不注册，插件的其余部分不受影响。
  `sessionId` 必须是 1–200 个 `A-Z a-z 0-9 . _ : -`，否则 400 且不读日志。
- **trace 只走子代理，不进 fork 子树。** `sessionQuery.traceSession(sessionId)` 之后，
  `collectHistoryIds` 只接纳 `origin === 'subagent'` 的节点，也只访问被接纳节点的 children；
  因此 fork 及其整棵子树都不是这个会话的历史。一次读取最多 50 个会话。
- **读原始日志。** 每个会话用 `sessionQuery.readSession(id)` 读持久事件，再由 `clarityEventsOf`
  只挑 clarity 的 `tool/call` 与 `surfaceOp: 'append'` 的 `tool/result`；`job/settled`、
  `job_output` 交换和 tool-jobs 通知只用来恢复一个 final，本身不过网。每会话最多 2000 条事件，
  32 个会话的折叠结果按 `lastSeq` 缓存；目标会话未知是 404，其它读取失败是 500，
  某个子代理的日志坏了只损失它自己的事件。
- **非阻塞轮 host 合成 final。** pending 结果加上一条 `job/settled`（`completed` 且有 detail）时，
  host 在 settlement 的 seq/time 上补一条同一个 `callId` 的 `tool/result`：优先用
  `job_output` 收到的完整结果（`roundId` 必须对得上），其次用内联通知；都没有就写
  `{ status: 'decided'|'tested', roundId, verdict: detail, partial: true }`。job 被 kill、
  或 settlement 没有 detail，不补 final——没人回答的轮次仍是没人回答。
- **client 的 fold。** `historyOf` 用 document-relative 的 `api/clarity.history?sessionId=…`；
  `historyFold` 对每个会话走同一个 `decisionNode` 的 `match` / `start` / `update` / `buildViewNode`，
  只有 fold 愿意画成节点的结果才成为 record，pending / cancelled / errored 不进历史。
  fallback final 的 `partial: true` 由 `decisionNode` 透传进 record（完整结果是 `partial: false`），
  子代理会话的 record 带 `fromSubagent: session.origin === 'subagent'`，头部写「来自子代理」。
- **合并与编号。** `mergeRecords` 一次只留一条，优先级 **log > history > stand-in**；
  `entriesOf` 按 `openedAt`（`tool/call` 发生的时间）排，不按 settle 时间，
  所以 settle 不会重排名，子代理先开的轮也不会被后 settle 的根轮次挤到后面。
  `recordFromHost` 同样用 `createdAt` 当 `openedAt`，宿主替身在日志落地时不会换座位。
- **读取时机。** history fetch 在按会话 key 的 effect 里，不在 render 里；`roundFeed` 触发时重读。
  路由缺失、404、body 不是 JSON 都落成空历史；其它失败只损失历史，不影响面板。

## Reviewer

- **Sev5：settled 历史会消失。** 0035 的前提是「历史 = 聊天窗口里的投影」；重开页面后聊天窗口没装载
  这段对话，或轮次来自子代理自己的日志时，settled 的记录就翻不到。本轮的 history 路由把这条闭合：
  持久日志的同一批事件被同一个 fold 读回。
- **Sev4：前提句错误。** 「子代理不能拥有 job」是错的，job 可以创建；真实约束是 dispose 会取消 job。
  文案改成后者，行为保留（held + `downgraded`）。
- **Sev3：文档。** AGENTS、README 两版、CHANGELOG 与 LEDGER 都要跟着改；本记录就是这条的落点。
- **Sev4（最终 review）：partial 标记。** 非阻塞轮的后台通知超过 `inlineOutputBytes`、模型又没有调用
  `job_output` 时，final 只能从 `job/settled.detail` 合成 `{status, roundId, verdict}`：`selected`、
  `comments`、`note` 永久缺失，但旧 fold 把这条记录画得和完整决定一样——只有一句「Accepted」，没有变体、
  没有批注，也没有任何「记录不完整」的提示。现在 host 只在这条 fallback final 上写 `partial: true`
  （完整结果一个字段都不加，测试钉住），client 把标记带进 record，RecordView / 气泡 / 总览 /
  Markdown / HTML / 复制各显示一行明确提示。缺失字段一个都不伪造，记录也照常画——拒画等于让决定消失。

## Verification

- **8/8 文件、169 条测试**（记录写时）：`api` 10、`artifacts` 17、`client` 94、`guidance` 3、
  `history` 14、`jobs` 9、`store` 15、`variant` 7。其中 partial 标记新增 4 条 client 合同测试
  （fold 带标记、record/气泡/复制、两种导出、总览），`history` 里原有的 detail-only 断言改为钉
  `partial: true`，完整结果钉「没有这个字段」。
- `pnpm run verify` 退出 0（测试全绿后是 `install shape ✓ 0.6.0`）；`pnpm run check` 退出 0。
- **phase 1 先红后绿**：先写合同断言，跑出红，再实现到绿。
- **phase 2b 的三条反向验证**：注入两处回归——`HISTORY_ROUTE` 改回 `/clarity/api/history`、
  `entriesOf` 改回 `record.time`——结果恰好 3 条红：route、restart、numbering（编号断言显示
  `r-root` 变 `#1`、`r-sub` 变 `#2`）。随后按字节还原，`sha256 e8de0692…59fa17` 与改动前一致，
  CRLF 仍为 0。合并优先级（log > history > stand-in）是一条独立的合同测试，不算在这三条里。
- **partial 的反向验证**：去掉 host fallback 的 `partial: true` → 2 条 `history` 测试红；
  去掉 client 的 `partial` 透传 → 恰好 4 条新 client 测试红。两处都按字节还原，
  `index.js`（partial 修复后）`sha256 a48c0c70…`、`client.js`（同批）`sha256 5d64849e…`，CRLF 仍为 0。
- **后续批次换了字节，合同绿色重新来过（invariant 6）。** 记录写完之后又落了 30s 卡顿的修复：
  `historyOf` 改用 `observeSession` 点读（`events` 是惰性 getter）、按 `cursor`/`revision`
  缓存 32 份折叠结果、abort 变成 `499 history-aborted`；浏览器侧加了 250ms 尾去抖、
  单飞与 ticket、卸载/换会话 abort。`index.js` 和 `client.js` 都变了，所以 169 那条只覆盖
  当时的字节。同一棵树现在是 **8/8 文件、184 条测试**（`api` 10、`artifacts` 17、
  `client` 101、`guidance` 3、`history` 17、`jobs` 9、`store` 17、`variant` 10），
  `pnpm run verify` 与 `pnpm run check` 退出 0。这一批没有自己的 round 记录。
- **真机：用户在 12-09 之后连用了几天，12-13 报「一切正常」。** 场景就是本节上面那条：
  根 tab 里出现子代理的轮、能回答、刷新之后它还在历史里且标明来源；原先偶发的 30s 卡顿
  没有再出现。字节从那之后没动过，所以这次日常使用盖住的就是上面那 184 条测试跑的同一棵树——
  **状态转 `tested`**。它不是一次 `clarity_test` 记录里的闸门，也没有留下读数：
  「不卡了」是体感，不是数字。

## Open work

- **真机闸门（已跑，不是记录）。** 用户在 12-09 之后连用了几天，12-13 报「一切正常」；
  场景是根会话里出现子代理开的 round、能回答、刷新后仍在历史里并显示「来自子代理」。
  没有 `clarity_test` 记录，也没有读数。
- **第 3 条落档仍是 proposed。** 把用户亲自做出的决定写进代码仓库的设计在
  [07-decision-archive.md](../../07-decision-archive.md)，状态是 `proposed`，没有实现。
- **reviewer 的三条未验证边界。** ① 两个 round 在**同一毫秒**打开时，按 `openedAt` 排序的稳定性
  没有测试钉住，`#N` 可能反转；② 每次 `roundFeed` 都会**全量重读**整段历史（所有会话、所有事件），
  开销没有读数——后续批次加了缓存与去抖，用户体感不再卡，但 25.9s→? 仍然没有人量过；
  ③ 路由的 50 个会话 / 每会话 2000 条事件截断在响应里**没有标记**，被截断的历史会被读成完整。
  三条都没有被真机碰到过，停在 `built`。
