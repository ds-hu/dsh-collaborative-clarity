/**
 * The decision ledger: one machine-written line per settled round.
 *
 * `07-decision-archive.md` is the contract. The ledger is written by the host at
 * settle and read by nobody in the plugin — these tests are the only reader,
 * which is why every assertion opens the file itself.
 *
 * Every test works in its own real temporary directory inside the repository's
 * `.tmp/`, never in `os.tmpdir()`: the ledger's whole job is to be written next
 * to a worktree, and the sandbox's writable area is this repository.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { decisionTool, registerApi, RoundStore, testTool } from '../index.js'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const TMP = join(REPO, '.tmp')

/** Run one body inside its own throwaway project directory under `.tmp/`. */
async function withProject(body) {
  await mkdir(TMP, { recursive: true })
  const root = await mkdtemp(join(TMP, 'clarity-ledger-'))
  try {
    await body(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

/** A context whose only conversation works in one directory. */
function ctxFor(cwd) {
  return {
    get: (name) => (name === 'sessions' ? { get: () => ({ header: { cwd } }) } : undefined),
  }
}

/** A tool execution face with one conversation. */
function execFor(sessionId = 'session-1') {
  return { agent: { id: sessionId }, signal: new AbortController().signal }
}

/** A subagent execution face: the live header is what classifies it. */
function subagentExec(id, parentSession = 'root-1') {
  const run = execFor(id)
  run.agent.session = { header: { id, parentSession, origin: 'subagent', delegationDepth: 1 } }
  return run
}

/** Write the two artifact files a decision round shows. */
async function writeVariants(root) {
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'docs', 'a.html'), '<!doctype html><h1>Variant A</h1>', 'utf8')
  await writeFile(join(root, 'docs', 'b.html'), '<!doctype html><h1>Variant B</h1>', 'utf8')
}

/** One valid decision argument set, optionally naming a ledger directory. */
function decisionArgs(archive) {
  const args = {
    decision: 'Which rail should hold the archive line?',
    context: 'One line either way.',
    variants: [
      { id: 'a', label: 'A', path: 'docs/a.html', why: 'It is the smaller change.', recommended: true, cost: ['B is lost.'] },
      { id: 'b', label: 'B', path: 'docs/b.html', why: 'It carries more of the record.', recommended: false },
    ],
  }
  if (archive !== undefined) args.archive = archive
  return args
}

/** One valid real-test argument set, optionally naming a ledger directory. */
function testArgs(archive) {
  const args = {
    candidate: 'dirty:abc123',
    prepared: { command: 'pnpm build', exitCode: 0, builtAt: '2026-12-13T00:00:00.000Z' },
    runThis: 'node demo/serve.mjs',
    scenario: {
      preconditions: ['the tab is open'],
      steps: ['press the verb'],
      expected: ['one line appears'],
      failureSignature: 'no file appears',
      rollback: 'delete the ledger',
    },
  }
  if (archive !== undefined) args.archive = archive
  return args
}

/** Wait for the round the tool is about to open, since artifacts may be read from disk. */
async function firstRound(store) {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const round = store.openRounds()[0]
    if (round) return round
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('the tool opened no round')
}

/** The SHA-256 a ledger line records for one byte string. */
function sha256OfBytes(bytes) {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

/** How a filesystem path appears inside a JSON string, escaping and all. */
function jsonPathText(path) {
  return JSON.stringify(path).slice(1, -1)
}

/** Canonical JSON: UTF-8, sorted keys, no insignificant whitespace. */
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  const fields = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
  return `{${fields.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

/** The hash of the result the tool returned, before the settle added its archive outcome. */
function resultHashOf(value) {
  const { archive: _archive, ...result } = value
  return `sha256:${createHash('sha256').update(canonicalJson(result), 'utf8').digest('hex')}`
}

/** Every non-empty line of a ledger, raw. */
function ledgerLines(text) {
  return text.split('\n').filter((line) => line !== '')
}

/** Every path under a directory, sorted, for a before/after comparison. */
async function listTree(root) {
  const names = await readdir(root, { recursive: true })
  return names.map(String).sort()
}

/** A round opened directly on the store, for the cases a tool cannot repeat. */
function manualRound(id, extra = {}) {
  return {
    id,
    kind: 'decision',
    sessionId: 'session-manual',
    session: { id: 'session-manual', parentSession: null, origin: 'root', delegationDepth: 0, lineage: [] },
    decision: 'A manual round?',
    context: '',
    variants: [],
    status: 'open',
    createdAt: Date.now(),
    ...extra,
  }
}

/** A fake server response: records what a route wrote, and releases an SSE stream. */
function fakeResponse() {
  const response = {
    status: 0,
    chunks: [],
    headers: {},
    release: () => {},
    writeHead(status, headers) {
      response.status = status
      response.headers = headers ?? {}
    },
    write(text) {
      response.chunks.push(String(text))
    },
    end(text) {
      if (text !== undefined) response.chunks.push(String(text))
    },
    on(name, fn) {
      if (name === 'close') response.release = fn
    },
  }
  return response
}

/** Register the API on a fake web server and return its handler. */
function mountApi(store) {
  let handler
  registerApi(
    {
      webServer: {
        register(options) {
          handler = options.handler
          return () => {}
        },
      },
      get: () => undefined,
    },
    store,
  )
  assert.equal(typeof handler, 'function')
  return handler
}

/** Read one GET route's JSON answer. */
async function getJson(handler, url) {
  const response = fakeResponse()
  await handler({ method: 'GET', url }, response)
  return { status: response.status, body: JSON.parse(response.chunks.join('')) }
}

test('one decision settle writes one line with every field, ending in a newline', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const aBytes = await readFile(join(root, 'docs', 'a.html'))
    const bBytes = await readFile(join(root, 'docs', 'b.html'))

    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
    const round = await firstRound(store)
    const anchor = { kind: 'text', quote: 'Variant B', prefix: '', suffix: '' }
    store.decide(round.id, {
      verdict: 'accept',
      selected: 'b',
      comments: [{ variantId: 'b', text: 'Keep this one.', anchor }],
      note: 'Ship it.',
    })
    const result = await pending
    assert.deepEqual(result.archive, { ok: true }, 'the settle reports the append on the result')

    const text = await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8')
    assert.ok(text.endsWith('\n'), 'the ledger ends with a newline')
    const lines = ledgerLines(text)
    assert.equal(lines.length, 1, 'one settle, one line')
    const line = JSON.parse(lines[0])

    assert.equal(line.schema, 'clarity.ledger/1')
    assert.equal(line.id, round.id)
    assert.equal(line.kind, 'decision')
    assert.equal(line.outcome, 'decided')
    assert.equal(line.question, decisionArgs().decision, 'the line says what was asked')
    assert.equal(line.verdict, 'accept')
    assert.equal(line.selected, 'b')
    assert.equal(line.note, 'Ship it.')
    assert.equal(line.observed, '')
    assert.deepEqual(line.comments, [{ variant: 'b', anchor, artifactHash: null, text: 'Keep this one.' }])
    assert.deepEqual(line.artifacts, [
      { position: 1, path: 'docs/a.html', sha256: sha256OfBytes(aBytes) },
      { position: 2, path: 'docs/b.html', sha256: sha256OfBytes(bBytes) },
    ])
    assert.deepEqual(line.screenshots, [])
    assert.deepEqual(line.session, { id: 'session-1', origin: 'root', parentSession: null })
    assert.equal(line.cwd, root)
    assert.equal(line.openedAt, new Date(round.createdAt).toISOString())
    assert.match(line.decidedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    assert.ok(Date.parse(line.decidedAt) >= Date.parse(line.openedAt))
    assert.equal(line.resultHash, resultHashOf(result), 'the hash covers the result, not the archive outcome')
    assert.equal(line.partial, false)
    assert.equal('truncated' in line, false, 'a short line carries no truncation marker')

    // The ledger is host-written and unread: neither the archive directory nor
    // the working directory travels on the published round.
    assert.equal('archive' in store.get(round.id), false)
    assert.equal('cwd' in store.get(round.id), false)
    assert.equal(JSON.stringify(store.get(round.id)).includes(jsonPathText(archiveDir)), false)
  })
})

test('a published round carries neither the ledger directory nor the working directory', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()
    const stream = fakeResponse()
    store.subscribe(stream)
    try {
      const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
      const round = await firstRound(store)

      const announcement = stream.chunks.find((frame) => frame.startsWith('event: round\n'))
      assert.ok(announcement, 'the round is announced over SSE')
      const event = JSON.parse(announcement.slice('event: round\ndata: '.length))
      assert.equal('cwd' in event, false, 'the SSE event carries no working directory')
      assert.equal('archive' in event, false, 'the SSE event carries no ledger directory')

      const handler = mountApi(store)
      const one = await getJson(handler, `/clarity/api/round?id=${round.id}`)
      assert.equal(one.status, 200)
      assert.equal('cwd' in one.body.round, false, 'GET /round carries no working directory')
      assert.equal('archive' in one.body.round, false, 'GET /round carries no ledger directory')
      assert.equal(JSON.stringify(one.body.round).includes(jsonPathText(root)), false)
      assert.equal(JSON.stringify(one.body.round).includes(jsonPathText(archiveDir)), false)

      const list = await getJson(handler, '/clarity/api/rounds?sessionId=session-1')
      assert.equal(list.status, 200)
      assert.equal(list.body.rounds.length, 1)
      assert.equal('cwd' in list.body.rounds[0], false, 'GET /rounds carries no working directory')
      assert.equal('archive' in list.body.rounds[0], false, 'GET /rounds carries no ledger directory')

      // Moving the paths off the round does not lose them: the settle still
      // writes the line, and the line still records where the round happened.
      store.decide(round.id, { verdict: 'accept', selected: 'a', comments: [], note: '' })
      await pending
      const line = JSON.parse(ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))[0])
      assert.equal(line.cwd, root)
    } finally {
      stream.release()
    }
  })
})

test('a real-test settle writes a test line: observed, screenshots, no artifacts', async () => {
  await withProject(async (root) => {
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()
    const pending = testTool(store, ctxFor(root)).execute(testArgs('decisions'), execFor())
    const round = await firstRound(store)
    store.test(round.id, {
      verdict: 'fail',
      observed: 'The toast appeared twice.',
      screenshots: [{ path: '.clarity/screenshots/t/shot-1.png', bytes: 12 }],
    })
    const result = await pending
    assert.deepEqual(result.archive, { ok: true })

    const line = JSON.parse(ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))[0])
    assert.equal(line.kind, 'test')
    assert.equal(line.outcome, 'tested')
    assert.equal(line.question, 'Real test: dirty:abc123', 'a test line names the candidate it tested')
    assert.equal(line.verdict, 'fail')
    assert.equal(line.selected, null)
    assert.equal(line.note, '')
    assert.equal(line.observed, 'The toast appeared twice.')
    assert.deepEqual(line.comments, [])
    assert.deepEqual(line.artifacts, [], 'a test gate shows no variant files')
    assert.deepEqual(line.screenshots, ['.clarity/screenshots/t/shot-1.png'], 'paths only, never bytes')
    assert.deepEqual(line.session, { id: 'session-1', origin: 'root', parentSession: null })
    assert.equal(line.resultHash, resultHashOf(result))
    assert.equal(line.partial, false)
  })
})

test('a comment carries the render it was written against, or null', async () => {
  await withProject(async (root) => {
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()
    store.open(manualRound('round-comments'), { archive: archiveDir, cwd: root })
    store.decide('round-comments', {
      verdict: 'revise',
      selected: 'a',
      comments: [
        { variantId: 'a', text: 'Keep the column.', anchor: { kind: 'variant' }, artifactHash: 'render-7f3a' },
        { text: 'And a whole-round note.' },
      ],
      note: '',
    })
    const line = JSON.parse(ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))[0])
    assert.deepEqual(line.comments, [
      { variant: 'a', anchor: { kind: 'variant' }, artifactHash: 'render-7f3a', text: 'Keep the column.' },
      { variant: null, anchor: null, artifactHash: null, text: 'And a whole-round note.' },
    ], 'the render a comment was written against is part of the receipt')
  })
})

test('no archive argument writes nothing and leaves the result without the key', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const before = await listTree(root)
    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs(), execFor())
    const round = await firstRound(store)
    store.decide(round.id, { verdict: 'accept', selected: 'a', comments: [], note: '' })
    const result = await pending
    assert.equal('archive' in result, false, 'an absent argument is not an empty one')
    assert.deepEqual(await listTree(root), before, 'nothing is written and no directory is created')
  })
})

test('every refused archive value is refused before a round is published', async () => {
  await withProject(async (root) => {
    const cases = [
      ['an absolute path outside the working directory', resolve(REPO, 'tests'), /archive-outside/],
      ['a parent path', '..', /archive-outside/],
      ['a non-string', 42, /non-empty string/],
      ['an empty string', '', /non-empty string/],
      ['a 401-character string', 'a'.repeat(401), /too long/],
      ['a NUL character', 'decisions\u0000now', /control character/],
      ['a directory that does not exist', 'not-there', /archive-missing/],
    ]
    if (process.platform === 'win32') {
      cases.push(['a drive letter', 'C:\\Windows', /archive-outside/])
      cases.push(['a UNC prefix', '\\\\server\\share\\decisions', /archive-outside/])
    }

    for (const [label, value, pattern] of cases) {
      const store = new RoundStore()
      await assert.rejects(
        decisionTool(store, ctxFor(root)).execute({ ...decisionArgs(), archive: value }, execFor()),
        (error) => {
          assert.match(error.message, /arguments\.archive/, `${label}: the refusal names the field`)
          assert.match(error.message, pattern, `${label}: ${error.message}`)
          return true
        },
      )
      assert.equal(store.rounds.size, 0, `${label}: no round was published`)
      assert.equal(store.openRounds().length, 0)
    }

    // The test gate enforces the same boundary, before it publishes anything.
    const store = new RoundStore()
    await assert.rejects(
      testTool(store, ctxFor(root)).execute({ ...testArgs(), archive: 'not-there' }, execFor()),
      /arguments\.archive.*archive-missing/,
    )
    assert.equal(store.rounds.size, 0)
  })
})

test('a directory that resolves outside the working directory through a link is refused', async (t) => {
  await withProject(async (root) => {
    try {
      // A junction on Windows, a symlink elsewhere: the path is inside the
      // working directory lexically, and only `realpath` shows the escape.
      await symlink(join(REPO, 'tests'), join(root, 'escape'), 'junction')
    } catch (error) {
      t.skip(`this filesystem cannot create a directory link: ${error.code ?? error.message}`)
      return
    }
    const store = new RoundStore()
    await assert.rejects(
      decisionTool(store, ctxFor(root)).execute({ ...decisionArgs(), archive: 'escape' }, execFor()),
      /arguments\.archive.*archive-outside/,
      'the containment rule is checked after realpath, not only on the spelled path',
    )
    assert.equal(store.rounds.size, 0, 'no round is published for an escaping link')
  })
})

test('the same settle written twice appends one line and says duplicate', async () => {
  await withProject(async (root) => {
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()
    const payload = { verdict: 'accept', selected: 'a', comments: [], note: 'Ship it.' }

    store.open(manualRound('round-duplicate'), { archive: archiveDir, cwd: root })
    const first = store.decide('round-duplicate', payload)
    assert.deepEqual(first.archive, { ok: true })
    const once = await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8')

    // A retry is a fresh result for the same round: reopen the same id and settle it again.
    store.open(manualRound('round-duplicate'), { archive: archiveDir, cwd: root })
    const again = store.decide('round-duplicate', payload)
    assert.deepEqual(again.archive, { ok: true, duplicate: true })

    const twice = await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8')
    assert.equal(twice, once, 'a duplicate appends nothing, byte for byte')
    assert.equal(ledgerLines(twice).length, 1)
  })
})

test('a different result for the same id is a conflict, and the file is byte-identical afterwards', async () => {
  await withProject(async (root) => {
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()

    store.open(manualRound('round-conflict'), { archive: archiveDir, cwd: root })
    store.decide('round-conflict', { verdict: 'accept', selected: 'a', comments: [], note: 'Take A.' })
    const before = await readFile(join(archiveDir, 'ledger.jsonl'))

    store.open(manualRound('round-conflict'), { archive: archiveDir, cwd: root })
    const conflict = store.decide('round-conflict', { verdict: 'reject', comments: [], note: 'Neither fits.' })
    assert.deepEqual(conflict.archive, { ok: false, code: 'archive-conflict' })

    const after = await readFile(join(archiveDir, 'ledger.jsonl'))
    assert.deepEqual(after, before, 'a conflicting settle appends nothing')
    assert.equal(ledgerLines(after.toString('utf8')).length, 1)
  })
})

test('a ledger path that cannot be written is a value, and the verdict is unchanged', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    // A directory named `ledger.jsonl` is the one cross-platform way to make the
    // exact path unwritable without depending on filesystem permissions.
    await mkdir(join(archiveDir, 'ledger.jsonl'))

    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
    const round = await firstRound(store)
    store.decide(round.id, { verdict: 'accept', selected: 'b', comments: [], note: 'Still decided.' })
    const result = await pending

    assert.deepEqual(result.archive, { ok: false, code: 'archive-write' })
    assert.equal(result.status, 'decided', 'the user’s verdict never changes for the archive')
    assert.equal(result.verdict, 'accept')
    assert.equal(result.selected, 'b')
    assert.equal(store.get(round.id).status, 'accepted')
    assert.deepEqual(await readdir(archiveDir), ['ledger.jsonl'], 'nothing beside the unwritable path is created')
    assert.deepEqual(await readdir(join(archiveDir, 'ledger.jsonl')), [], 'no partial line is left behind')
  })
})

test('a cancelled round writes nothing: cancel is not a decision', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const ledger = join(archiveDir, 'ledger.jsonl')

    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
    const round = await firstRound(store)
    const cancelled = store.decide(round.id, { verdict: 'cancel', comments: [], note: '' })
    assert.equal(cancelled.status, 'cancelled')
    assert.equal('archive' in cancelled, false, 'a cancel carries no archive outcome')
    await pending
    assert.equal(existsSync(ledger), false, 'a cancelled decision creates no ledger')

    const testPending = testTool(store, ctxFor(root)).execute(testArgs('decisions'), execFor())
    const testRound = await firstRound(store)
    const cancelledTest = store.test(testRound.id, { verdict: 'cancel' })
    assert.equal(cancelledTest.status, 'cancelled')
    assert.equal('archive' in cancelledTest, false)
    await testPending
    assert.equal(existsSync(ledger), false, 'a cancelled test creates no ledger')
  })
})

test('a subagent’s held settle is written with its origin, and a rebuilt final says partial', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)

    const store = new RoundStore()
    const run = subagentExec('child-1')
    const pending = decisionTool(store, ctxFor(root)).execute(
      { ...decisionArgs('decisions'), blocking: false },
      run,
    )
    const round = await firstRound(store)
    store.decide(round.id, { verdict: 'accept', selected: 'a', comments: [], note: 'Held for the answer.' })
    const result = await pending
    assert.equal(result.downgraded, true, 'a subagent’s blocking:false is held, not backgrounded')

    const line = JSON.parse(ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))[0])
    assert.deepEqual(line.session, { id: 'child-1', origin: 'subagent', parentSession: 'root-1' })
    assert.equal(line.partial, false, 'the whole result is in hand, so no field is claimed missing')
    assert.equal(line.selected, 'a')
    assert.equal(line.resultHash, resultHashOf(result))

    // The host can also settle from a detail-only final: the verdict survived,
    // but the selected variant, the comments and the note did not. The line must
    // say so instead of reading as a whole decision, and invent nothing.
    store.open(manualRound('round-rebuilt'), { archive: archiveDir, cwd: root })
    const rebuilt = { status: 'decided', roundId: 'round-rebuilt', verdict: 'accept', partial: true }
    store.settle('round-rebuilt', rebuilt)
    assert.deepEqual(rebuilt.archive, { ok: true })

    const lines = ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))
    const rebuiltLine = JSON.parse(lines.at(-1))
    assert.equal(rebuiltLine.partial, true)
    assert.equal(rebuiltLine.verdict, 'accept')
    assert.equal(rebuiltLine.selected, null, 'a rebuilt final names no variant')
    assert.deepEqual(rebuiltLine.comments, [])
    assert.equal(rebuiltLine.note, '')
    assert.equal(rebuiltLine.resultHash, resultHashOf(rebuilt))
  })
})

test('a torn last line is skipped, and earlier lines still parse', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const ledger = join(archiveDir, 'ledger.jsonl')
    const earlier = JSON.stringify({
      schema: 'clarity.ledger/1',
      id: 'earlier-round',
      kind: 'decision',
      outcome: 'decided',
      verdict: 'accept',
      resultHash: `sha256:${'0'.repeat(64)}`,
    })
    await writeFile(ledger, `${earlier}\n{"schema":"clarity.ledger/1","id":"torn`, 'utf8')

    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
    const round = await firstRound(store)
    store.decide(round.id, { verdict: 'accept', selected: 'a', comments: [], note: '' })
    const result = await pending
    assert.deepEqual(result.archive, { ok: true }, 'an unparseable tail is skipped, not feared')

    const text = await readFile(ledger, 'utf8')
    assert.ok(text.endsWith('\n'))
    const raw = text.split('\n').filter((line) => line !== '')
    assert.deepEqual(JSON.parse(raw[0]), JSON.parse(earlier), 'the earlier line is untouched')
    assert.equal(raw[1], '{"schema":"clarity.ledger/1","id":"torn', 'the torn line stays one skipped line')
    assert.equal(JSON.parse(raw[2]).id, round.id, 'the new line is whole and parseable')
    const parsed = raw.map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    assert.equal(parsed.filter((entry) => entry !== null).length, 2, 'exactly the two whole lines parse')
  })
})

test('a line over 8 KiB is truncated at a field boundary and says so', async () => {
  await withProject(async (root) => {
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)
    const store = new RoundStore()
    store.open(manualRound('round-big'), { archive: archiveDir, cwd: root })
    const comments = Array.from({ length: 6 }, (_item, index) => ({
      variantId: 'a',
      text: `${index}:${'x'.repeat(2_000)}`,
      anchor: { kind: 'variant' },
    }))
    store.decide('round-big', { verdict: 'revise', selected: 'a', comments, note: 'A short note.' })

    const raw = ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))
    assert.equal(raw.length, 1)
    assert.ok(Buffer.byteLength(raw[0], 'utf8') <= 8 * 1024, 'the line respects the 8 KiB cap')
    const line = JSON.parse(raw[0])
    assert.equal(line.truncated, true)
    assert.equal(line.id, 'round-big')
    assert.equal(line.verdict, 'revise')
    assert.equal(line.selected, 'a')
    assert.match(line.resultHash, /^sha256:[0-9a-f]{64}$/)
    assert.ok(line.comments.length < comments.length, 'the tail of the record is what is lost')
    for (const [index, comment] of line.comments.entries()) {
      assert.equal(comment.text, comments[index].text, 'a kept comment is whole, never cut inside a string')
    }
  })
})

test('an artifact hash is the one the round took when it opened, never a fresh hash at settle', async () => {
  await withProject(async (root) => {
    await writeVariants(root)
    const opened = await readFile(join(root, 'docs', 'a.html'))
    const archiveDir = join(root, 'decisions')
    await mkdir(archiveDir)

    const store = new RoundStore()
    const pending = decisionTool(store, ctxFor(root)).execute(decisionArgs('decisions'), execFor())
    const round = await firstRound(store)
    const edited = '<!doctype html><h1>Edited after the round opened</h1>'
    await writeFile(join(root, 'docs', 'a.html'), edited, 'utf8')
    store.decide(round.id, { verdict: 'accept', selected: 'a', comments: [], note: '' })
    await pending

    const line = JSON.parse(ledgerLines(await readFile(join(archiveDir, 'ledger.jsonl'), 'utf8'))[0])
    assert.equal(line.artifacts[0].sha256, sha256OfBytes(opened), 'the hash describes what the user saw')
    assert.notEqual(line.artifacts[0].sha256, sha256OfBytes(Buffer.from(edited, 'utf8')))
  })
})
