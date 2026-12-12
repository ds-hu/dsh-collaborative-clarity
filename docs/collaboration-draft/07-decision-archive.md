# 07 — Decision archive: a commit-ready record for every settled round

**Status:** proposed — **not implemented**. No code in this repository writes an archive today; this
document is a design and a set of test points, not a description of behaviour.
**Depends on:** the settled result already produced by `clarity_round` / `clarity_test`, and the
round's `session` record (round 0036).
**Related:** [05-draft-integrity.md](05-draft-integrity.md), [06-implementation.md](06-implementation.md),
[OPEN-QUESTIONS Q10](OPEN-QUESTIONS.md#q10--does-a-decided-round-get-archived-into-the-repository).

## The gap

A decision made by the user survives in two places today: the session log, which the tab folds, and
the host's in-memory copy, which ends with the process. Neither is reviewable in a pull request. The
ledger records that a decision happened and what it was worth, but not the artifact the user actually
looked at, nor the comments they wrote on it.

That is fine while the log is the only reader. It stops being fine when the decision has to be
reviewed, cited after a restart, or carried to another machine: the repository then has the index
without the evidence.

## What the archive is

- **A commit-ready export of one user decision**, written when the round settles: the verdict, the
  chosen variant, every comment with its anchor, the note, the observation, the screenshot file names,
  and the bytes of the artifact version that was on screen.
- **Not a second history source.** The tab keeps reading the log through the same fold (invariant 7);
  the archive is never read by the tab, never served by `/clarity/api`, and never becomes the thing a
  reload depends on. Deleting the archive leaves history intact.
- **Not a replacement for the ledger.** `LEDGER.md` stays the human index of decisions and their
  claim state; `ledger.jsonl` inside the archive root is a machine index over the records.
- **Written to the repository, not committed.** The host writes files; committing them remains the
  user's or the agent's normal git workflow.

## When it is written

1. **On settle — the main path.** The host writes the record after the round's result is final and
   while the round is still in memory, so the session/lineage attribution is available. The decision
   is returned whether or not the write lands; a failed write is reported on the result as
   `record: { ok: false, code }` and never turns an accepted round into an error.
2. **`clarity_archive` — retry and completion.** A tool that retries a failed write, or completes a
   record whose screenshot copy failed. It takes a `roundId` only, looks the round up in the store,
   and refuses a caller whose session is not the round's own session. It cannot change a verdict, a
   selected variant, a comment, or a note.
3. **No tab write route.** The browser never writes a record. `/clarity/api` grows no archive route,
   no `POST`, and no path parameter; the archive is a host-side effect of settling, with the tool as
   its only manual entry point.

## Layout

```
<root>/
  <roundId>/
    record.json              # canonical: everything below is rebuilt from it
    record.md                # generated view, one page, links the shots
    annotations.jsonl        # generated view: one comment per line
    variants/
      variant-1.html         # the bytes that were on screen, by position
      variant-2.html
    shots/
      <sha256>.<ext>         # one file per screenshot, named by its content
  ledger.jsonl               # append-only index: one line per written record
```

- `record.json` is canonical. `record.md` and `annotations.jsonl` are **rebuildable views**: deleting
  them and regenerating from `record.json` must produce byte-identical files. They exist so a human
  can review the archive without a tool.
- `ledger.jsonl` is append-only. One JSON object per line: `{ id, kind, verdict, resultHash, path,
  writtenAt }`. A line is an index entry, not the record; a malformed tail line is skipped by readers.
- `<root>` comes from trusted configuration `records.dir`. A relative value resolves against
  `round.cwd`; an absolute value is honoured only from that configuration. No tool argument, request
  body, or round field can supply or override it.
- `variants/variant-N.html` is numbered by the order the model gave, not by the variant id, so a
  variant called `../a` cannot name a file. The record maps position → id.

## Path and write safety

- **Every path is derived**, never passed: `root` (configuration) + `round.id` (allowlist) + fixed
  file names. The only caller-supplied value is a `roundId`, and it is used to look up a round, not
  to build a path directly.
- **The id allowlist is stricter than the history route's**: `^[A-Za-z0-9._-]{1,200}$`, the literal
  `clarity-` prefix, no `.` or `..`, no colon, no separator. That refuses drive letters, UNC prefixes,
  and a Windows reserved device name (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) by
  construction; a name ending in a dot or a space is refused too.
- **Every resolved component must stay under `realpath(root)`**, and every component that already
  exists must not be a symbolic link or a reparse point. The final path is re-checked after
  resolution, not only before.
- **`createIfAbsent` + `contentHash`.** Files are opened with exclusive creation (`O_EXCL`) and
  written once; a file that already exists with the same `contentHash` is a no-op, and one with a
  different hash is a conflict, never an overwrite.
- **One lock per round.** `<roundId>/.lock` is created exclusively, records the writer and its time,
  and is removed in a `finally`. A bounded-age stale lock may be broken; a live lock times out into
  `record.ok: false`, not into a second writer.
- **Failures are values, not exceptions.** Codes are `record-path`, `record-locked`,
  `record-conflict`, `record-write`; the settle path returns the decision with `record.ok: false` and
  the code. Nothing in the archive path can abort a settle or change a verdict.

## `record.json`, draft

```json
{
  "schema": "clarity.record/1",
  "id": "clarity-mwuo4pgt-7ebf1c",
  "kind": "decision",
  "outcome": "settled",
  "verdict": "accept",
  "selected": "b",
  "time": { "openedAt": 1765200000000, "settledAt": 1765200060000 },
  "session": {
    "id": "child-1",
    "origin": "subagent",
    "parentSession": "root-1",
    "delegationDepth": 1,
    "lineage": ["root-1"]
  },
  "source": { "callId": "call-7", "resultHash": "sha256:…" },
  "question": "Which surface?",
  "variants": [
    {
      "id": "a",
      "label": "A",
      "recommendation": "",
      "cost": ["…"],
      "real": ["…"],
      "mocked": [],
      "omitted": [],
      "artifact": { "path": "variants/variant-1.html", "sha256": "…", "bytes": 20183 }
    }
  ],
  "comments": [{ "variantId": "b", "anchor": { "kind": "element", "selector": "…" }, "text": "…" }],
  "note": "…",
  "observed": "",
  "screenshots": [{ "path": "shots/<sha256>.png", "sha256": "…", "bytes": 48211 }],
  "archive": {
    "schema": 1,
    "writtenAt": 1765200061000,
    "by": "host",
    "contentHash": "sha256:…",
    "previous": null
  }
}
```

A test gate uses the same shape: `kind: "test"`, `question` is the candidate, `observed` and
`screenshots` are filled, and `variants` is empty. A cancelled round is archived with
`outcome: "cancelled"`, `verdict: null`, `selected: null`.

### Hash rules

| Field | Covers |
|---|---|
| `source.resultHash` | SHA-256 of the canonical JSON of the tool result the round settled with — the same bytes the fold reads |
| `variants[].artifact.sha256` | SHA-256 of the artifact bytes as they were on screen |
| `screenshots[].sha256` | SHA-256 of the screenshot bytes; it is also the file name |
| `archive.contentHash` | SHA-256 of the canonical JSON of the record **without** its `archive` block |
| dedup key | `(id, source.resultHash, artifact hashes)` — no single hash stands for the tuple |

Canonical JSON here means UTF-8, object keys sorted, no insignificant whitespace, arrays in the order
given. Hash values are written as `sha256:<hex>`; the file name under `shots/` is the bare hex.

## Deduplication, correction, and worktrees

- **The same settle written twice** has the same dedup key: the second write is a no-op and appends
  no second ledger line. Retrying a partial record (a screenshot copy that failed) fills the missing
  pieces only when the dedup key matches.
- **A different result for the same round id** is a `record-conflict`: the first archive stands and
  the write is refused. A correction is a new round, or an explicit `archive.previous` reference in
  a new record with the user's decision behind it — never a silent rewrite.
- **Two worktrees.** Each `round.cwd` resolves its own root unless `records.dir` is absolute and
  shared. Sharing one root means the same lock and the same dedup key, so one write wins and the
  other reports a conflict; separate roots mean two independent archives whose merge point is
  `ledger.jsonl`. Nothing merges them automatically.

## Relation to invariant 7

Invariant 7 says the transcript row is a projection of the log and the tab's history is that same
projection read back. The archive does not change that:

- no tab render reads a record; no route returns one; the history route still answers with events;
- the record would be derived from the same result the fold sees, and `source.callId` /
  `source.resultHash` make it attributable — a record that disagrees with history is a detectable
  finding, not a second opinion;
- removing `<root>` changes nothing about what the tab shows.

The record answers a different question from history: history says *what was decided and when*,
the archive says *what the user was looking at when they decided it*.

## Test points

At least these, as contract tests when the design is built:

1. A settled decision writes one directory and one ledger line; `record.json` parses and carries the
   verdict, selected variant, comments, note, and the result hash.
2. A settled test gate writes the same shape with `kind: "test"`, the observation, and one
   `shots/<sha256>.<ext>` per screenshot.
3. Path derivation refuses `..`, an absolute path, a drive letter, a UNC form, a reserved device
   name, a trailing dot, and a symlinked component; nothing is written outside `realpath(root)`.
4. The same round settled twice writes once: same content hash, one ledger line, no second directory.
5. A different result for the same round id is refused as `record-conflict`, and the first record is
   byte-identical afterwards.
6. An unwritable root returns the decision with `record.ok: false` and `record-write`; the verdict is
   unchanged and no partial `record.json` exists.
7. `clarity_archive` refuses another conversation, retries a failed write for the round's own
   session, and cannot change the verdict, selected variant, comments, or note.
8. `record.md` and `annotations.jsonl`, deleted and regenerated from `record.json`, are byte-identical;
   a malformed `ledger.jsonl` tail line is skipped without losing earlier entries.

## Failure modes

| What goes wrong | What the archive does |
|---|---|
| Disk full, permission denied, read-only worktree | `record.ok: false`, code `record-write`; the settle is unaffected |
| Two writers race on one round | One holds `.lock`; the other times out into `record-locked` |
| `record.json` written, ledger append lost | The index is rebuildable from the directories; the ledger is an index, not the truth |
| Torn tail line in `ledger.jsonl` | Readers skip the last unparseable line; earlier entries stand |
| A symlink swapped in after the check | The resolved path is re-checked and the write refused; the residual time-of-check/time-of-use window is accepted for a local single-user repository, and the archive never runs with elevated rights |
| Screenshots carry secrets | The archive copies only what the user attached; it never walks the workspace or invents evidence |

## Alignment with 05-draft-integrity.md

05 defines a tracked draft as: a file in the repository, a stable id and version, an explicit status,
a ledger link, never deleted. The design would meet the same five, with one field kept next door:

- a file in the repository, under a stable `<roundId>` directory;
- a version that is a content hash, cited by the record itself;
- an explicit status in the round record and LEDGER — the archive stores `outcome` and `verdict`,
  which are observations, not a claim state;
- one line in `ledger.jsonl`, and the existing LEDGER row untouched;
- append-only: superseded records stay, a correction is a new record.

It deliberately diverges from 05's proposed round layout in one place: 05 proposes `decision.md` and
`test.md` as the human documents, 07 proposes one canonical `record.json` plus rebuildable views.
The reason is that this record is machine-written on settle; a single canonical file is the only shape
that can be hashed, deduplicated, and rebuilt without a second parser. Whether that divergence is
accepted is an open decision below.

## Open decision for the user

- **Root.** `docs/collaboration/rounds` (05's product convention) or the existing
  `docs/collaboration-draft/rounds`? Recommendation: `docs/collaboration/rounds` via `records.dir`,
  leaving this draft directory as the design's own record — mixing machine-written archives into the
  draft would make the draft's rounds and the plugin's decisions share one root.
- **Implement now?** Recommendation: not before round 0036 has a real gate. The archive is a new
  write path with a filesystem safety surface; it deserves its own round, its own gate, and its own
  rejected alternatives.
- **Schema version.** Start at `clarity.record/1`; a reader refuses an unknown major, and a breaking
  field change is a new major, not a silent addition.

**This document is `proposed`, not `built`.** When someone implements it, the round that does so
writes its own record; this file does not become a claim of working behaviour by being edited.
