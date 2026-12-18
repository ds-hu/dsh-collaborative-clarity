# Changelog

## 0.7.0 — 2026-12-18

A subagent's round now reaches the user, and a settled round survives the conversation that opened
it.

- A round carries its opener's session and a root-first lineage. `GET /rounds?sessionId=` serves the
  requested conversation **and its subagent descendants**, so a subagent's open round appears in the
  delegating conversation's Clarity tab; `/decide` still names only the round id. A fork keeps a
  `parentSession` but no `origin`, so it ends the lineage instead of joining it.
- A subagent's `blocking: false` is held until the user answers and the result carries
  `downgraded: true`; no jobs service is needed for that path. The constraint is the job lifecycle,
  not capability: a job is cancelled when its owner is disposed, so a subagent's background round
  could lose its job with the subagent. A root conversation's `blocking: false` keeps the old
  job path unchanged.
- A fenced `GET /api/clarity.history` — registered through `ctx.connection.fetch.register`, outside
  `/clarity/api` — reads the persisted log of the conversation and its subagent descendants and
  answers with clarity `tool/call` and `tool/result` events only. `connection` and `sessionQuery`
  are optional; missing either means no route, not a broken plugin.
- A non-blocking round enters history: the host synthesizes the final `tool/result` its log never
  wrote, from the job's settlement, the collected `job_output`, or an inlined tool-jobs notice; a
  killed or detail-less job draws no final. A final rebuilt from the settlement's detail alone
  carries `partial: true`; the record, its transcript row, the overview and both exports say the
  selected variant and comments may be missing instead of drawing a bare verdict as a whole
  decision. The flag is the only field added — no `selected`, comment or note is invented.
- The tab folds the history route's answer through the same `decisionNode` definition the
  transcript uses (`historyFold`), merges **four** sources with the priority
  **log > history > stand-in**, numbers rounds by `openedAt` so settling never renumbers the strip,
  and marks a record from a subagent's session with `From a subagent`. The fetch is
  document-relative, lives in an effect rather than render, and a missing route or 404 falls back to
  an empty history.
- **Performance:** the history route reads one session with `sessionQuery.observeSession`
  (`projectionMode: 'none'`) instead of `readSession`. The old path listed the whole corpus and
  replayed the log for every session it answered — measured on this machine at 1.1–1.6s per
  persisted session over a 1226-session store, 25.9s for a 15-session conversation and 87–93s for
  40. The observation is a point read whose `events` is a lazy getter, so the fold is reused while
  its `cursor` and `revision` stand still (a 32-entry cache) and the log is never materialized for
  an unchanged cut; `readSession` remains only as the fallback for a harness without
  `observeSession`. The caller's signal now reaches `traceSession` and the observation, and an
  aborted request answers `499 history-aborted` instead of walking a tree whose reader has gone.
  In the tab the read runs on mount and on SSE `open` / `decided` / `tested` — never on `round` —
  behind a 250ms trailing debounce and a single in-flight read, and a pending first read shows
  `Reading round…` rather than an empty tab. Used in a real tab for several days after this landed:
  the stall did not return and the tab's history read normally. No number was taken, so this is
  tested by use rather than measured.
- **Breaking:** variants use `why` + `recommended`; the `recommendation` string is retired. Every
  variant carries its own `why` (one non-empty sentence, 1–1000 characters), `recommended` is a
  boolean, and exactly one variant must set it `true` — that variant is the round's recommendation.
  `clarity_round` refuses the retired `recommendation` field rather than dropping it, per the
  arguments-are-refused rule. Old session logs still render: a stored `recommendation` reads back as
  that variant's `why` with `recommended: true`, so the record, the transcript row and the tab's
  history draw it without a rewrite. The exports are unaffected — they name the chosen variant, not
  the advice.
- **A decision archive:** `clarity_round` and `clarity_test` take an optional `archive` directory.
  At settle the host appends one line to `<archive>/ledger.jsonl` — the round, the question it asked
  (`Real test: <candidate>` for a gate), the verdict, the chosen variant, the comments (each with the
  render hash it was written against), the artifact paths with the SHA-256 each file had when the
  round read it, screenshot paths, the opener's session, the cwd, both timestamps, and `sha256:` over
  the canonical JSON of the result the tool returned with the settle's own `archive` outcome removed
  (so a retried write hashes the same). The directory is validated inside the session's working
  directory before any round is published (`archive-outside`, `archive-missing`; an invalid or
  unknown argument is refused, never dropped), and an absent argument writes nothing and leaves no
  `archive` key on the result. The ledger directory and the working directory are kept off the round
  object, so neither reaches `/clarity/api` or the SSE stream. One line per settle: the same result
  written twice is `duplicate: true`, a different result for the same round is `archive-conflict`, a
  failed write is `archive: { ok: false, code: "archive-write" }` and never changes the user's
  verdict, a cancelled round writes nothing, a line over 8 KiB is truncated at a field boundary with
  `truncated: true`, and a torn tail is skipped. No route, no browser change: the ledger is written
  at settle and read by nothing in the plugin, so the transcript/history projection is untouched.
  Eight real settlements in another project wrote eight lines between 12-13 and 12-14 — comments
  with DOM anchors, artifacts with their hashes, both verdicts, one round left open overnight — so
  the write path is tested by use; those eight lines came from the build before `question` and the
  comment render hash were added, and `screenshots` has never held a real path, so both are
  contract-tested only.
- **Compatibility:** verified on Node.js 24.24 with DSH 0.3.0-rc.4 after both were upgraded — the
  plugin loads, the tab reads history, and rounds settle as before.
- Tests: nine files, **199 tests**, green at this commit (`pnpm verify`, `pnpm check`).

## 0.6.0 — 2026-11-25

The tab remembers what was decided. Round 0030 made a conversation's history a projection of its
session log — the same fold that draws the transcript's decision bubble — instead of a second store,
and the panel's state collapsed from five reconciling pieces into one cursor.

- A settled round stays in the tab as a **record**: the question and its context, each variant's
  recommendation, cost and fidelity as they were given, what was chosen, every comment with its
  anchor, the note — and, for a test gate, the observation and the screenshot file names. No
  artifact: the log never held the HTML, so each variant names its file instead.
- Which round is on screen is the tab's own navigation (`navigation.params.roundId`; absent means
  the latest). A tab with history and nothing waiting shows the last decision instead of
  "No round is open".
- `sent`, `knownRound` and the settled-round fallback are gone. Deciding in the tab turns the round
  into its record at once, from the round and the result in hand; the host's copy of a just-settled
  round stands in only until the log lands, and the log wins a duplicate.
- A change in the chat re-reads the snapshot and never reaches the host — only an SSE event does.
- The slot hands the tab a **resolver**, not a snapshot: the chat binding lands a tick after the
  body mounts, and a value captured once left the tab empty forever. Fixed after the first real
  gate (`clarity-test-mwu9kjv0-9bae6a`) showed the empty state; the resolver is asked again on
  every render, with a bounded retry (250ms × 8) while it is missing.
- The fold (`decisionNode`) now carries `roundId`, `selected`, `context` and the advice as given, so
  the bubble and the tab read one definition of a record. The transcript bubble itself is unchanged.
- Not yet: a control to walk back through the history (the next round), cancelled and non-blocking
  rounds (they draw no row, by invariant 7), and rounds older than the chat's loaded window.
- See `docs/collaboration-draft/rounds/0030-history-source`.

The tab can walk its own history. Rounds 0031–0035 turned the record into a surface: a numbered
strip over the round, and an overview at its end.

- A **strip** of every round in the conversation, numbered in the order they happened (`#1` the
  oldest), whoever is waiting first and then the newest settled. A cell is the round's own question,
  truncated — never a summary — and a waiting one says 「等待中」/`Waiting` in words, not only in a
  colour. Clicking a cell moves the tab's cursor to that round.
- **「总览 N」 pinned at the strip's right end** opens the overview: every round with its verdict,
  the variant it chose, every comment with its anchor on its own line above the words, and the note —
  plus **Copy Markdown** and **Download HTML**, the download being one self-contained document,
  escaping everything it carries.
- `decisionNode` now also keeps the round id, the chosen variant, the context and the advice as it
  was given, so a record reads back without a second store.
- Review fixes after the pass: a remembered "not bound yet" made the retry a no-op, so a miss is no
  longer cached; a cancelled round no longer leaves a stand-in that vanished on reload; the strip's
  dot follows the verdict (revise and blocked are not green); a record keeps its own bottom padding;
  and a strip cell stays a button for assistive tech.
- See `docs/collaboration-draft/rounds/0035-history-ui`.

## 0.5.0 — 2026-11-19

The verdict bar stops having a right answer. Round 0029 rebuilt it as one frame: accept, revise and
reject are three degrees of one choice, and in a test gate pass and fail are two equal pieces of
evidence — so nothing in it is filled any more.

- `Accept B` / `Revise B` / `Reject A&B` share one hairline frame and differ only in ink — accept
  heaviest, revise plain, reject in the error colour. `Pass` / `Fail` are the same frame, same weight.
  `Cancel this round` / `Cancel this test` are not answers and sit outside it, with the weight of a link.
- Nothing in either bar is filled: `data-tone="primary"` no longer appears on a verb, because a filled
  verb tells the eye which answer is correct — and in a verification gate that reads as "passing is
  expected".
- The stuck padding on the left of Accept and Pass is gone. Its cause was a 9px spinner box that sat
  there at rest (`visibility: hidden`) so a send could not change the bar's width; the box, the
  spinner, the sheen over the button and the `gap` that measured it are all deleted. The pressed verb
  now says it is working in its own letters: a band of lighter ink sweeps the label
  (`background-clip: text`), 1.4s a pass, and nothing is added to the row — with
  `prefers-reduced-motion: reduce` it settles into a still, dimmed word.
- A cell names its variant by id, not by the variant's label: a label can be a sentence, and a third of
  the bar cannot hold one.
- See `docs/collaboration-draft/rounds/0029-verb-hierarchy`.

The panel moves. Round 0028 settled the law: a new round rises into place once, and every other
animation is a reply to something you did — a hover, a press, a comment you just added.

- The whole motion law lives in one stylesheet injected once (`client.js`, `#clarity-motion`): 90 /
  150 / 240ms on a single curve, with `prefers-reduced-motion: reduce` collapsing all three to 1ms and
  turning the entrance off. It is a stylesheet and not inline styles because `:hover`,
  `:focus-visible`, `::after` and `@keyframes` cannot be expressed in a style object — and because the
  selected card's ring, lift and header tint should not be able to drift from the card that draws them.
- The decision bar pins to the bottom of the pane (`position: sticky`), so accepting no longer depends
  on how much advice a variant carries. A scroll root with no bar keeps its own bottom padding.
- The variant a comment belongs to is an A/B chip instead of a dropdown, the comments heading counts
  its rows, and an empty list draws no paragraph about being empty: the annotation bar and the composer
  already say how a comment starts. `comments.empty` is gone from both dictionaries.
- The bar reports the verb you pressed and only that one — pressing Revise no longer makes Accept spin —
  and the test gate's verbs behave the same way. Full opacity and a progress cursor said "working" where
  the disabled style would have said "unavailable". (The spinner that used to carry that message is gone
  as of the bar above.)
- Two defects the first pass shipped are fixed, both found by review. The busy button's exemption
  from the disabled greying was a stylesheet rule that an inline declaration outranked, so it is said
  inline now; and the variant card's focus ring could not paint at all, because the card carried its
  own `outline: none` — a keyboard user had no focus indicator on the panel's primary control. Every
  class and keyframe in the injected sheet is now namespaced `clarity-*` and scoped under
  `.clarity-scope`, and the sheet is refcounted so a hot reload cannot take it away from the instance
  that is still using it.
- A second review found four more, all fixed: a text field's focus border could never darken (the inline
  `border` shorthand outranked the rule), a reused `#clarity-motion` node kept the previous bundle's
  rules after a hot reload, and the "keeps its width" claim above was false until the label stopped
  being replaced.
- See `docs/collaboration-draft/rounds/0028-motion-law`.

Published to npm as `@ds-hu/dsh-collaborative-clarity@0.5.0`.

## 0.4.0 — 2026-11-08

`clarity_test` takes a **prepared** build and an optional **command to run** instead of a "cold
build" — and the tab no longer owns a process at all. This is a breaking schema change twice over:
`coldBuild` became `prepared`, and `warmStart` became `runThis`.

- `prepared: { command, exitCode, builtAt }`; a non-zero exit refuses the round.
- `runThis: string` replaces `warmStart`, and is **text**: the tab shows it with a copy button and
  never executes it. Whoever starts the app — the agent as a background job, or the user in their
  own terminal — ends it.
- `POST /clarity/api/test/start`, `POST /test/cancel` and `GET /test/output` are gone, with the
  running state, **Stop**, the output pane, and `round.start`. Nothing is spawned, so leaving the
  conversation and coming back cannot desync a phase: there is no phase.
- Why: `ctx.shell` returns a handle with no pid, so the process tree cannot be swept, and a
  measured Windows run left a sandboxed descendant serving its port after **Stop** and after the
  verdict. A tab that cannot stop what it started must not start it — see
  `docs/collaboration-draft/rounds/0010-withdraw-process-management`.
- A test round opened by an older host (no `prepared` record) stays testable: the bar says so and
  the trigger opens the observation.
- The docs no longer ask the agent to remove caches: a clean environment is reached by building in a
  scratch checkout, and the clean-machine claim belongs to CI.
- **Docs.** The README is a short page in both languages: three ways vibe coding goes wrong, why the
  round shape works, then `clarity_round` and `clarity_test` by name, with a screenshot of the tab
  above the fold. The mechanisms a contributor needs moved to the new `AGENTS.md`, and
  `README.zh-CN.md` is its own copy rather than a translation. See
  `docs/collaboration-draft/rounds/0011-readme`.
- A comment typed into the composer but never added now travels with the decision instead of being
  dropped. The box clears only after the request lands, so a failed send keeps the text.
- The action row says what it acts on: `Revise B` names the selected variant, `Reject A&B` names
  both, and `Cancel` is now `Decide later`. See `docs/collaboration-draft/rounds/0012-unsent-comment`.
- The panel speaks the GUI's language. Every user-visible string now lives in one `MESSAGES` table
  (`en` and `zh`, identical key sets), registered as the `collaborativeClarity` namespace through
  `ctx.locale`, so Settings → General switches the tab without a reload. A composition without the
  locale service keeps the English table. See `docs/collaboration-draft/rounds/0013-ui-chinese`.
- A visual review of the Chinese panel then rewrote most of it: 「推荐：」 and 「代价：」 end in a
  colon and the foreclosures and fidelity notes are one line each, the anchored notes are
  「批注」, the reject and revise buttons read 「都不要」 and 「继续修改 A」, and the last button
  says 「取消这一轮」 because that is what it does. See
  `docs/collaboration-draft/rounds/0014-naming`.
- The anchor labels follow the GUI language too. `Whole variant`, `Element · …`, `Line 3` and
  `Lines 12–14` were the last English literals on a render path — they leaked into the comment rows
  and the 「正在批注」 line of a Chinese panel — and now come from `anchor.*` keys.
- The test gate ends one way: **Pass**, **Fail**, or **Cancel this test** — cancelling closes the
  round without a verdict, and the prepared build and command stay on screen while you observe. A
  test round's title is its kind rather than `Real test: <candidate>`, and the fidelity map under
  each variant is three aligned rows instead of one dotted line. See
  `docs/collaboration-draft/rounds/0015-test-gate-fixes`.
- **The advice belongs to the variant, not to the round.** `variants[].recommendation` (whichever
  variant carries it is the recommendation; exactly one must) and `variants[].cost` replace
  `round.recommendation` and `round.foreclosures`, which are now **refused** rather than ignored.
  A card reads 产物 → 推荐/代价 → 真实/模拟/省略, and the round-level cost block is gone. Breaking
  for any caller still sending the old fields. See
  `docs/collaboration-draft/rounds/0016-recommendation-place`.
- **An added comment can be rewritten where it sits.** 「编辑」 turns that row's own text into an
  input with 保存 / 取消; the anchor, the variant and the place in the list all survive, an empty
  save is refused instead of deleting the comment, and an edit typed but not saved travels with the
  decision the same way an unsent comment does. See
  `docs/collaboration-draft/rounds/0017-edit-added-comments`.
- **A draft survives leaving the tab, and a reload.** What you typed — comments, the unsent text, the
  selected variant, the note, even an open edit — now lives one level above the panel and in this
  tab's `sessionStorage`, so switching sidebar tabs or reloading the page no longer wipes it. It is
  dropped once its decision is sent, and it dies with the tab: a draft belongs to the round it was
  written for. See `docs/collaboration-draft/rounds/0020-draft-storage`.
- **A decision now leaves a row in the transcript.** After a round is decided, the conversation shows
  a right-aligned bubble: the decision sentence, `Accepted` / `Asked for changes` / `Turned it down`
  with the variant it chose, every comment with its anchor, and the note — plus a copy action. It is
  projected from the recorded tool call and its result, the same seam `ask_user_question` uses for its
  answered batches, so it survives a reload and a second browser, and it stays visible when the
  process group collapses. A cancelled round, a `blocking: false` round and a failed call draw
  nothing, and the tool row stays where it was. See
  `docs/collaboration-draft/rounds/0021-decision-bubble`.
- **A real test leaves a row too.** `clarity_test` now has the same transcript row: the candidate
  you tested, `Passed` / `Failed` / `Blocked`, the observation you wrote in the gate, and one line
  of screenshot file names — each name a link that opens that image in the right Sidebar
  (the tool row shows the paths as JSON text, not as pictures). A cancelled gate, an errored call
  and a verdict this row cannot word draw nothing. See
  `docs/collaboration-draft/rounds/0025-shots-one-line`.
- **A test gate passes without a written observation.** `pass` and `cancel` were impossible to submit
  from the panel: it always sent `observed: ''`, and the route validated that field *before* its own
  exemption, so both answered `400 observed must be a non-empty string` — and `fail` was told the same
  wrong thing. The route now reads an empty or whitespace-only string as "no observation", and the
  panel leaves the field out entirely when the box is blank. `fail` and `blocked` still refuse a blank
  one, with their own message. See `docs/collaboration-draft/rounds/0026-observation-optional`.

Published to npm as `@ds-hu/dsh-collaborative-clarity@0.4.0`.

## 0.3.2 — 2026-10-31

Markdown artifacts are parsed by `markdown-it` instead of a local subset, so a table now reaches
the panel as a table. Published to npm as `@ds-hu/dsh-collaborative-clarity@0.3.2`.

- GFM tables render with their alignment, and a cell's inline syntax (`code`, bold, links)
  behaves as it does everywhere else. A row without its `--- | ---` delimiter line is still
  prose, and an escaped `\|` stays inside its cell.
- The rest of CommonMark/GFM arrives with it: nested lists, setext headings, strikethrough, and
  bare URLs as links — all of which used to leak through as literal text.
- The security shape is unchanged: raw HTML stays escaped (`html: false`), a
  `javascript:`/`vbscript:`/`file:` destination never reaches an `href`, and an image becomes a
  link to its source rather than a fetch from the sandboxed document.
- The hand-written block parser is gone; `artifacts.js` keeps only the document wrappers. The
  package now has one runtime dependency, `markdown-it` (pure JavaScript), and the publish
  workflow installs it before running the tests.

## 0.3.1 — 2026-10-31

A round waiting in a conversation you left is no longer lost when you come back. Published to
npm as `@ds-hu/dsh-collaborative-clarity@0.3.1`.

- The Clarity tab no longer depends on the tab's navigation `params` or a `localStorage`
  pointer. It asks the host for the conversation's open round on every mount, and re-reads
  the whole open set on every SSE reconnect, so a reload, a layout switch, a second window,
  or a guide-opened tab all resolve to the same round.
- Any `decided`/`tested` event used to delete every `clarity.lastRound.*` key, which wiped the
  pointer for conversations that had nothing to do with the answer. The pointer is gone; the
  host is the source of truth.
- Opening a conversation whose round is still waiting now opens that round's tab. Previously
  only a round that arrived while its conversation was already on screen opened anything, so
  background rounds only ever showed a dot.
- The tab type is one tab per conversation (`multiple: false`) instead of one tab per round,
  so a restored tab cannot stay pinned to an older round id.
- Aborting a tool call now closes its round and broadcasts `decided`. Before, the round stayed
  `open` forever: still listed by `/rounds`, still dotted in the session row, answerable by a
  browser whose tool call had already returned.

## 0.3.0 — 2026-10-30

A round no longer has to hold the turn, and a test gate can show its evidence rather than
describe it. Published to npm as `@ds-hu/dsh-collaborative-clarity@0.3.0`.

- `clarity_round` accepts `blocking: false`: the round is registered in `ctx.jobs` and the call
  returns `{ status: "pending", roundId, jobId, recommendation }` immediately. The user's
  decision settles that job, so the completion notice wakes the agent and `job_output` returns
  the decision JSON; `job_kill` cancels the round. Blocking stays the default, and several
  non-blocking rounds may be open at once.
- `clarity_test` accepts up to four screenshots by picker, drop, or paste. The chosen one is
  shown large with a filmstrip; files are written to `.clarity/screenshots/<roundId>/` and
  returned as `{ path, bytes }` so the agent can open one with `read_image`. Paste reads both
  `clipboardData.files` and file items, and drop stops propagation so the harness's
  document-level drop target does not also attach the file to the chat composer.
- The comment composer is a two-line textarea: Enter writes a new line, Ctrl/Cmd+Enter adds the
  comment, and comments render with their line breaks.
- Guidance asks for one blocking pseudocode round before a non-trivial implementation, and says
  when a UI round may be non-blocking and resolved with the recommendation instead of waiting.

## 0.2.0 — 2026-10-30

The package is the repository root. What the harness loads sits beside `package.json`
instead of inside `plugin/`, so the repository installs by name:

```powershell
dsh plugin --profile web add link:D:/Projects/dsh-collaborative-clarity
dsh plugin --profile web add github:ds-hu/dsh-collaborative-clarity
```

- Moved `index.js`, `client.js`, `artifacts.js`, `cordis.patch.yml`, `icon.svg` and
  `locale/` to the root; `plugin/test/` became `tests/`.
- Added `scripts/run-tests.mjs` and `pnpm test`: every test file runs, and one red file no
  longer hides the rest.
- Added `./package.json` to `exports`, so the Plugins panel reads the manifest's `icon`
  instead of falling back to the `<package>/icon` resource.
- Dropped the duplicate `plugin/LICENSE` (byte-identical to the root one) and folded
  `plugin/README.md` into the root README.
- No build step and no dependencies: there is no `prepare` script, so a GitHub install needs
  no `allowBuilds` approval.

**Upgrading from 0.1.0:** the installed link points at `…/plugin`, which no longer exists.
Remove and re-add the plugin; the Loader row id and the browser bundle id are unchanged.

## 0.1.0 — 2026-10-29

First installable version, verified in a real round.

- `clarity_round`: one decision, one or two variants, a named recommendation, at least one
  stated foreclosure; blocks until the user chooses, comments, revises, rejects, or cancels.
- `clarity_test`: a real-test gate with a cold-build record and a 3–7 step scenario; only a
  human-run pass marks a feature tested.
- Variants are files, not inline HTML, rendered by extension: document, prose, or numbered
  source with line anchors.
- The `Clarity` tab in the right sidebar, element / quote / line-range annotations, and a
  runtime `pendingInteraction` dot on the session row while a round waits.
- `clarity:guidance`, an always-on system section at order 2950, states the timing rule.
