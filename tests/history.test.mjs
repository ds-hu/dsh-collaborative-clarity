/**
 * The history route.
 *
 * A root tab cannot see the clarity rounds a subagent opened: those live in the
 * subagent's own log. The route answers "this conversation, plus its subagent
 * descendants" with the raw clarity events, and the host stands in one final
 * tool/result for a non-blocking round the log never wrote. Reading is all it
 * does; the transcript fold and the tab's history read the same two event
 * types, so history stays one rule.
 */
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { API_PREFIX, HISTORY_PATH, registerApi, registerHistoryRoute, RoundStore } from '../index.js'

/** The exact route a fake connection captured. */
function mountRoute(sessionQuery) {
  const routes = []
  const ctx = {
    inject(deps, callback) {
      callback({
        connection: {
          fetch: {
            register(route) {
              routes.push(route)
              return () => {}
            },
          },
        },
        sessionQuery,
      })
    },
  }
  registerHistoryRoute(ctx)
  assert.equal(routes.length, 1, 'one route is registered')
  return routes[0]
}

/** One session header; a root unless a test says otherwise. */
function headerOf(id, options = {}) {
  return {
    id,
    ...(options.origin === undefined ? {} : { origin: options.origin }),
    ...(options.parentSession === undefined ? {} : { parentSession: options.parentSession }),
    ...(options.delegationDepth === undefined ? {} : { delegationDepth: options.delegationDepth }),
  }
}

/** One descendant node: a SessionRecord and its own children. */
function lineageNode(id, options = {}, descendants = []) {
  return { session: { header: headerOf(id, options), live: true, persisted: true }, descendants }
}

/** The highest seq in a raw log, or -1 when it has none. */
function lastSeqOf(events) {
  let last = -1
  for (const event of events) {
    if (event !== null && typeof event === 'object' && typeof event.seq === 'number' && event.seq > last) last = event.seq
  }
  return last
}

/**
 * A session query whose events are a plain map: id → events, or id → Error.
 *
 * `observeSession` is the route's preferred read and is present by default; a
 * test that passes `legacy: true` gets an older harness, where only
 * `readSession` exists. Either way `reads` records every session read, so a
 * test about the walk does not care which path answered.
 */
function fakeQuery(config = {}) {
  // Every session read, whichever path read it.
  const reads = []
  // `readSession` only: the legacy path a new test proves is unused.
  const readCalls = []
  // Sessions whose lazy `events` getter was materialized — a cache hit must add none.
  const eventReads = []
  // Sessions whose observation lease was disposed.
  const disposals = []
  const traces = []
  const traceSignals = []
  const observationOptions = []
  const headers = config.headers ?? {}
  const revisionOf = typeof config.revision === 'function' ? config.revision : () => config.revision ?? 'rev-1'

  const snapshotOf = (id) => {
    const events = (config.events ?? {})[id]
    if (events instanceof Error) throw events
    return {
      session: headers[id] ?? headerOf(id, config.lineage?.[id]),
      inheritedEventCount: 0,
      events: events ?? [],
    }
  }
  const noteRead = (id) => {
    reads.push(id)
    if (typeof config.onRead === 'function') config.onRead(id)
  }

  const query = {
    reads,
    readCalls,
    eventReads,
    disposals,
    traces,
    traceSignals,
    observationOptions,
    async traceSession(_id, signal) {
      traces.push(_id)
      traceSignals.push(signal)
      if (config.failTrace !== undefined) throw config.failTrace
      if (typeof config.onTrace === 'function') config.onTrace()
      const target = config.target ?? 'root'
      return {
        target: { header: headers[target] ?? headerOf(target) },
        ancestors: [],
        descendants: config.descendants ?? [],
        complete: true,
        root: { header: headers[target] ?? headerOf(target) },
      }
    },
    async readSession(id) {
      noteRead(id)
      readCalls.push(id)
      return snapshotOf(id)
    },
  }
  if (config.legacy !== true) {
    query.observeSession = async (id, options) => {
      observationOptions.push(options)
      noteRead(id)
      const snapshot = snapshotOf(id)
      return {
        source: 'prepared',
        header: snapshot.session,
        inheritedEventCount: 0,
        get events() {
          eventReads.push(id)
          return snapshot.events
        },
        cursor: lastSeqOf(snapshot.events),
        revision: revisionOf(id),
        [Symbol.dispose]() {
          disposals.push(id)
        },
      }
    }
  }
  return query
}

/** One clarity or foreign tool call. */
function callEvent(seq, name, callId, args = {}) {
  return { type: 'tool/call', seq, time: seq * 1000, data: { name, callId, arguments: JSON.stringify(args) } }
}

/** One tool result, its text the JSON the host wrote or a raw string. */
function resultEvent(seq, callId, value, options = {}) {
  return {
    type: 'tool/result',
    seq,
    time: seq * 1000,
    surfaceOp: options.surfaceOp ?? 'append',
    data: {
      message: {
        ...(options.isError === true ? { isError: true } : {}),
        content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
        source: { callId },
      },
    },
  }
}

/** A settlement of one clarity job, in the jobs service's shape. */
function settledEvent(seq, jobId, status, detail) {
  return {
    type: 'job/settled',
    seq,
    time: seq * 1000,
    data: {
      jobId,
      owner: 'root',
      kind: 'clarity',
      label: 'clarity: Which surface?',
      startedAt: seq * 1000,
      finishedAt: seq * 1000,
      status,
      cause: 'producer',
      producerReported: true,
      ...(detail === undefined ? {} : { detail }),
    },
  }
}

/** The inline completion notice the jobs service injects when output fits. */
function noticeEvent(seq, jobId, full, status = 'completed', detail = 'accept', label = 'Which surface?') {
  const line = detail === undefined ? `[status: ${status}]` : `[status: ${status}, ${detail}]`
  const text = `background job ${jobId} (clarity: ${label}) finished ${line}. Output:\n${JSON.stringify(full)}`
  return {
    type: 'user/message',
    seq,
    time: seq * 1000,
    data: { id: `notice-${seq}`, role: 'user', content: [{ type: 'text', text }], source: { kind: 'tool-jobs', form: 'notice', summary: 'x' } },
  }
}

/** Read one session through the captured route, optionally with the caller's signal. */
async function read(route, sessionId, signal) {
  const url = sessionId === undefined
    ? `http://127.0.0.1${HISTORY_PATH}`
    : `http://127.0.0.1${HISTORY_PATH}?sessionId=${encodeURIComponent(sessionId)}`
  const response = await route.fetch(new Request(url, signal === undefined ? undefined : { signal }))
  return { status: response.status, headers: response.headers, body: await response.json() }
}

/** The parsed payload of one tool/result event. */
function payloadOf(event) {
  return JSON.parse(event.data.message.content[0].text)
}

test('the route is exact, fenced, and read-only', () => {
  let deps = null
  let arena = null
  const routes = []
  const dispose = () => {}
  const ctx = {
    inject(value, callback) {
      deps = value
      arena = callback({
        connection: { fetch: { register(route) { routes.push(route); return dispose } } },
        sessionQuery: { traceSession() {}, readSession() {} },
      })
    },
  }
  registerHistoryRoute(ctx)
  assert.deepEqual(deps, ['connection', 'sessionQuery'], 'the optional services are injected together')
  assert.equal(routes.length, 1)
  assert.equal(HISTORY_PATH, '/api/clarity.history', 'the browser fetches a same-origin /api path')
  assert.equal(routes[0].path, '/api/clarity.history')
  assert.deepEqual([...routes[0].methods], ['GET'], 'reading history is a GET')
  assert.equal(routes[0].requestBody, 'buffered')
  assert.equal(typeof routes[0].fetch, 'function')
  assert.ok(!HISTORY_PATH.startsWith(API_PREFIX), 'the route is not behind /clarity/api')
  assert.equal(arena, dispose, 'the callback hands its arena fiber the route disposer')
})

test('a missing service, or a connection that cannot register, costs only the route', () => {
  const calls = []
  const ctx = {
    inject(_deps, callback) {
      calls.push(callback)
    },
  }
  assert.doesNotThrow(() => registerHistoryRoute({}))
  assert.doesNotThrow(() => registerHistoryRoute(ctx))
  for (const arena of [
    {},
    { connection: {} },
    { connection: { fetch: {} } },
    { connection: { fetch: { register: 'not a function' } }, sessionQuery: { traceSession() {}, readSession() {} } },
  ]) {
    assert.doesNotThrow(() => calls[0](arena), JSON.stringify(Object.keys(arena)))
  }
  assert.equal(HISTORY_PATH, '/api/clarity.history', 'nothing was registered, and nothing threw')
})

test('the trace keeps this conversation and its subagents, and a fork ends the branch', async () => {
  const query = fakeQuery({
    target: 'lineage-root',
    descendants: [
      lineageNode('child', { origin: 'subagent', parentSession: 'lineage-root', delegationDepth: 1 }, [
        lineageNode('grandchild', { origin: 'subagent', parentSession: 'child', delegationDepth: 2 }),
      ]),
      lineageNode('fork', { parentSession: 'lineage-root' }, [
        lineageNode('fork-child', { origin: 'subagent', parentSession: 'fork', delegationDepth: 1 }),
      ]),
    ],
    lineage: {
      'lineage-root': {},
      child: { origin: 'subagent', parentSession: 'lineage-root', delegationDepth: 1 },
      grandchild: { origin: 'subagent', parentSession: 'child', delegationDepth: 2 },
      'fork-child': { origin: 'subagent', parentSession: 'fork', delegationDepth: 1 },
    },
  })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'lineage-root')
  assert.equal(status, 200)
  assert.deepEqual(body.sessions.map((session) => session.sessionId), ['lineage-root', 'child', 'grandchild'])
  assert.equal(body.sessions[0].origin, 'root')
  assert.equal(body.sessions[0].parentSession, null)
  assert.equal(body.sessions[0].delegationDepth, 0)
  assert.equal(body.sessions[1].origin, 'subagent')
  assert.equal(body.sessions[1].parentSession, 'lineage-root')
  assert.equal(body.sessions[1].delegationDepth, 1)
  assert.ok(
    body.sessions.every((session) => session.sessionId !== 'fork' && session.sessionId !== 'fork-child'),
    'a historical fork carries no origin, so neither it nor its subtree is history',
  )
  assert.ok(!query.reads.includes('fork'), 'the fork is never read')
})

test('a wide delegation is capped at fifty sessions', async () => {
  const descendants = []
  for (let index = 0; index < 60; index += 1) {
    descendants.push(lineageNode(`child-${index}`, { origin: 'subagent', parentSession: 'wide-root', delegationDepth: 1 }))
  }
  const query = fakeQuery({ target: 'wide-root', descendants })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'wide-root')
  assert.equal(status, 200)
  assert.equal(body.sessions.length, 50, 'the target plus forty-nine descendants')
  assert.equal(query.reads.length, 50, 'a capped walk reads only what it returns')
})

test('a blocking round crosses the wire as its call and its result, and nothing else', async () => {
  const decided = { status: 'decided', roundId: 'blocking-1', verdict: 'accept', selected: 'a', comments: [], note: '' }
  const query = fakeQuery({
    target: 'blocking-root',
    events: {
      'blocking-root': [
        callEvent(2, 'pwsh', 'call-foreign', { command: 'git status' }),
        resultEvent(3, 'call-foreign', 'clean'),
        callEvent(4, 'clarity_round', 'call-blocking', { decision: 'Which surface?', variants: [] }),
        resultEvent(6, 'call-blocking', decided),
        // A replacement is not a new answer: the fold reads append only, so the
        // history route does not send it either.
        resultEvent(7, 'call-blocking', decided, { surfaceOp: { op: 'replace', startSeq: 4, endSeq: 6 } }),
        settledEvent(8, 'unrelated-job', 'completed', 'done'),
        noticeEvent(9, 'unrelated-job', { status: 'completed' }),
      ],
    },
  })
  const route = mountRoute(query)
  const { status, body, headers } = await read(route, 'blocking-root')
  assert.equal(status, 200)
  assert.equal(headers.get('cache-control'), 'no-store', 'history is never cached by the browser')
  const [session] = body.sessions
  assert.deepEqual(session.events.map((event) => event.seq), [4, 6], 'only the clarity call and its result')
  assert.equal(session.events[0].type, 'tool/call')
  assert.equal(session.events[1].type, 'tool/result')
  assert.deepEqual(payloadOf(session.events[1]), decided, 'a settled blocking result is passed through untouched')
})

test('a non-blocking round takes its final from the job_output that belongs to it', async () => {
  const pending = { status: 'pending', roundId: 'pending-1', jobId: 'job-1', recommendation: 'b' }
  const full = {
    status: 'decided',
    roundId: 'pending-1',
    verdict: 'accept',
    selected: 'b',
    comments: [{ variantId: 'b', text: 'Keep the column.' }],
    note: 'Ship it.',
  }
  const query = fakeQuery({
    target: 'pending-root',
    events: {
      'pending-root': [
        callEvent(2, 'clarity_round', 'call-pending', { decision: 'Which surface?', blocking: false }),
        resultEvent(3, 'call-pending', pending),
        callEvent(5, 'job_output', 'call-read', { job_id: 'job-1' }),
        resultEvent(6, 'call-read', `${JSON.stringify(full)}\n[status: completed, accept]`),
        settledEvent(9, 'job-1', 'completed', 'accept'),
      ],
    },
  })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'pending-root')
  assert.equal(status, 200)
  const [session] = body.sessions
  assert.deepEqual(session.events.map((event) => event.seq), [2, 3, 9], 'call, pending result, synthesized final')
  const synthetic = session.events[2]
  assert.equal(synthetic.type, 'tool/result')
  assert.equal(synthetic.surfaceOp, 'append')
  assert.equal(synthetic.time, 9000, 'the settlement is when the answer arrived')
  assert.equal(synthetic.data.message.source.callId, 'call-pending')
  assert.equal(synthetic.data.message.isError, false)
  assert.deepEqual(payloadOf(synthetic), full, 'the collected result is the final, not a second description of it')
  assert.equal('partial' in payloadOf(synthetic), false, 'a collected result is whole, so the host adds no marker')
  const names = session.events.map((event) => event.data?.name).filter(Boolean)
  assert.ok(!names.includes('job_output'), 'the job machinery never reaches the wire')
})

test('without a collected result, the settled detail is the final, marked partial', async () => {
  const query = fakeQuery({
    target: 'detail-root',
    events: {
      'detail-root': [
        callEvent(1, 'clarity_round', 'call-a', { decision: 'Which surface?' }),
        resultEvent(2, 'call-a', { status: 'pending', roundId: 'round-a', jobId: 'job-a' }),
        settledEvent(3, 'job-a', 'completed', 'accept'),
        callEvent(4, 'clarity_test', 'call-b', { candidate: 'dirty:abc' }),
        resultEvent(5, 'call-b', { status: 'pending', roundId: 'round-b', jobId: 'job-b' }),
        settledEvent(6, 'job-b', 'completed', 'pass'),
      ],
    },
  })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'detail-root')
  assert.equal(status, 200)
  const [session] = body.sessions
  assert.deepEqual(session.events.map((event) => event.seq), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(payloadOf(session.events[2]), {
    status: 'decided',
    roundId: 'round-a',
    verdict: 'accept',
    partial: true,
  }, 'only the verdict survived, so the final says the rest is missing')
  assert.deepEqual(
    payloadOf(session.events[5]),
    { status: 'tested', roundId: 'round-b', verdict: 'pass', partial: true },
    'a real test says tested, not decided, and is partial for the same reason',
  )
  assert.equal('selected' in payloadOf(session.events[2]), false, 'the fallback invents no variant')
  assert.equal('comments' in payloadOf(session.events[2]), false, 'and no comment')
  assert.equal('note' in payloadOf(session.events[2]), false, 'and no note')
})

test('a killed job, or one that carries no detail, draws no final', async () => {
  const query = fakeQuery({
    target: 'killed-root',
    events: {
      'killed-root': [
        callEvent(1, 'clarity_round', 'call-killed', { decision: 'Which surface?' }),
        resultEvent(2, 'call-killed', { status: 'pending', roundId: 'round-killed', jobId: 'job-killed' }),
        settledEvent(3, 'job-killed', 'killed', 'cancelled by the user'),
        callEvent(4, 'clarity_round', 'call-bare', { decision: 'Which surface?' }),
        resultEvent(5, 'call-bare', { status: 'pending', roundId: 'round-bare', jobId: 'job-bare' }),
        settledEvent(6, 'job-bare', 'completed'),
      ],
    },
  })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'killed-root')
  assert.equal(status, 200)
  assert.deepEqual(
    body.sessions[0].events.map((event) => event.seq),
    [1, 2, 4, 5],
    'a round the user never answered keeps its pending result and gains nothing',
  )
  assert.equal(
    body.sessions[0].events.some((event) => event.type === 'tool/result' && payloadOf(event).partial === true),
    false,
    'not even a partial final is synthesized for a job that settled without an answer',
  )
})

test('an inlined tool-jobs notice recovers the full result', async () => {
  const full = { status: 'decided', roundId: 'notice-round', verdict: 'accept', note: 'Recovered from the notice.' }
  const query = fakeQuery({
    target: 'notice-root',
    events: {
      'notice-root': [
        callEvent(1, 'clarity_round', 'call-notice', { decision: 'Which surface?' }),
        resultEvent(2, 'call-notice', { status: 'pending', roundId: 'notice-round', jobId: 'job-notice' }),
        settledEvent(5, 'job-notice', 'completed', 'accept'),
        // The decision sentence is part of the notice's own header, and a
        // question may hold a brace: only the block carrying roundId and
        // status is the result.
        noticeEvent(6, 'job-notice', full, 'completed', 'accept', 'Which {"decoy":true} surface?'),
      ],
    },
  })
  const route = mountRoute(query)
  const { status, body } = await read(route, 'notice-root')
  assert.equal(status, 200)
  const events = body.sessions[0].events
  assert.deepEqual(events.map((event) => event.seq), [1, 2, 5], 'the notice itself is not a clarity event')
  assert.deepEqual(payloadOf(events[2]), full)
  assert.equal('partial' in payloadOf(events[2]), false, 'a notice carries the whole result, so no marker')
})

test('a result whose roundId names another round is refused as a final', async () => {
  const query = fakeQuery({
    target: 'wrong-root',
    events: {
      'wrong-root': [
        callEvent(1, 'clarity_round', 'call-wrong', { decision: 'Which surface?' }),
        resultEvent(2, 'call-wrong', { status: 'pending', roundId: 'round-right', jobId: 'job-wrong' }),
        callEvent(3, 'job_output', 'call-wrong-read', { job_id: 'job-wrong' }),
        resultEvent(4, 'call-wrong-read', JSON.stringify({ status: 'decided', roundId: 'round-other', verdict: 'accept' })),
        settledEvent(5, 'job-wrong', 'completed', 'accept'),
      ],
    },
  })
  const route = mountRoute(query)
  const { body } = await read(route, 'wrong-root')
  assert.deepEqual(payloadOf(body.sessions[0].events[2]), {
    status: 'decided',
    roundId: 'round-right',
    verdict: 'accept',
    partial: true,
  }, 'another round’s decision cannot stand in for this one; the detail-only fallback still says it is partial')
})

test('the request is refused when sessionId is absent, oversized, or not an id', async () => {
  const query = fakeQuery({})
  const route = mountRoute(query)
  for (const [label, sessionId] of [
    ['absent', undefined],
    ['empty', '   '],
    ['oversized', 'a'.repeat(201)],
    ['with a slash', 'root/../other'],
    ['with a space', 'not an id'],
    ['with a newline', 'root\nother'],
  ]) {
    const { status, body } = await read(route, sessionId)
    assert.equal(status, 400, `${label}: ${JSON.stringify(sessionId)}`)
    assert.equal(body.error.code, 'bad-request')
  }
  assert.equal(query.reads.length, 0, 'an invalid request touches no log')
})

test('a missing target is 404, a broken query is 500, and a lost child costs only itself', async () => {
  const notFound = Object.assign(new Error('no such session'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' })
  const trace404 = mountRoute(fakeQuery({ failTrace: notFound }))
  const first = await read(trace404, 'missing-root')
  assert.equal(first.status, 404)
  assert.equal(first.body.error.code, 'unknown-session')

  const trace500 = mountRoute(fakeQuery({ failTrace: new Error('the index is unavailable') }))
  const second = await read(trace500, 'broken-root')
  assert.equal(second.status, 500)
  assert.equal(second.body.error.code, 'history-failed')
  assert.doesNotMatch(second.body.error.message, /throw/i, 'the failure is answered, never rethrown to the connection')

  const targetGone = mountRoute(fakeQuery({ target: 'gone-root', events: { 'gone-root': notFound } }))
  const third = await read(targetGone, 'gone-root')
  assert.equal(third.status, 404)
  assert.equal(third.body.error.code, 'unknown-session')

  const childGone = mountRoute(
    fakeQuery({
      target: 'child-root',
      descendants: [
        lineageNode('child-lost', { origin: 'subagent', parentSession: 'child-root', delegationDepth: 1 }),
        lineageNode('child-live', { origin: 'subagent', parentSession: 'child-root', delegationDepth: 1 }),
      ],
      events: {
        'child-root': [callEvent(1, 'clarity_round', 'call-root', { decision: 'Which surface?' }), resultEvent(2, 'call-root', { status: 'decided', roundId: 'r-root', verdict: 'reject' })],
        'child-lost': new Error('the child log is corrupt'),
        'child-live': [callEvent(1, 'clarity_round', 'call-live', { decision: 'Which surface?' }), resultEvent(2, 'call-live', { status: 'decided', roundId: 'r-live', verdict: 'accept' })],
      },
    }),
  )
  const fourth = await read(childGone, 'child-root')
  assert.equal(fourth.status, 200)
  assert.deepEqual(fourth.body.sessions.map((session) => session.sessionId), ['child-root', 'child-live'])
})

test('a point observation answers an unchanged cut without materializing the log', async () => {
  const events = [
    callEvent(2, 'clarity_round', 'observe-call', { decision: 'Which surface?' }),
    resultEvent(3, 'observe-call', { status: 'decided', roundId: 'observe-round', verdict: 'accept' }),
  ]
  const query = fakeQuery({ target: 'observe-root', events: { 'observe-root': events } })
  const mounted = mountRoute(query)
  const controller = new AbortController()
  const request = new Request(`http://127.0.0.1${HISTORY_PATH}?sessionId=observe-root`, { signal: controller.signal })

  const response = await mounted.fetch(request)
  const first = { status: response.status, body: await response.json() }
  assert.equal(first.status, 200)
  assert.deepEqual(first.body.sessions[0].events.map((event) => event.seq), [2, 3])
  assert.equal(query.readCalls.length, 0, 'readSession is not the path any more')
  assert.equal(query.eventReads.length, 1, 'the log was folded once')
  assert.deepEqual(query.disposals, ['observe-root'], 'the request hands its lease back')
  assert.equal(query.traceSignals[0], request.signal, 'the trace receives the caller’s signal')
  assert.equal(query.observationOptions[0].signal, request.signal, 'and so does the observation')
  assert.equal(query.observationOptions[0].projectionMode, 'none', 'the read wants the log, not every projection')

  const second = await read(mounted, 'observe-root')
  assert.deepEqual(second.body.sessions[0].events, first.body.sessions[0].events)
  assert.equal(query.eventReads.length, 1, 'an unchanged cursor and revision never touch the lazy log')
  assert.equal(query.readCalls.length, 0, 'a cache hit reads no session at all')
  assert.deepEqual(query.disposals, ['observe-root', 'observe-root'], 'each request disposes its own lease')

  events.push(
    callEvent(5, 'clarity_round', 'observe-call-2', { decision: 'Which surface, again?' }),
    resultEvent(6, 'observe-call-2', { status: 'decided', roundId: 'observe-round-2', verdict: 'reject' }),
  )
  const third = await read(mounted, 'observe-root')
  assert.deepEqual(third.body.sessions[0].events.map((event) => event.seq), [2, 3, 5, 6], 'a moved cursor refolds')
  assert.equal(query.eventReads.length, 2, 'and only then is the log read')
})

test('a cold log rewritten under a new revision is refolded at the same cursor', async () => {
  let revision = 'rev-1'
  const query = fakeQuery({
    target: 'revision-root',
    events: {
      'revision-root': [
        callEvent(2, 'clarity_round', 'revision-call', { decision: 'Which surface?' }),
        resultEvent(3, 'revision-call', { status: 'decided', roundId: 'revision-round', verdict: 'accept' }),
      ],
    },
    revision: () => revision,
  })
  const mounted = mountRoute(query)

  await read(mounted, 'revision-root')
  assert.equal(query.eventReads.length, 1)
  await read(mounted, 'revision-root')
  assert.equal(query.eventReads.length, 1, 'the same revision and cursor is the same cut')

  revision = 'rev-2'
  await read(mounted, 'revision-root')
  assert.equal(query.eventReads.length, 2, 'a rewritten log is a new cut even when its last seq stands still')
  assert.equal(query.readCalls.length, 0)
})

test('an older harness without observeSession keeps the readSession path', async () => {
  const events = [
    callEvent(2, 'clarity_round', 'legacy-call', { decision: 'Which surface?' }),
    resultEvent(3, 'legacy-call', { status: 'decided', roundId: 'legacy-round', verdict: 'accept' }),
  ]
  const query = fakeQuery({ target: 'legacy-root', events: { 'legacy-root': events }, legacy: true })
  assert.equal(typeof query.observeSession, 'undefined', 'this is the older composition')
  const mounted = mountRoute(query)

  const first = await read(mounted, 'legacy-root')
  assert.deepEqual(first.body.sessions[0].events.map((event) => event.seq), [2, 3])
  assert.equal(query.readCalls.length, 1, 'readSession is what it has')

  const second = await read(mounted, 'legacy-root')
  assert.deepEqual(second.body.sessions[0].events, first.body.sessions[0].events)
  assert.equal(query.readCalls.length, 2, 'it re-reads as it always did, and reuses the fold by seq')
})

test('an aborted request is answered 499 and stops reading', async () => {
  // Gone before the route ran: not even the trace is asked.
  const cold = fakeQuery({ target: 'aborted-root' })
  const coldRoute = mountRoute(cold)
  const coldController = new AbortController()
  const coldRequest = new Request(`http://127.0.0.1${HISTORY_PATH}?sessionId=aborted-root`, {
    signal: coldController.signal,
  })
  coldController.abort()
  const coldResponse = await coldRoute.fetch(coldRequest)
  assert.equal(coldResponse.status, 499)
  assert.equal((await coldResponse.json()).error.code, 'history-aborted')
  assert.equal(cold.traces.length, 0, 'an aborted request reads nothing')

  // Gone while the first session was read: the rest of the tree is not walked.
  const controller = new AbortController()
  const mid = fakeQuery({
    target: 'mid-root',
    descendants: [
      lineageNode('mid-child', { origin: 'subagent', parentSession: 'mid-root', delegationDepth: 1 }),
    ],
    onRead() {
      controller.abort()
    },
  })
  const midRoute = mountRoute(mid)
  const midResponse = await read(midRoute, 'mid-root', controller.signal)
  assert.equal(midResponse.status, 499)
  assert.equal(midResponse.body.error.code, 'history-aborted')
  assert.deepEqual(mid.reads, ['mid-root'], 'the walk stops where the caller stopped waiting')
})

test('the existing API router has no history route', async () => {
  let handler
  const ctx = {
    webServer: {
      register(options) {
        handler = options.handler
        return () => {}
      },
    },
    get() {
      return undefined
    },
  }
  registerApi(ctx, new RoundStore())
  const request = Readable.from([])
  request.method = 'GET'
  request.url = '/clarity/api/history?sessionId=root'
  let status = 0
  let text = ''
  const response = {
    writeHead(value) {
      status = value
    },
    write(chunk) {
      text += chunk
    },
    end(chunk) {
      if (chunk !== undefined) text += chunk
    },
  }
  await handler(request, response)
  assert.equal(status, 404, 'the old prefix router does not grow a history route')
  assert.equal(JSON.parse(text).error.code, 'not-found')
})
