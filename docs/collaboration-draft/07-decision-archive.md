# 07 — Decision archive: one line per settled round

**Status:** `tested` for the write path — eight real settlements in another project, written by the
build before `question` and the comment render hash were added; those two fields are contract-tested
only.
**Decided:** 2026-12-13, in conversation: a **thin index**, written to a directory the **agent
names**. The round that posed the choice was cancelled in the tab, and the answer came in chat;
[round 0037](rounds/0037-decision-archive/round.md) is the record of that.
**Supersedes:** the full archive — a `<roundId>/` directory, a canonical `record.json`, copied
artifact bytes, screenshots named by their hash. That design is kept as
[variant A](rounds/0037-decision-archive/variant-a.md), because a rejected variant is the only
thing that tells a later reader what the copy would have bought.
**Related:** [05-draft-integrity.md](05-draft-integrity.md), [06-implementation.md](06-implementation.md),
[OPEN-QUESTIONS Q10](OPEN-QUESTIONS.md#q10--does-a-decided-round-get-archived-into-the-repository).

## The gap

A decision the user made survives in two places: the session log, which the tab folds
(invariant 7), and the round record the agent writes by hand. Neither is reviewable in a pull
request — the log is not in the repository, and the record is prose written after the fact, which
may or may not mention what the tab actually sent.

`ledger.jsonl` is the smallest thing that closes that: one machine-written line per settled round,
committed with the pull request the decision was made for. It is not the evidence, it is the
receipt — this round, this verdict, this variant, these files, at this time, in this tree.

## What it is

- **One line, appended.** At settle the host appends one JSON object to `<dir>/ledger.jsonl`.
- **`<dir>` is an argument**, passed by the agent on `clarity_round` / `clarity_test`. Without it,
  nothing is written, and no other file or directory is created anywhere.
- **It copies nothing.** The artifact is still the file the round read (invariant 2); a screenshot
  is still a file name with its path. The line carries paths and content hashes, never bytes.
- **It is not a history source.** No route serves it, no render reads it, and deleting it changes
  nothing the tab shows.
- **It does not replace `LEDGER.md`.** That file is the curated index and carries each claim's
  state; a ledger line carries no claim state at all. A line means *this round settled*, never
  *this change is tested*.
- **It does not commit.** The host writes a file; committing it remains the normal git workflow.

## What one line carries

```json
{"schema":"clarity.ledger/1","id":"clarity-mwuo4pgt-7ebf1c","kind":"decision","outcome":"decided",
 "question":"Which rail should hold the archive line?",
 "verdict":"accept","selected":"b","note":"…","observed":"",
 "comments":[{"variant":"b","anchor":{"kind":"text","quote":"…"},"artifactHash":"…","text":"…"}],
 "artifacts":[{"position":1,"path":"docs/rounds/a.html","sha256":"sha256:…"},
              {"position":2,"path":"docs/rounds/b.html","sha256":"sha256:…"}],
 "screenshots":[],
 "session":{"id":"child-1","origin":"subagent","parentSession":"root-1"},
 "cwd":"D:\\Projects\\widget","openedAt":"2026-12-09T12:00:00.000Z",
 "decidedAt":"2026-12-09T12:01:00.000Z","resultHash":"sha256:…","partial":false}
```

| Field | Why it is there | What it cannot answer |
|---|---|---|
| `schema` | A reader refuses an unknown major instead of guessing | — |
| `id` | The round, and the only key to the log line it came from | — |
| `kind` | `decision` or `test` — the two verbs are not the same claim | — |
| `question` | What was asked: the round's decision sentence, or `Real test: <candidate>` for a gate | Why the user answered as they did |
| `verdict` | What the user actually pressed | Why they pressed it |
| `selected` | The chosen variant; `null` on a reject, a cancel, or a test | — |
| `note`, `observed` | The user's own words, verbatim | Whether they thought about it |
| `comments` | What they said about *which* part of *which* variant, and the `artifactHash` of the render they were looking at | Anything after the round closed |
| `artifacts` | The files on screen, and the hash the round took when it read them (never a fresh hash at settle) | The bytes, once the file is edited |
| `screenshots` | Paths only; the host copies nothing | An image, once the file is deleted |
| `session` | Opener, its origin, its parent — a subagent's decision is attributable | The whole delegation tree |
| `cwd` | Which worktree this happened in | Which branch |
| `openedAt`, `decidedAt` | Ordering and duration | — |
| `resultHash` | SHA-256 of the canonical JSON of the result the tool returned, with the settle's own `archive` outcome removed before hashing (see below) | Anything the result did not carry |
| `partial` | A final rebuilt from the settlement's detail rather than the full result; today's settles are complete, so this is `false` | — |

The artifact hash is the one the round took when it read the file — wiring it up is one pass over
bytes that are already in hand, not a second read at settle. So an artifact edited between the round
opening and its settlement is still described by what the user saw, and the mismatch is the reader's
finding, never a silent repair by the writer.

A test gate uses the same line: `kind: "test"`, `question` is `Real test: <candidate>`, `observed` is
filled, `artifacts` is empty, `screenshots` holds the paths the user attached. A **cancelled** round
writes nothing: a cancel is not a decision, and the log already has it.

`resultHash` is what makes the line checkable: a log entry that no longer hashes to it is a
detectable disagreement, not a second opinion. It hashes the result the tool returned *without* the
`archive` outcome the settle added to that same object — `archive` describes the write, and differs
between a first write and a duplicate retry (`ok:true` versus `duplicate:true`), so including it
would make every retry a false conflict. Canonical JSON means UTF-8, object keys sorted, no
insignificant whitespace; hashes are written `sha256:<hex>`.

## The argument

`archive: "docs/collaboration/decisions"` — a string on both tools, the directory the ledger lives
in. Rules, enforced in `archiveDirectoryOf` before any round is published (`refuseUnknown` only
refuses a key the schema does not declare):

- a non-empty string of at most 400 characters, no NUL and no control character;
- resolved against the session's working directory, never against the process's cwd;
- after `realpath`, the result and the ledger file must still be under that working directory
  (`archive-outside`) — a `..`, an absolute path outside it, a drive letter or a UNC prefix never
  survives this, so it does not need its own rule;
- it must already be a directory (`archive-missing`). The host creates **no** directory: an agent
  that wants a new one creates it, the same way it creates any other file it writes.

## When it is written

1. **On settle, before the tool answers.** `POST /decide` and `POST /test` have the round and the
   result in hand; the line is composed there and the result carries `archive: { ok: true }`.
   A failure is a value — `archive: { ok: false, code }` — and never turns an accepted round into
   an error.
2. **A non-blocking settle writes the same line.** Both settle paths meet at the store's single
   `settle`: the tab's `POST /decide` / `POST /test` and the job that collects a non-blocking round
   resolve through it, and the job is only that waiter's collector. The line's `resultHash` covers
   the result the settle produced.
3. **A real settle is complete, so `partial` is `false` on the wire.** The field is kept so that a
   settle which ever had to rebuild its final from the settlement's detail — the way history reads
   a job whose result was never collected — cannot read as a complete decision, and must mark
   itself instead.
4. **No tab write route.** `/clarity/api` gains no route, no `POST`, and no path parameter; the
   browser never writes a line.

## Dedup, retry, and concurrency

A round settles once: its id is generated when the round opens, and both `decide` and `test`
require an open round, so the duplicate branch exists to guard a host bug or a hand-written line,
not a normal retry path.

- The same settle written twice appends **one** line: an existing line with the same `id` and the
  same `resultHash` is a duplicate (`archive: { ok: true, duplicate: true }`), not an error.
- A second, *different* result for the same `id` is `archive-conflict` and appends nothing. A round
  settles once; a different verdict for one id is a bug to report, not a correction to write.
- The check reads the tail of the file (at most 256 KiB) and parses backwards; an unparseable line
  is skipped, so a torn tail costs one entry, not the file.
- Two processes may append concurrently — two DSH instances, two worktrees sharing one directory.
  There is **no lock**: one `O_APPEND` write of one line, and a torn line is detectable and skipped
  by the same backwards parse. A line longer than 8 KiB is truncated at a field boundary with
  `truncated: true`, so interleaving stays improbable.

## Path and write safety

- **No derived directory.** Unlike the full archive, there is no `<roundId>/` component, so no id
  allowlist, no `createIfAbsent`, no per-round lock. The only file touched is
  `<realpath(dir)>/ledger.jsonl`.
- **The round never supplies a path.** `archive` comes from the tool arguments; the artifact paths
  in the line are the ones the round already validated and the user already saw.
- **A failed write leaves nothing.** The line is built as one string and appended in one call; a
  throw before the write leaves the file untouched. Codes: `archive-outside`, `archive-missing`,
  `archive-write`, `archive-conflict`.

## Relation to invariant 7

Invariant 7 says the transcript row is a projection of the log and the tab's history is that
projection read back. The ledger changes none of it: it is written, never read by the plugin; it
duplicates no record; `resultHash` makes it attributable to the result the fold sees, once the
write's own `archive` outcome is set aside; and deleting `<dir>` changes nothing the tab shows. The
ledger answers a different question from history — history says *what was decided and when*, the
ledger says *which files were on screen, with which hashes, in which worktree*.

## Test points

1. One settle writes one line, with `id`, `kind`, `question`, `verdict`, `selected`, the comments
   (render hash included), the artifact paths and hashes, the session record and `resultHash`; the
   file ends with a newline.
2. No `archive` argument writes no file, creates no directory, and the result carries no `archive`
   key at all — an absent argument is not an empty one.
3. `archive` values that must be refused: an absolute path outside the working directory, `..`, a
   drive letter, a UNC prefix, a non-string, a 401-character string, a directory that does not
   exist. Each is refused before the round is published, and the refusal names the field.
4. The same settle twice appends one line and reports `duplicate: true`.
5. A different `resultHash` for the same `id` appends nothing and reports `archive-conflict`; the
   file is byte-identical afterwards.
6. An unwritable directory returns the verdict with `archive: { ok: false, code: "archive-write" }`,
   and no partial line exists.
7. A cancelled round writes no line.
8. A subagent's non-blocking settle writes `session.origin: "subagent"`; a final rebuilt from the
   settlement's detail — not reachable from today's settle paths — writes `partial: true`.
9. A torn last line is skipped, and every earlier line still parses.

## Failure modes

| What goes wrong | What happens |
|---|---|
| Disk full, read-only worktree, permission denied | `archive.ok: false`, code `archive-write`; the settle is unaffected, the decision still reaches the user |
| The artifact was edited after the round | The line's hash no longer matches the file; a reader sees the drift, and nothing restores the old bytes |
| The artifact was deleted | The line points at nothing; that is the honest state, and the reason the hash is there |
| `ledger.jsonl` edited by hand | The next write appends; a hand-edited line is not repaired, and a duplicate `id` with a different hash is a conflict at the *next* settle of that id only |
| Two worktrees, one directory | Both append; `cwd` tells them apart; ordering is by `decidedAt`, not by file order |
| Screenshots in a temp directory | The path is recorded; the file is the user's to keep — the host never copies it |

## Alignment with 05-draft-integrity.md

05 asks a tracked draft to be: a file in the repository, a stable id and version, an explicit
status, a ledger link, and never deleted. The ledger meets the parts that apply to a *decision* —
a file in the repository, an id per round, a hash per artifact version, one line per decision — and
deliberately does not carry a claim state: the state of the change is `LEDGER.md`'s business, and
`outcome`/`verdict` are observations, not claims.

## Open questions this design still carries

- **A line per round is a line per round.** 500 rounds is a 500-line file; whether it wants
  rotating, or one file per directory, is a question for the day it is large — not before.
- **`comments` verbatim** can be long. The 8 KiB cap and `truncated: true` are the compromise; a
  round whose comments exceed it loses the tail of the record, and says so.
- **`cwd` is absolute**, so the line is machine-specific. It is also the only field that tells two
  worktrees apart; a relative-to-repository value would need the repository root, which the plugin
  does not know.

## Verification

Contract side: `pnpm verify` and `pnpm check` ran green on the change that built this — **9/9 test
files, 199 tests**, with `tests/ledger.test.mjs` (15 tests) covering the nine test points above plus
the question on both kinds of line, the artifact hash taken at open, the render hash on a comment,
the 8 KiB truncation, a directory link that resolves outside the working directory, and a regression
guard that no published round carries the ledger directory or the working directory. Four guards were
proved by breaking them and watching exactly the expected tests red — the post-`realpath` containment
check (the link test), the `resultHash` comparison (the conflict test), the `question` and
comment-render fields (their field tests), and the paths kept off the round (the SSE/API guard) —
then restored byte-exact (SHA-256 of `index.js` unchanged).

Real side: eight settlements in `D:\Projects\NextTHUxk` (archive `docs/clarity`) wrote eight lines
between 2026-12-13T05:34Z and 2026-12-14T03:58Z — real comments with DOM anchors, artifacts with
their hashes, both verdicts, and an `openedAt`/`decidedAt` pair that spans from 36 seconds to nine
hours because one round stayed open overnight. That is the write path, exercised by use rather than
by a staged scenario.

Two gaps remain, and they are named rather than glossed: those eight lines were written by the build
**before** `question` and `comments[].artifactHash` were added, so those two fields are covered by
contract tests only — one more settle would close it; and a real `clarity_test` with attached
screenshots has never settled, so `screenshots` has only ever held synthetic paths. Two processes
appending concurrently is likewise tested only against synthetic files.

**This document is `tested` for what the eight lines show and `built` for the rest.** The line it
describes is written by use; only that scope is claimed.
