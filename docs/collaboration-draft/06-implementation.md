# 06 — Implementation

**Status:** prototype · 2026-10-29
**Package:** [package root](../../package.json) · `@ds-hu/dsh-collaborative-clarity@0.2.0`
**Repository:** [ds-hu/dsh-collaborative-clarity](https://github.com/ds-hu/dsh-collaborative-clarity) · Apache-2.0
**Verified:** one decision round accepted, one real-test gate passed (third attempt),
anchors captured in a contract test and a browser harness
**Not yet:** preset-level `ask_user_question` removal, anchor reconciliation across
versions, command-running test trigger, a human pass on the anchor round

This document records what exists in the repository, what was actually observed, and
what remains a gap. It is written after the build, not as a promise before it.

## What was built

A two-half DSH plugin with no build step and no runtime dependencies outside the
harness:

| Half | File | What it does |
|---|---|---|
| Host | [index.js](../../index.js) | Registers `clarity_round` and `clarity_test`, keeps rounds in memory, serves `/clarity/api`, waits on a promise, and resolves it from the browser's submit |
| Client | [client.js](../../client.js) | Registers the `clarity` tab type, its body and chip, the session-row pending dot, and one SSE connection; renders the round and posts decisions |
| Bundle | [package.json](../../package.json), [cordis.patch.yml](../../cordis.patch.yml) | `dsh.bundle.patch` + `dsh.client` declaration; one Loader row |
| Metadata | [icon.svg](../../icon.svg), [locale/en.json](../../locale/en.json) | Plugin Manager title, description, and icon |

Since 0.2.0 the package **is** the repository root (round 0007), so `index.js` and
`client.js` sit beside `package.json` rather than inside `plugin/`; the paths below are
the current ones.

The host imports nothing from `@deepseek-ai/*`; it uses `ctx.tools` and `ctx.webServer`
directly. The client imports only `react` from the browser module table. That avoids the
duplicate-module problem a `link:` install would create if the plugin pulled its own copy
of a harness package.

Since 0.3.0 a round can also be a job: in the root conversation `blocking: false` registers it in
`ctx.jobs` — read through `ctx.get`, so a profile without the jobs service refuses that request
instead of publishing a round nobody could collect — and returns a job id instead of waiting. A
subagent's `blocking: false` does not take that path: it is held for the answer and its result
carries `downgraded: true`, because the job would be cancelled when the subagent is disposed
([round 0036](rounds/0036-subagent-round-history/round.md)). The gate gained the matching surface,
screenshots, in [round 0008](rounds/0008-test-screenshots/round.md).

## The flow

```
clarity_round / clarity_test
        │
        ▼
  RoundStore.open(round)
        │  SSE /clarity/api/events
        ▼
  client opens the Clarity tab
        │
        ▼
  user chooses / comments / tests
        │  POST /clarity/api/decide or /test
        ▼
  RoundStore.settle → the tool call returns
```

The model is blocked on the tool promise; there is no polling and no token cost while
waiting. If the tool call is aborted, the waiter resolves `{status:"cancelled"}`.

## Prepared build

This package has no build step: `index.js` and `client.js` are shipped as written. The prepared
build is therefore a load check, not a compile — the host entry is actually imported, so a missing
export fails, and the client half is syntax-checked:

```powershell
node --check index.js && node --check client.js && node scripts/verify-package.mjs
```

Run from the repository root on 2026-10-29 at 23:08 +08:00, exit 0. The contract tests are a
separate gate: a suite that passes is not a build, and counting it here would collapse two of the
three gates into one.

There is no command to run for this package: it is a plugin, the browser reload serves the change,
and there is no server to boot. The tab therefore shows no `runThis` line for its own test rounds —
it would only be a command the user already has.

## What was verified

### Contract checks

| Check | Command | Result |
|---|---|---|
| Host store and tool bodies | `node tests/store.test.mjs` | 9 passed |
| Client facade, bridge injection, anchor labels, test gate | `node tests/client.test.mjs` | 12 passed |
| HTTP routes, anchor validation, error shapes | `node tests/api.test.mjs` | 7 passed |
| Markdown and source rendering | `node tests/artifacts.test.mjs` | 17 passed |
| Variant normalisation | `node tests/variant.test.mjs` | 7 passed |
| Guidance section and non-blocking jobs | `node tests/guidance.test.mjs`, `node tests/jobs.test.mjs` | 3 + 7 passed |
| Syntax | `node --check index.js`, `node --check client.js` | passed |

`node --test` cannot run in this sandbox (it spawns a child process and dies with
`spawn EPERM`), so the tests are plain `node <file>` runs with the built-in `node:test`
harness.

### Live checks

- The bundle is installed in the web profile as
  `@ds-hu/dsh-collaborative-clarity: link:D:/Projects/dsh-collaborative-clarity`.
- The Loader row `include:collaborative-clarity` is `active`.
- `Tool.listTools` returns `clarity_round` and `clarity_test` with their schemas.
- `Slots.listSubTree` shows the body under `sidebar.right.pane.tab`, the chip under
  `sidebar.right.pane.tab.title`, and `clarity-pending` under
  `sidebar.session.row.leading`.
- `GET /clarity/api/health` returns `200 {"ok":true}`.
- **Round 0001** (`clarity-mvtlhcdo-c26616`) was accepted through the sidebar:
  `{"status":"decided","verdict":"accept","selected":"a"}`. The decision is tracked in
  [rounds/0001-tab-variant-budget](rounds/0001-tab-variant-budget/round.md).
- **Real test 1** failed on the attention indicator: the bottom-right pill was rejected.
- **Real test 2** failed: the session row showed no dot while the tool waited.
- **Real test 3** passed with "Good!" after the plugin registered a runtime
  `pendingInteraction` of kind `question` and the row showed the shared warning dot and
  the trailing `Answer` label. The record is
  [rounds/0002-session-attention/test.md](rounds/0002-session-attention/test.md).

The third test is the one that matters: it is a human observation of the running plugin,
not a green contract test.

## The attention indicator

The first implementation added a bottom-right `Round waiting` pill. The user rejected it:
the mark belongs on the session row, visible while multitasking.

The final implementation does two things:

1. **Publishes a pending interaction** through `ctx.uiSession.registerPendingInteraction`
   with `kind: "question"`. The workspace row then renders the shared warning dot and
   replaces the trailing time with `Answer`; this works even while the row is otherwise
   busy.
2. **Registers a leading-cell occupant** under `sidebar.session.row.leading` that shows a
   yellow dot when a round for that session is pending. The seat only mounts when the
   row's primary status is idle, so it never competes with the shared warning dot.

No bottom-right pill remains.

## Anchors

A comment can now point at a location instead of only at a variant. The four kinds match
[03 §Annotation](03-surface.md#annotation):

```ts
type Anchor =
  | { kind: "element"; selector: string; text?: string }
  | { kind: "text"; quote: string; prefix?: string; suffix?: string }
  | { kind: "line"; path: string; start: number; end: number }
  | { kind: "variant" }
```

The client injects a bridge into each `srcDoc` before the iframe loads. The iframe is
sandboxed with `allow-scripts` and no same-origin, so the bridge cannot read the parent and
the parent cannot read the iframe. They use `postMessage`:

- parent → iframe: `{ __clarity: true, type: "mode", enabled }`
- iframe → parent: `{ __clarity: true, type: "anchor", variantId, anchor }`
- parent → iframe: `{ __clarity: true, type: "focus", anchor }` to flash a comment's spot

The parent accepts a message only when `event.source` is the iframe it rendered for that
variant. It does not trust `event.origin`: a sandboxed iframe has an opaque origin, so the
source comparison is the identity check.

The host validates every anchor before it reaches the model. An element needs a non-empty
`selector`; text needs a non-empty `quote`; a line needs a `path` and `start <= end`; a
variant has no fields beyond `kind`. Unknown fields are refused, so a malformed anchor is a
`400` rather than a silent drop. Each comment also carries an 8-hex `artifactHash` computed
from the variant HTML.

### What the browser harness proved

A generated harness embedded the **exact** `clarityBridge` source extracted from
`client.js`, opened it in Chromium through the Playwright MCP, and logged the messages:

| Action | Message |
|---|---|
| Click `<button data-anchor="save">` | `{kind:"element", selector:"[data-anchor=\"save\"]", text:"Save"}` |
| Drag-select the intro | `{kind:"text", quote:"Press Continue to go on.", prefix:"", suffix:""}` |
| Click line 1, Shift-click line 2 | `{kind:"line", path:"src/retry.ts", start:10, end:11}` |

The same harness then checked the toggle contract: the first click emitted the anchor, the
parent's toggle read `Annotate`, the button kept `outline: 2px solid rgb(245, 158, 11)`, and
the artifact did **not** receive the click. The second click, with annotation off, added no
message and ran the artifact's own `onclick` (`window.clicked === 1`).

The harness is generated, not committed; the generator is the `clarity-bridge` markers in
`client.js` plus the same `withBridge` used by the panel. The unit test asserts that the
injection adds the config and bridge scripts and that the labels stay stable.

### The blank page after Add

The first real attempt selected an element and then pressed **Add**; the whole page went
blank with React error #62 ("The `style` prop expects a mapping from style properties to
values, not a string"). The cause was a shadowed name:

```js
const commentVariant = { ... }                  // the style object at module scope
const [commentVariant, setCommentVariant] = ... // the state string inside DecisionView
```

The comment row passed the state string as `style`. The state is now
`commentVariantId`; the style object keeps its name. The regression test
`adding a comment never passes a string style to a host element` renders `DecisionView`
through a small hook runtime, types a comment, presses Add, and fails on any non-object
`style` prop. The test failed on the old code and passes now.

What this does **not** prove: the parent panel's message handler, the composer, and the
`/decide` round-trip in the actual DSH page. Those need the human gate in
[rounds/0003-anchors](rounds/0003-anchors/round.md).

## What is not built

These are gaps against the specification, not hidden features:

- **The strip walks the conversation's history.** The round on screen is the one the tab's
  navigation names, else the newest open one; a strip above it lists every round, numbered in the
  order they happened and with whoever is waiting in front, and each cell moves the cursor there
  ([rounds 0031–0035](rounds/0035-history-ui/round.md)). Settled rounds are read from the session
  log ([round 0030](rounds/0030-history-source/round.md)) and, since
  [round 0036](rounds/0036-subagent-round-history/round.md), from the fenced `/api/clarity.history`
  route over the conversation and its subagent descendants. A decision on an older *open* round still
  reaches the agent only when it collects that job.
- **`ask_user_question` is not hidden.** The plugin adds tools; it does not compose a
  preset that removes the old one. The tool descriptions tell the agent not to use it for
  a round, but the composition does not enforce that. Closing this needs a preset (or a
  scoped restriction) that swaps the two.
- **Anchors are captured but not reconciled.** A revised variant is a new artifact, so an
  anchor from the previous version is not re-found, not shown as orphaned, and does not
  block accept. The reconciliation order in [03](03-surface.md#annotation) is still a
  target. `annotations.jsonl` is also not written automatically; the anchors live in the
  decision result.
- **The line anchor is click, not gutter drag.** It needs a `<pre>` in the artifact (with
  optional `data-path` and `data-line-start`); a UI-only artifact has no line anchor.
- **The text anchor needs a drag.** A plain click on text becomes an element anchor, which
  is deliberate: a click should not silently become a one-word quote.
- **The test trigger runs nothing.** The agent runs the prepared build first and passes it to
  `clarity_test`, plus an optional `runThis` command. The tab shows both as text; the user runs
  the command, and the verdict is recorded from what they saw. There is no process to start, stop,
  or read, and therefore no elevation path, no sandbox policy to resolve, and no phase to resume.
- **The prepared build is evidence, not a gate.** `clarity_test` refuses a non-zero exit; it cannot
  prove the command ran. The record is honest because the agent must name a command the user could
  re-run.
- **Why the tab owns no process.** Round 0009 let the tab start the app through `ctx.shell`. Two
  measurements killed it: the handle exposes no pid, so the tree cannot be swept, and on Windows the
  seam's kill left the descendants of a sandboxed command serving their port after a `Stop` and after
  the verdict. The plugin would have had to either spawn unconfined (an escalation the user cannot
  see) or promise a stop it could not deliver. It hands over the command instead — see
  [round 0010](./rounds/0010-withdraw-process-management/round.md).
- **Rounds are in-memory.** A restart loses open rounds. The decision remains in the
  session log and the tracked round folder, but the live tab cannot survive a restart.
- **Host changes need a restart.** Client changes hot-reload. The anchor schema was added
  to `index.js` after the installed host started, so the current process validates
  comments with the old schema and drops `anchor` and `artifactHash` from the result. The
  client will show the controls after a browser reload, but the round-trip is only complete
  after the DSH web process is restarted.
- **Single-user, single-browser.** There is no multi-user presence or assignment.

## Install and remove

The package is the repository root, so the CLI installs it by path or by name. The
Plugins panel is a convenience, not the only door:

```powershell
dsh plugin --profile web add link:D:/Projects/dsh-collaborative-clarity
dsh plugin --profile web add github:ds-hu/dsh-collaborative-clarity
dsh plugin --profile web remove @ds-hu/dsh-collaborative-clarity
```

The profile contains the link and the bundle in `dsh.profile.bundles`. Host changes need a
restart; the client half hot-reloads.

## Tests

```powershell
node scripts/run-tests.mjs     # every tests/*.test.mjs, one process each
node scripts/verify-package.mjs # the installed shape: exports, files, icon, locale
```

## Next

1. Add a grilling preset that hides `ask_user_question` and exposes `clarity_round` /
   `clarity_test`, so the agent cannot take the prose path.
2. Reconcile anchors when a variant is revised: exact selector/quote/line, then same text or
   prefix/suffix, then fuzzy, then show the anchor as orphaned. A blocking orphan must stop
   accept instead of disappearing.
3. Write `annotations.jsonl` next to the round's tracked artifacts, append-only, and cite the
   annotation ids in the decision record.
4. Write `test.md` from the verdict, and decide where the command to run lives once the tab no
   longer owns a process.
5. Persist round manifests and decisions to `docs/collaboration/rounds/` automatically.
6. Re-test the session-row dot in a second workspace and while another agent is running.
