# AGENTS.md

For an agent or a contributor working **on** this plugin. The
[README](README.md) is for someone deciding whether to install it; this file is the mechanism,
the rules that must not drift, and the loop for changing them.

## Layout

| Path | What it is |
| --- | --- |
| [index.js](index.js) | Host half: the two tools, the round store, `/clarity/api`, the fenced history route, the wait, the guidance section |
| [client.js](client.js) | Browser half: the `Clarity` tab, the artifact iframe and its bridge, the session-row mark, the decision row in the transcript, the history fold |
| [artifacts.js](artifacts.js) | Renders a variant file by extension: document, prose, or numbered source |
| [cordis.patch.yml](cordis.patch.yml) | The one Loader row this package contributes |
| [locale/](locale/) | Plugins-panel title and description |
| [tests/](tests/) | Nine files, one per surface — [ledger.test.mjs](tests/ledger.test.mjs) guards the decision ledger; [history.test.mjs](tests/history.test.mjs) guards the fenced history route; [scripts/run-tests.mjs](scripts/run-tests.mjs) runs them all |
| [docs/collaboration-draft/](docs/collaboration-draft/) | The design, the vocabulary, the ledger, and every round record |

There is no build step. `index.js`, `client.js` and `artifacts.js` are the shipped files.

## Two halves, two lifetimes

The host half runs in the DSH process. The browser half is a classic script loaded through
`window.__ModuleLoader__.load({ id, factory })`; it is not bundled and not imported.

- **A change to `client.js` hot-reloads.** Reload the page if the bundle looks stale.
- **A change to `index.js` needs a restart of the DSH web process.** Until then the old code
  answers, and a route probe is the only honest way to know which one you are talking to.

## Invariants

These are guarded by tests. If a change makes one of them false, the test is the finding, not
the obstacle.

1. **The tab owns no process.** There is no route that starts, reads, or stops one, and no
   `start` field on a round. `tests/api.test.mjs` asserts `/test/start`, `/test/cancel` and
   `/test/output` stay `404`; `tests/store.test.mjs` asserts `warmStart` is a hard error;
   `tests/client.test.mjs` asserts an old record draws no process control. Why: `ctx.shell`
   returns a handle with no pid, so the tree cannot be swept, and a measured Windows run left a
   sandboxed descendant serving its port after **Stop**. A tab that cannot stop what it started
   must not start it — see [round 0010](docs/collaboration-draft/rounds/0010-withdraw-process-management/round.md).
2. **A variant is a file, and the file is the record.** The round stores the path it read, so an
   artifact can be edited and reopened without being resent. Nothing about a variant lives only
   in the round document.
3. **Nothing inside an artifact makes a network request.** The iframe is sandboxed without
   same-origin; the bridge is injected into `srcDoc` and speaks to the panel by `postMessage`;
   the panel checks `event.source`; the host validates every anchor before the model sees it.
   Markdown is parsed with `html: false`, and an image becomes a link to its source.
4. **`/clarity/api` sits outside the auth fence.** That is why the browser half can call it at
   all. Never add a route there that takes a filesystem path, spawns anything, or answers about
   a conversation the caller is not in. It may serve the **open-round summaries** of the requested
   conversation and its subagent descendants, because the root tab is where a child's waiting
   round is answered. Settled records and history do not travel that way: they are read through
   the fenced `/api/clarity.history`, which carries events rather than record content, and
   `/clarity/api` grows no history route, no record body, and no file path.
5. **Arguments are refused, not dropped.** The registry hands arguments over unvalidated;
   `refuseUnknown` is where the schema is enforced. A retired field must fail loudly, not be
   ignored — that is how `warmStart` and `coldBuild` were removed.
6. **A claim may not exceed its evidence.** `proposed`, `agreed`, `built`, `prepared`, `tested`,
   `verified`. Only a human-run real test promotes a change to `tested`; the vocabulary is
   normative in [CONTEXT.md](docs/collaboration-draft/CONTEXT.md). **A pass covers the bytes the gate
   ran on**: change the code afterwards and it is `built` again, and a record cites a hash together
   with its subject ("`client.js` after that batch"), never as "the file".
7. **The transcript row is a projection, not a store.** `decisionNode` derives it from the recorded
   `tool/call` and `tool/result`; it never reads the plugin store and never answers a request. Each
   kind words only its own verbs — `accept` / `revise` / `reject` for a `clarity_round`,
   `pass` / `fail` / `blocked` for a `clarity_test` — and anything else (cancelled, pending, errored,
   unreadable, or the other kind's verb) draws no row and leaves the tool row where it was. A
   screenshot is a file name with its path in the title, opened through the chat's `openFile`; the
   row never builds a URL or a filesystem read of its own. The tab's history is this same
   projection read back in two places: `recordsFromChat` over the session's chat snapshot, and
   `historyFold` over the fenced history route's answer — the conversation's persisted log plus its
   subagent descendants' — folding the same `tool/call` and `tool/result` events through the same
   definition. A settled round is never stored a second time in order to be browsed. `mergeRecords`
   keeps one record per round with the priority **log > history > stand-in**: the host's copy of a
   round it has just settled stands in only until either read lands. The transcript registration is
   unchanged, and a non-blocking decision still draws no transcript row; it reaches history as the
   final `tool/result` the host synthesizes under the same call id, so the same fold draws it. A
   final the host can only rebuild from the settlement's detail carries `partial: true`; the record
   and both exports say what is missing instead of reading an incomplete verdict as a whole
   decision. A bridge that stands in for the log must reuse the fold's **selection rule**, not only
   its shape: a stand-in for a cancelled round looked right for one session, then vanished on
   reload and shifted every `#N` after it (round 0035's review). Records are ordered by `openedAt` —
   the time the round's `tool/call` happened, not when it settled — so a round keeps its strip
   number when it settles and a subagent's early round is not renumbered behind a later root one.
   `tests/client.test.mjs` folds events through the definition and asserts both halves; removing
   either verb list reddens it.

## The host half

- **Tools.** `clarity_round` (one decision, one or two variant files, every variant's own `why` and
  exactly one `recommended: true`; what a variant gives up is carried by its `cost` and `omitted`
  rows, not by a round-level field) and `clarity_test` (candidate, the
  prepared build, an optional command to copy, a 3–7 step scenario). Both take an optional `archive`
  directory. Both block by default; in the root conversation `blocking: false` registers the round
  with `ctx.jobs` and returns
  `{ status: "pending", roundId, jobId, recommendation }`. Without `@deepseek-ai/dsh-tool-jobs` in
  the profile, `ctx.jobs` is absent and a non-blocking request there is refused before any round is
  published. A **subagent's** `blocking: false` does not take that path: no job is registered, the
  call is held to the user's answer like a blocking one, the result carries `downgraded: true`, and
  no jobs service is needed. Not because a subagent could not own a job — it can — but because a
  job is cancelled when its owner is disposed, and a subagent disposed before the user answers
  would cancel the waiting round's job with it.
- **Routes.** `GET /rounds`, `GET /round`, `POST /decide`, `POST /test`, `GET /events` (SSE),
  `GET /health`. Everything is under `API_PREFIX = '/clarity/api'`; the router slices that prefix
  and dispatches on the remainder. A round is created by the tool, never by the browser, so there
  is no write route that publishes one. A second route sits outside that prefix and outside that
  fence: `GET /api/clarity.history`, registered through `ctx.connection.fetch.register` with
  `methods: ['GET']` (owner Peer only). It injects `connection` and `sessionQuery` as optional
  services, and a composition missing either simply has no history route — the rest of the plugin
  is unaffected. It takes a `sessionId`, never a path, and answers with clarity events, never with
  a record or a file name. Each session is read through `sessionQuery.observeSession`
  (`projectionMode: 'none'`) — a point read whose `events` is a lazy getter — and the fold is cached
  under that cut's `cursor` and `revision` (32 entries), so an unchanged cut answers without
  materializing the log or refolding it; `readSession` survives only as the fallback for a harness
  without `observeSession`. The caller's signal reaches `traceSession` and the observation, and an
  aborted request answers `499 history-aborted` instead of walking a tree nobody will read.
- **The store.** Rounds are keyed by the session ID the tools already carry, and each round also
  carries the opener's `session` record — `id`, `parentSession`, `origin`, `delegationDepth`, and a
  root-first `lineage` for a subagent. The Map never evicts — but `GET /rounds` serves only the
  `open` ones, and `GET /rounds?sessionId=` serves the open rounds of the requested conversation
  **and its subagent descendants**: a round belongs to its own session and to every ancestor in its
  lineage. `POST /decide` still names only the round id, because the tab the user answers from may
  be the root one. A settled round stays in memory as the host's copy, reachable through
  `GET /round?id=` until the process ends; it is not the record. The browser keeps no round id of
  its own: which round is on screen is the tab's own navigation (`navigation.params.roundId`;
  absent means the latest), settled rounds are read from the session log — and, since round 0036,
  from the fenced history route too (invariant 7) — and the host's copy is asked for once only when
  the cursor names a round neither read has landed yet.
- **The ledger.** `clarity_round` and `clarity_test` take an optional `archive` directory, validated
  against the session's working directory before any round is published (`archive-outside`,
  `archive-missing`). The ledger directory and the working directory are kept in a store-side table:
  neither is carried on the round or on `/clarity/api`. Both settle paths meet at the store's one
  `settle`: the tab's `POST /decide`/`POST /test` and the job that collects a non-blocking round
  resolve through it, and the job is only that waiter's collector, so one line is appended to
  `<archive>/ledger.jsonl` there — the schema, id, kind, outcome, question, verdict, selected, note,
  observed, comments (with the render hash each was written against), artifact paths with the
  SHA-256 each file had when the round read it, screenshot paths, session, cwd, both timestamps, the
  hash of the canonical result (everything the tool returned except the archive outcome), and
  `partial`, which is `false` for every real settle because the whole result is in hand. The tail
  (at most 256 KiB) is read before one `O_APPEND` write: the same result is `duplicate`, a
  different one for the same id is `archive-conflict`, a failed write is a value on the result
  (`archive-write`) and never an exception, a cancelled round writes nothing, and a line over 8 KiB
  is truncated at a field boundary with `truncated: true`. Nothing in the plugin reads the ledger
  back, so invariant 7 is untouched and deleting it changes nothing the tab shows.
- **The prompt section.** `clarity:guidance` at order `2950`, inside the tool-section region. It
  carries the rules and not the mechanism: when to open a round, when the evidence is a test gate,
  and that prose derived from a draft is re-read and reconciled with the repository's other
  descriptions. The mechanism lives in the tool description. It is registered
  through `ctx.get('systemPrompt')` rather than an inject requirement, so a composition without
  the prompt service keeps the tools and loses only the section.

## The browser half

- **Registration.** `TAB_ID = 'dsh-collaborative-clarity'`, registered under
  `sidebar.right.pane.tab` (and `.title`), one tab per conversation, with a guide entry.
- **History.** The tab's history is the fold, read back. The slot hands the body a **resolver** —
  `history: () => historySourceFor(sessionId)`, over `uiConversation.binding(sessionId).target('chat')`,
  `null` where the composition has no chat — and `RoundPanel` calls it on every render, because the
  binding lands after the body mounts (the first real gate caught exactly that: a snapshot captured
  once left the tab empty). A **hit** is cached and a **miss is not** — a remembered miss made every
  retry reopen the same "not yet" answer — and while it resolves to `null` the panel re-arms a
  bounded 250ms × 8 and then shows an honest empty tab. Every render is derived from **four sources**
  into one cursor: the host's open rounds, the log's records, the history route's records, and the
  host's stand-ins. `mergeRecords` keeps one record per round with the priority
  **log > history > stand-in**. The history route is fetched by the browser itself,
  document-relative (`api/clarity.history?sessionId=…` with no leading slash), never through the
  `connection` service; a missing route, a 404 or a malformed body falls back to an empty history
  instead of an error, and any other failure costs the history, not the panel. That read lives in
  an effect keyed by the session — never in render, which would fire once per keystroke in the
  compose box. It runs at once on mount, and afterwards only when `historyFeed` fires — SSE `open`,
  `decided` and `tested`, **never** `round`, because a round opening writes nothing to the log;
  those triggers are a 250ms trailing debounce behind one in-flight read (a burst is one read, a
  trigger during it is remembered once, and only the newest answer may paint), and unmount or a
  session change aborts the request. While the first read is pending the tab says
  `Reading round…` rather than claiming no round is open; only an answered, genuinely empty history
  reaches the empty state. `sent`, `knownRound` and the "nothing open,
  go back for the old one" branch are gone; a decision sent from the tab turns the round into its
  record from the round and the result already in hand, with no second fetch. A change in the chat
  re-reads the snapshot and never reaches the network — only an SSE event does (`roundFeed`). A
  record from a subagent's session carries `fromSubagent: session.origin === 'subagent'` and says so
  in its header; a non-blocking round's final `tool/result` is synthesized by the host and handed to
  the same `historyFold`. A fallback final carries `partial: true` when only the settlement's
  verdict survived, and every surface that reads the record says so rather than drawing the bare
  verdict as a whole decision. The cursor moves when a round opens, and when a strip cell is pressed —
  see the next bullet.
- **The strip and the overview.** `Strip` draws every round of the conversation above the round on
  screen: numbered chronologically over the merged records and the host's open rounds together
  (`entriesOf`), each placed by `openedAt` so settling never renumbers it, waiting first then newest
  settled (`stripOrder`), each cell the round's own question truncated by `cellLabel` — a summary
  written here would be a second description to drift. A cell calls the `navigate` prop, which is
  `openRound`, so the cursor stays the tab's navigation. 「总览」 is pinned outside the scrolling
  strip and switches `view` to `Overview`: the same rounds with verdicts, chosen variants, comments
  and notes, plus `markdownOf` (clipboard) and `reportHtmlOf` (a self-contained download that
  escapes everything). Nothing in the overview stores anything: it is the same projection, read at
  a different scale.
- **Attention.** While a round waits, the session row gets a runtime `pendingInteraction` of
  kind `question`, which is what draws the shared warning dot and the trailing `Answer` label.
  It is not a custom pill.
- **Language.** Every user-visible string lives in the `MESSAGES` table at the top of
  `client.js` — `en` and `zh` with identical key sets, which a test enforces. `apply` registers
  the `collaborativeClarity` namespace through `ctx.locale` when that service is present and
  rebinds `t`; without it, `t` reads the English table, so the plugin still runs on an older
  harness. Add copy to both tables; never inline a literal in a render function.
- **Annotation.** Click an element (or an ancestor with `data-anchor` / `data-clarity-anchor`),
  drag-select text, or click a line in a `<pre>`. A range needs **Annotate** again and a
  Shift-click on the second line. After a click the target keeps a 2px outline and annotation
  turns off, so the artifact is released for normal clicking.
- **Motion.** One stylesheet, injected once under `#clarity-motion` and refcounted so a hot reload's
  overlapping instances never take it away from the live one; `apply` installs it, and a host without a
  `document` is skipped. Every selector is prefixed and every rule but `.clarity-scope` itself is scoped
  under it, keyframes included — the sheet reaches the whole page. `.clarity-scope` on the scroll root
  carries three duration tokens (90 / 150 / 240ms) and one curve; the classes carry what an inline style
  object cannot — `:hover`, `:focus-visible`, `::after`, `@keyframes`. The entrance is
  `.clarity-arrival > *`, and the root's `key` is the round id, so it plays once per round and never on a
  re-render. **An inline declaration beats any selector**, so anything a state must beat is said inline
  or with `!important`, and a state that *is* inline (the disabled greying) is exempted inline too: the
  selected card's ring lives in the sheet (its border rule is `!important`), the card carries no inline
  `outline` (it would kill the focus ring and the browser's), and a working button is styled inline
  because it is also `disabled`. Only the verb you pressed says it is working (`pending === verdict`,
  never one shared boolean — that made Accept spin for a Revise), and it says it in its own letters: a
  band of lighter ink travels through the label (`background-clip: text`), so nothing is added beside
  the text and no send can change the bar's width. The sheet's *content* is rewritten on every `apply`,
  so a hot-reloaded bundle never serves the previous bundle's rules. `data-tone="primary"` marks a
  filled primary button so the hover knows which one it is, and the wash is an inset shadow so it
  lands whatever the fill is.
  `prefers-reduced-motion: reduce` collapses the tokens to 1ms and turns every animation off except the
  label's: that one keeps saying "working" as a still, dimmed word. The law itself is round 0028's:
  **a new round arrives with motion; everything else moves because you did something.**
- **The verdict bar is one frame.** In a round and in a test gate the verbs answer the same question, so
  they share one hairline frame (`.clarity-seg`) and differ only in ink — accept/pass heaviest, revise
  plain, reject/fail in the error colour. Nothing in the bar is filled, because a filled verb tells the
  eye which answer is correct, and in a verification gate that reads as "passing is expected". Leaving
  (`Cancel this round`, `Cancel this test`) is not an answer: it sits outside the frame with the weight
  of a link. A cell names its object by the variant id, never by the variant's label — a label can be a
  sentence, and a third of the bar cannot hold one. See
  [round 0029](docs/collaboration-draft/rounds/0029-verb-hierarchy/round.md).
- **The decision row.** `decisionNode` is a `ConversationNodeDefinition` registered through
  `ctx.uiConversation.events.register` — the seam `ask_user_question` uses for its answered
  batches — and `DecisionBubble` occupies the keyed `conversation.chat.node` slot under
  `key: 'clarity-decision'`. `groupTree: 'turn'` keeps the row outside whole-Turn folding. The
  bubble is the chat's own `UserMessageBubble` when the host has it and our box when it does not,
  so a missing primitive costs the styling, never the row. Both mounts are optional: without
  `uiConversation` or the slot, the tab is unaffected. A decided round and a settled real test
  both draw a row (the test one carries its observation and one line of screenshot file names);
  `blocking: false` decisions and PTC (`tool/ptc-dispatch`) calls draw none. See
  [round 0021](docs/collaboration-draft/rounds/0021-decision-bubble/round.md) and
  [round 0025](docs/collaboration-draft/rounds/0025-shots-one-line/round.md).

## Tests and the loop

```powershell
pnpm test       # node scripts/run-tests.mjs
pnpm verify     # the same, then scripts/verify-package.mjs
pnpm check      # node --check on the three shipped files
```

Each test file runs in its own Node process with inherited stdio. `node --test` is avoided
because this sandbox denies the child process it spawns. Client tests run `client.js` in a `vm`
with fake React runtimes rather than a DOM. Nine files cover nine surfaces; today's green run is
**199 tests, 9/9 files** — a count, not a promise, so read the run rather than this sentence.

A contract test that guards a rule should be shown to fail against the violation it guards, and
the violation reverted byte-exact.

Before you go on after a tooled edit, read `git diff --stat`: a diff that rewrites every line is a
line-ending change, not a change (the shipped files are LF; `tests/client.test.mjs` is CRLF). After
a feature, grep for the old claim's words — `cannot`, `not yet`, `one at a time` — instead of
trusting that every document was updated; one was missed until review.

## Release

A release is a tag push, not a local publish. `.github/workflows/publish.yml` runs on `v*`,
refuses a tag that disagrees with `package.json`, runs the tests, and publishes with OIDC
trusted publishing — the repository stores no npm token. Bump `package.json`, move the
`Unreleased` section of [CHANGELOG.md](CHANGELOG.md) under the new version, then push the tag.

## Where the decisions live

Every round that changed this plugin has a record under
[docs/collaboration-draft/rounds/](docs/collaboration-draft/rounds/): the decision, the variants,
the fidelity map, the outcome, and the verification. [LEDGER.md](docs/collaboration-draft/LEDGER.md)
indexes them and carries the state of each claim. Rejected variants and superseded rounds stay —
a decision without its alternative is folklore.

The latest is [round 0037](docs/collaboration-draft/rounds/0037-decision-archive/round.md): a
settled round leaves one machine-written line in a ledger the agent names, and the full archive it
replaced stays on disk as that round's rejected variant.

Open work is not tracked in this file. A gap that a decision produced is written down in that
decision's round record — what is built but not yet tested, what a rejected variant would have cost,
what a document is still waiting for.
