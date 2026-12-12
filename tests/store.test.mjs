import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { belongsTo, decisionTool, RoundStore, testTool } from '../index.js'

/** The directory holding this test's artifact fixtures. */
const HERE = fileURLToPath(new URL('./', import.meta.url))

/** A context whose only conversation works in this test directory. */
function ctx() {
  return {
    get: (name) => (name === 'sessions' ? { get: () => ({ header: { cwd: HERE } }) } : undefined),
  }
}

/** A tool execution face with one conversation. */
function exec(sessionId = 'session-1') {
  const controller = new AbortController()
  return { agent: { id: sessionId }, signal: controller.signal, controller }
}

/** One valid decision argument set. */
function decisionArgs() {
  return {
    decision: 'Should the empty state lead with a verb?',
    context: 'New users land here with no projects.',
    variants: [
      {
        id: 'a',
        label: 'Verb-first',
        path: 'fixtures/verb-first.html',
        why: 'It is the smaller change.',
        recommended: true,
        cost: ['The outcome-first framing is lost.'],
      },
      {
        id: 'b',
        label: 'Outcome-first',
        path: 'fixtures/outcome-first.html',
        why: 'It puts the outcome first.',
        recommended: false,
      },
    ],
  }
}

/** Wait for the round the tool is about to open, since artifacts may be read from disk. */
async function firstRound(store) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const round = store.openRounds()[0]
    if (round) return round
    // A real timer, not `setImmediate`: the artifact read happens on the
    // threadpool, and fifty immediate turns can pass before it lands on a
    // loaded machine — which made this helper the only flaky thing in the suite.
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('the tool opened no round')
}

test('a decision round resolves with the selected variant and comments', async () => {
  const store = new RoundStore()
  const pending = decisionTool(store, ctx()).execute(decisionArgs(), exec())
  const round = await firstRound(store)
  assert.equal(round.kind, 'decision')
  assert.equal(round.sessionId, 'session-1')
  assert.equal(round.variants[0].why, 'It is the smaller change.', 'the round stores each variant why')
  assert.equal(round.variants[0].recommended, true)
  assert.equal(round.variants[1].recommended, false)
  assert.equal('recommendation' in round.variants[0], false, 'the retired string is gone from the record')

  store.decide(round.id, {
    verdict: 'accept',
    selected: 'a',
    comments: [{ variantId: 'a', text: 'Keep the word "New".' }],
    note: '',
  })
  const result = await pending
  assert.equal(result.status, 'decided')
  assert.equal(result.verdict, 'accept')
  assert.equal(result.selected, 'a')
  assert.deepEqual(result.comments, [{ variantId: 'a', text: 'Keep the word "New".' }])
})

test('a reject or a cancel hands back no selected variant', async () => {
  const store = new RoundStore()
  const rejectedPending = decisionTool(store, ctx()).execute(decisionArgs(), exec())
  const rejectedRound = await firstRound(store)
  store.decide(rejectedRound.id, { verdict: 'reject', selected: 'a', comments: [], note: 'Neither fits.' })
  const rejected = await rejectedPending
  assert.equal(rejected.status, 'decided')
  assert.equal(rejected.verdict, 'reject')
  assert.equal('selected' in rejected, false, 'a reject covers every variant, so it names none')

  const cancelledPending = decisionTool(store, ctx()).execute(decisionArgs(), exec())
  const cancelledRound = await firstRound(store)
  store.decide(cancelledRound.id, { verdict: 'cancel', selected: 'b', comments: [], note: '' })
  const cancelled = await cancelledPending
  assert.equal(cancelled.status, 'cancelled')
  assert.equal('selected' in cancelled, false, 'a cancel names no variant, so a selection there is noise')
})

test('a decision result keeps element, text, and line anchors', async () => {
  const store = new RoundStore()
  const pending = decisionTool(store, ctx()).execute(decisionArgs(), exec())
  const round = await firstRound(store)
  const comments = [
    {
      variantId: 'a',
      text: 'Rename this button.',
      anchor: { kind: 'element', selector: '[data-anchor="save"]', text: 'Save' },
      artifactHash: 'a1b2c3d4',
    },
    {
      variantId: 'a',
      text: 'This phrase is vague.',
      anchor: { kind: 'text', quote: 'New project', prefix: '', suffix: ' and start' },
      artifactHash: 'a1b2c3d4',
    },
    {
      variantId: 'b',
      text: 'This loop never backs off.',
      anchor: { kind: 'line', path: 'src/retry.ts', start: 12, end: 14 },
      artifactHash: 'e5f6a7b8',
    },
  ]
  store.decide(round.id, { verdict: 'revise', selected: 'a', comments, note: '' })
  const result = await pending
  assert.equal(result.verdict, 'revise')
  assert.deepEqual(result.comments, comments)
  assert.equal(result.comments[0].anchor.kind, 'element')
  assert.equal(result.comments[1].anchor.quote, 'New project')
  assert.equal(result.comments[2].anchor.start, 12)
})

test('exactly one variant sets recommended:true', async () => {
  const store = new RoundStore()
  const none = decisionArgs()
  none.variants = none.variants.map(({ recommended, ...rest }) => rest)
  await assert.rejects(
    decisionTool(store, ctx()).execute(none, exec()),
    /exactly one variant must set recommended:true; none does/,
  )

  const both = decisionArgs()
  both.variants[1] = { ...both.variants[1], recommended: true }
  await assert.rejects(
    decisionTool(store, ctx()).execute(both, exec()),
    /exactly one variant must set recommended:true; 2 do/,
  )
})

test('a variant without a why is refused at the tool boundary', async () => {
  const store = new RoundStore()
  const missing = decisionArgs()
  missing.variants[1] = { id: 'b', label: 'Outcome-first', path: 'fixtures/outcome-first.html', recommended: false }
  await assert.rejects(
    decisionTool(store, ctx()).execute(missing, exec()),
    /variants\[1\]\.why must be a non-empty string/,
  )
})

test('the retired variant recommendation string is refused, not dropped', async () => {
  const store = new RoundStore()
  const args = decisionArgs()
  args.variants[0] = {
    id: 'a',
    label: 'Verb-first',
    path: 'fixtures/verb-first.html',
    recommendation: 'It is the smaller change.',
    recommended: true,
  }
  await assert.rejects(
    decisionTool(store, ctx()).execute(args, exec()),
    /variants\[0\]\.recommendation is not a field/,
    'the old schema is a breaking change: the host refuses the retired field',
  )
})

test('a retired round-level field is refused, not dropped', async () => {
  const store = new RoundStore()
  const args = { ...decisionArgs(), foreclosures: ['B is lost.'] }
  await assert.rejects(decisionTool(store, ctx()).execute(args, exec()), /arguments\.foreclosures is not a field/)
})

test('a round rejects an argument the schema does not declare', async () => {
  const store = new RoundStore()
  const args = { ...decisionArgs(), source: 'docs/a.md' }
  await assert.rejects(decisionTool(store, ctx()).execute(args, exec()), /arguments\.source is not a field/)
})

test('an aborted wait resolves cancelled, not a rejection', async () => {
  const store = new RoundStore()
  const run = exec()
  const pending = decisionTool(store, ctx()).execute(decisionArgs(), run)
  run.controller.abort()
  const result = await pending
  assert.equal(result.status, 'cancelled')
  assert.match(result.reason, /aborted/)
  // Nobody can collect this round any more; leaving it open would keep it on
  // screen and in `/rounds` forever.
  assert.equal(store.get(result.roundId).status, 'cancelled')
  assert.equal(store.openRounds().length, 0)
})

test('aborting a waiting round closes it and tells the browser', async () => {
  const store = new RoundStore()
  const run = exec()
  const pending = decisionTool(store, ctx()).execute(decisionArgs(), run)
  const round = await firstRound(store)

  const frames = []
  let release
  const response = {
    writeHead() {},
    write(frame) {
      frames.push(frame)
    },
    end() {},
    on(name, fn) {
      if (name === 'close') release = fn
    },
  }
  store.subscribe(response)

  try {
    run.controller.abort()
    const result = await pending
    assert.equal(result.status, 'cancelled')
    assert.equal(store.get(round.id).status, 'cancelled')
    assert.equal(store.openRounds().length, 0)
    assert.match(frames.join(''), /event: decided/)
  } finally {
    release?.()
  }
})

test('a test gate refuses a prepared build that did not pass', async () => {
  const store = new RoundStore()
  const args = {
    candidate: '4f2a1c9',
    prepared: { command: 'pnpm build', exitCode: 1, builtAt: '2026-10-29T18:04:00+08:00' },
    runThis: 'pnpm preview',
    scenario: {
      preconditions: ['signed in'],
      steps: ['open', 'click'],
      expected: ['one toast'],
      failureSignature: 'two toasts',
      rollback: 'none',
    },
  }
  await assert.rejects(testTool(store).execute(args, exec()), /did not exit 0/)
})

test('a test gate refuses the retired warmStart argument', async () => {
  const store = new RoundStore()
  const args = {
    candidate: '4f2a1c9',
    prepared: { command: 'pnpm build', exitCode: 0, builtAt: '2026-10-29T18:04:00+08:00' },
    warmStart: { command: 'pnpm preview' },
    scenario: {
      preconditions: ['signed in'],
      steps: ['open', 'click'],
      expected: ['one toast'],
      failureSignature: 'two toasts',
      rollback: 'none',
    },
  }
  await assert.rejects(testTool(store).execute(args, exec()), /warmStart is not a field/)
})

test('a test gate resolves pass with the observation', async () => {
  const store = new RoundStore()
  const args = {
    candidate: '4f2a1c9',
    prepared: { command: 'pnpm build', exitCode: 0, builtAt: '2026-10-29T18:04:00+08:00' },
    runThis: 'pnpm preview --port 4173',
    scenario: {
      preconditions: ['signed in'],
      steps: ['open', 'click'],
      expected: ['one toast'],
      failureSignature: 'two toasts',
      rollback: 'none',
    },
  }
  const pending = testTool(store).execute(args, exec())
  const round = await firstRound(store)
  assert.equal(round.kind, 'test')
  assert.deepEqual(round.prepared, {
    command: 'pnpm build',
    exitCode: 0,
    builtAt: '2026-10-29T18:04:00+08:00',
  })
  assert.equal(round.runThis, 'pnpm preview --port 4173', 'the command is recorded as text, nothing more')
  assert.equal(round.session.id, 'session-1', 'a test gate carries its session too')
  assert.equal(round.session.origin, 'root')
  assert.equal('warmStart' in round, false, 'the retired field is gone from the record')
  assert.equal('start' in round, false, 'the round records no start: the tab owns no process')
  store.test(round.id, { verdict: 'pass', observed: 'One toast, no duplicate.' })
  const result = await pending
  assert.equal(result.status, 'tested')
  assert.equal(result.verdict, 'pass')
  assert.equal(result.observed, 'One toast, no duplicate.')
})

test('a test gate can be cancelled instead of answered', async () => {
  const store = new RoundStore()
  const args = {
    candidate: '4f2a1c9',
    prepared: { command: 'pnpm build', exitCode: 0, builtAt: '2026-10-29T18:04:00+08:00' },
    scenario: {
      preconditions: ['signed in'],
      steps: ['open'],
      expected: ['one toast'],
      failureSignature: 'two toasts',
      rollback: 'none',
    },
  }
  const pending = testTool(store).execute(args, exec())
  const round = await firstRound(store)

  const cancelled = store.test(round.id, { verdict: 'cancel' })
  assert.equal(cancelled.status, 'cancelled', 'cancelling closes the round, it does not test it')
  assert.equal('verdict' in cancelled, false, 'a cancelled gate records no verdict')
  assert.equal(round.status, 'cancelled')

  const result = await pending
  assert.equal(result.status, 'cancelled', 'the waiting tool call sees the cancel')
})

/** A context whose session service answers headers by id, for the lineage walk. */
function sessionsCtx(headers) {
  return {
    get: (name) =>
      name === 'sessions'
        ? { get: (id) => (headers[id] === undefined ? undefined : { header: headers[id] }) }
        : undefined,
  }
}

/** Open one decision round through a live header, settle it, and return the round. */
async function roundForRuntimeHeader(headers, runtimeHeader) {
  const store = new RoundStore()
  const run = exec(runtimeHeader.id)
  run.agent.session = { header: runtimeHeader }
  const pending = decisionTool(store, sessionsCtx(headers)).execute(decisionArgs(), run)
  const round = await firstRound(store)
  store.decide(round.id, { verdict: 'cancel', comments: [], note: '' })
  await pending
  return round
}

test('a fork above a subagent ends the lineage at the direct parent', async () => {
  // DSH historical forks keep `parentSession` but carry no `origin`. They are
  // not subagents, so the walk must stop at the fork instead of climbing into
  // its source — otherwise the round shows up in a tab it does not belong to.
  const forkRound = await roundForRuntimeHeader(
    {
      fork: { id: 'fork', cwd: HERE, parentSession: 'source' },
      source: { id: 'source', cwd: HERE },
      child: { id: 'child', cwd: HERE },
    },
    { id: 'child', cwd: HERE, parentSession: 'fork', origin: 'subagent', delegationDepth: 1 },
  )
  assert.deepEqual(forkRound.session.lineage, ['fork'], 'the fork is the whole lineage above the child')
  assert.equal(belongsTo(forkRound, 'child'), true)
  assert.equal(belongsTo(forkRound, 'fork'), true, 'the direct parent still sees the round')
  assert.equal(belongsTo(forkRound, 'source'), false, 'the fork source is not an ancestor of this round')

  const rootRound = await roundForRuntimeHeader(
    { root: { id: 'root', cwd: HERE }, child: { id: 'child', cwd: HERE } },
    { id: 'child', cwd: HERE, parentSession: 'root', origin: 'subagent', delegationDepth: 1 },
  )
  assert.deepEqual(rootRound.session.lineage, ['root'], 'an ordinary root parent is the whole lineage')

  const nestedRound = await roundForRuntimeHeader(
    {
      root: { id: 'root', cwd: HERE },
      parent: { id: 'parent', cwd: HERE, parentSession: 'root', origin: 'subagent', delegationDepth: 1 },
      child: { id: 'child', cwd: HERE },
    },
    { id: 'child', cwd: HERE, parentSession: 'parent', origin: 'subagent', delegationDepth: 2 },
  )
  assert.deepEqual(
    nestedRound.session.lineage,
    ['root', 'parent'],
    'a genuine subagent chain still walks to the root, root-first',
  )
})

test('a subagent round carries its session and a root-first lineage', async () => {
  const headers = {
    'root-session': { id: 'root-session', cwd: HERE, isSeeded: false, delegationDepth: 0 },
    'parent-session': {
      id: 'parent-session',
      cwd: HERE,
      isSeeded: false,
      parentSession: 'root-session',
      origin: 'subagent',
      delegationDepth: 1,
    },
    // The service's copy of the child disagrees on purpose: the live header must win.
    'child-session': { id: 'child-session', cwd: HERE, isSeeded: false },
  }
  const store = new RoundStore()
  const run = exec('child-session')
  run.agent.session = {
    header: {
      id: 'child-session',
      cwd: HERE,
      isSeeded: false,
      parentSession: 'parent-session',
      origin: 'subagent',
      delegationDepth: 2,
    },
  }
  const pending = decisionTool(store, sessionsCtx(headers)).execute(decisionArgs(), run)
  const round = await firstRound(store)
  assert.equal(round.sessionId, 'child-session', 'the session id keeps the shape the routes already filter on')
  assert.deepEqual(
    round.session,
    {
      id: 'child-session',
      parentSession: 'parent-session',
      origin: 'subagent',
      delegationDepth: 2,
      lineage: ['root-session', 'parent-session'],
    },
    'the live header wins, and the lineage runs root-first',
  )
  store.decide(round.id, { verdict: 'cancel', comments: [], note: '' })
  assert.equal((await pending).status, 'cancelled')
})

test('the session service is the fallback, and a missing header is not an error', async () => {
  const store = new RoundStore()
  const headers = {
    'service-child': {
      id: 'service-child',
      cwd: HERE,
      parentSession: 'service-root',
      origin: 'subagent',
      delegationDepth: 1,
    },
    'service-root': { id: 'service-root', cwd: HERE, delegationDepth: 0 },
  }
  const servicePending = decisionTool(store, sessionsCtx(headers)).execute(decisionArgs(), exec('service-child'))
  const fromService = await firstRound(store)
  assert.deepEqual(
    fromService.session,
    {
      id: 'service-child',
      parentSession: 'service-root',
      origin: 'subagent',
      delegationDepth: 1,
      lineage: ['service-root'],
    },
    'without a live header the session service answers',
  )
  store.decide(fromService.id, { verdict: 'cancel', comments: [], note: '' })
  await servicePending

  const storeWithoutService = new RoundStore()
  const args = decisionArgs()
  args.variants[0].path = 'tests/fixtures/verb-first.html'
  args.variants[1].path = 'tests/fixtures/outcome-first.html'
  const orphanPending = decisionTool(storeWithoutService, { get: () => undefined }).execute(args, exec('orphan-session'))
  const orphan = await firstRound(storeWithoutService)
  assert.deepEqual(
    orphan.session,
    { id: 'orphan-session', parentSession: null, origin: 'root', delegationDepth: 0, lineage: [] },
    'without any header the round still opens, with no lineage',
  )
  storeWithoutService.decide(orphan.id, { verdict: 'cancel', comments: [], note: '' })
  await orphanPending
})
