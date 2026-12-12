import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { registerApi, RoundStore } from '../index.js'

/** A 1×1 PNG, enough to prove decoding and writing. */
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

/** A fake server response that records status and body. */
function fakeResponse() {
  const response = new EventEmitter()
  response.status = 0
  response.chunks = []
  response.headers = {}
  response.writeHead = (status, headers) => {
    response.status = status
    response.headers = headers ?? {}
  }
  response.write = (text) => {
    response.chunks.push(text)
  }
  response.end = (text) => {
    if (text !== undefined) response.chunks.push(text)
  }
  return response
}

/** A fake request that is async-iterable, as the handler expects. */
function fakeRequest(method, url, body) {
  const request = Readable.from(body === undefined ? [] : [Buffer.from(body, 'utf8')])
  request.method = method
  request.url = url
  return request
}

/** Register the API on a fake webServer and return its handler. */
function mount(store, services = {}) {
  let handler
  const ctx = {
    webServer: {
      register(options) {
        handler = options.handler
        return () => {}
      },
    },
    get(name) {
      return services[name]
    },
  }
  registerApi(ctx, store)
  assert.equal(typeof handler, 'function')
  return handler
}

/** Read the JSON body a response collected. */
function json(response) {
  return JSON.parse(response.chunks.join(''))
}

test('health, round read, and decision write go through the routes', async () => {
  const store = new RoundStore()
  store.open({
    id: 'r1',
    kind: 'decision',
    sessionId: 's1',
    decision: 'A or B?',
    context: '',
    variants: [
      { id: 'a', label: 'A', html: '<h1>A</h1>', why: 'It is the smaller change.', recommended: true, cost: ['B is lost.'] },
    ],
    status: 'open',
    createdAt: Date.now(),
  })
  const handler = mount(store)

  const health = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/health'), health)
  assert.equal(health.status, 200, JSON.stringify(json(health)))
  assert.equal(json(health).ok, true)
  assert.equal(json(health).openRounds, 1)

  const read = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/round?id=r1'), read)
  assert.equal(read.status, 200)
  assert.equal(json(read).round.id, 'r1')

  const decide = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/decide',
      JSON.stringify({ roundId: 'r1', verdict: 'accept', selected: 'a', comments: [], note: '' }),
    ),
    decide,
  )
  assert.equal(decide.status, 200)
  assert.equal(json(decide).result.status, 'decided')
  assert.equal(store.get('r1').status, 'accepted')
})

test('anchored comments pass validation and malformed anchors are refused', async () => {
  const store = new RoundStore()
  const base = {
    kind: 'decision',
    sessionId: 's1',
    decision: 'A or B?',
    context: '',
    variants: [
      { id: 'a', label: 'A', html: '<h1>A</h1>', why: 'It is the smaller change.', recommended: true, cost: ['B is lost.'] },
    ],
    status: 'open',
    createdAt: Date.now(),
  }
  store.open({ ...base, id: 'r2' })
  const handler = mount(store)
  const comments = [
    {
      variantId: 'a',
      text: 'This label should say Save.',
      anchor: { kind: 'element', selector: '[data-anchor="save"]', text: 'Save' },
      artifactHash: 'a1b2c3d4',
    },
    {
      variantId: 'a',
      text: 'Too vague.',
      anchor: { kind: 'text', quote: 'Continue', prefix: 'Press ', suffix: ' to go on' },
      artifactHash: 'a1b2c3d4',
    },
    {
      variantId: 'a',
      text: 'This loop never backs off.',
      anchor: { kind: 'line', path: 'src/retry.ts', start: 12, end: 14 },
      artifactHash: 'a1b2c3d4',
    },
    { variantId: 'a', text: 'Whole variant.', anchor: { kind: 'variant' }, artifactHash: 'a1b2c3d4' },
  ]
  const accepted = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/decide',
      JSON.stringify({ roundId: 'r2', verdict: 'accept', selected: 'a', comments, note: '' }),
    ),
    accepted,
  )
  assert.equal(accepted.status, 200, JSON.stringify(json(accepted)))
  assert.deepEqual(json(accepted).result.comments, comments)
  assert.equal(json(accepted).result.comments[2].anchor.end, 14)

  store.open({ ...base, id: 'r3' })
  const badAnchor = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/decide',
      JSON.stringify({
        roundId: 'r3',
        verdict: 'accept',
        selected: 'a',
        comments: [{ variantId: 'a', text: 'No selector.', anchor: { kind: 'element', text: 'Save' } }],
      }),
    ),
    badAnchor,
  )
  assert.equal(badAnchor.status, 400)
  assert.equal(json(badAnchor).error.code, 'bad-request')
  assert.match(json(badAnchor).error.message, /selector/)

  store.open({ ...base, id: 'r4' })
  const badField = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/decide',
      JSON.stringify({
        roundId: 'r4',
        verdict: 'accept',
        selected: 'a',
        comments: [{ variantId: 'a', text: 'Extra.', anchor: { kind: 'text', quote: 'Continue', color: 'red' } }],
      }),
    ),
    badField,
  )
  assert.equal(badField.status, 400)
  assert.match(json(badField).error.message, /not allowed/)
})

test('the open-round list serves exactly what the browser must recover', async () => {
  const store = new RoundStore()
  const base = {
    kind: 'decision',
    decision: 'A or B?',
    context: '',
    variants: [
      { id: 'a', label: 'A', html: '<h1>A</h1>', why: 'It is the smaller change.', recommended: true, cost: ['B is lost.'] },
    ],
    status: 'open',
  }
  store.open({ ...base, id: 's1-a', sessionId: 's1', createdAt: 1 })
  store.open({ ...base, id: 's2-a', sessionId: 's2', createdAt: 2 })
  store.open({ ...base, id: 's1-b', sessionId: 's1', createdAt: 3 })
  store.decide('s1-a', { verdict: 'cancel', comments: [], note: '' })
  const handler = mount(store)

  const one = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds?sessionId=s1'), one)
  assert.equal(one.status, 200)
  assert.deepEqual(
    json(one).rounds.map((round) => round.id),
    ['s1-b'],
    'only this conversation, only rounds still open',
  )

  const all = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds'), all)
  assert.deepEqual(json(all).rounds.map((round) => round.id), ['s2-a', 's1-b'])
})

test('a subagent round is served to its ancestors, and to no one else', async () => {
  const store = new RoundStore()
  const base = {
    kind: 'decision',
    decision: 'A or B?',
    context: '',
    variants: [
      { id: 'a', label: 'A', html: '<h1>A</h1>', why: 'It is the smaller change.', recommended: true, cost: ['B is lost.'] },
    ],
    status: 'open',
  }
  store.open({
    ...base,
    id: 'child-a',
    sessionId: 'child',
    session: { id: 'child', parentSession: 'parent', origin: 'subagent', delegationDepth: 2, lineage: ['root', 'parent'] },
    createdAt: 1,
  })
  store.open({
    ...base,
    id: 'root-a',
    sessionId: 'root',
    session: { id: 'root', parentSession: null, origin: 'root', delegationDepth: 0, lineage: [] },
    createdAt: 2,
  })
  store.open({
    ...base,
    id: 'parent-a',
    sessionId: 'parent',
    session: { id: 'parent', parentSession: 'root', origin: 'subagent', delegationDepth: 1, lineage: ['root'] },
    createdAt: 3,
  })
  const handler = mount(store)

  const root = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds?sessionId=root'), root)
  assert.deepEqual(
    json(root).rounds.map((round) => round.id),
    ['child-a', 'root-a', 'parent-a'],
    'the root conversation sees its own rounds and every descendant’s',
  )

  const parent = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds?sessionId=parent'), parent)
  assert.deepEqual(
    json(parent).rounds.map((round) => round.id),
    ['child-a', 'parent-a'],
    'a parent sees itself and its children, never its own parent',
  )

  const child = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds?sessionId=child'), child)
  assert.deepEqual(json(child).rounds.map((round) => round.id), ['child-a'], 'a subagent sees only its own')

  const stranger = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds?sessionId=stranger'), stranger)
  assert.deepEqual(json(stranger).rounds, [], 'an unrelated conversation sees none of it')

  const all = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/rounds'), all)
  assert.deepEqual(json(all).rounds.map((round) => round.id), ['child-a', 'root-a', 'parent-a'])
})

test('a subagent round is answered by its id, once, with no session check', async () => {
  const store = new RoundStore()
  store.open({
    id: 'child-d',
    kind: 'decision',
    sessionId: 'child',
    session: { id: 'child', parentSession: 'root', origin: 'subagent', delegationDepth: 1, lineage: ['root'] },
    decision: 'A or B?',
    context: '',
    variants: [{ id: 'a', label: 'A', html: '<h1>A</h1>', why: 'It is the smaller change.', recommended: true, cost: [] }],
    status: 'open',
    createdAt: 1,
  })
  const handler = mount(store)
  const body = JSON.stringify({ roundId: 'child-d', verdict: 'accept', selected: 'a', comments: [], note: '' })

  const first = fakeResponse()
  await handler(fakeRequest('POST', '/clarity/api/decide', body), first)
  assert.equal(first.status, 200, 'the round id is the only address the route needs')
  assert.equal(json(first).result.status, 'decided')
  assert.equal(json(first).result.selected, 'a')

  const second = fakeResponse()
  await handler(fakeRequest('POST', '/clarity/api/decide', body), second)
  assert.equal(second.status, 409, 'a settled round cannot be answered twice')
  assert.equal(json(second).error.code, 'round-closed')
})

test('screenshots are written under the project and returned as paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clarity-shots-'))
  try {
    const store = new RoundStore()
    store.open(
      {
        id: 't2',
        kind: 'test',
        sessionId: 's1',
        decision: 'Real test',
        status: 'open',
        createdAt: Date.now(),
      },
      { cwd: root },
    )
    const handler = mount(store)
    const response = fakeResponse()
    await handler(
      fakeRequest(
        'POST',
        '/clarity/api/test',
        JSON.stringify({
          roundId: 't2',
          verdict: 'pass',
          observed: 'The red notice appeared once.',
          screenshots: [{ name: 'shot.png', dataUrl: PNG }],
        }),
      ),
      response,
    )
    assert.equal(response.status, 200, JSON.stringify(json(response)))
    const result = json(response).result
    assert.equal(result.screenshots.length, 1)
    assert.equal(result.screenshots[0].path, '.clarity/screenshots/t2/shot-1.png')
    const bytes = await readFile(join(root, '.clarity', 'screenshots', 't2', 'shot-1.png'))
    assert.equal(bytes.length, result.screenshots[0].bytes)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a screenshot that is not an image data URL is refused', async () => {
  const root = await mkdtemp(join(tmpdir(), 'clarity-shots-'))
  try {
    const store = new RoundStore()
    store.open(
      {
        id: 't3',
        kind: 'test',
        sessionId: 's1',
        decision: 'Real test',
        status: 'open',
        createdAt: Date.now(),
      },
      { cwd: root },
    )
    const handler = mount(store)
    const response = fakeResponse()
    await handler(
      fakeRequest(
        'POST',
        '/clarity/api/test',
        JSON.stringify({
          roundId: 't3',
          verdict: 'pass',
          observed: 'looks right',
          screenshots: [{ name: 'x.html', dataUrl: 'data:text/html;base64,PGgxPmhpPC9oMT4=' }],
        }),
      ),
      response,
    )
    assert.equal(response.status, 400)
    assert.match(json(response).error.message, /PNG, JPEG, or WebP/)
    assert.equal(store.get('t3').status, 'open', 'the round stays answerable')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('unknown rounds and malformed test bodies are refused with the API error shape', async () => {
  const store = new RoundStore()
  store.open({
    id: 't1',
    kind: 'test',
    sessionId: 's1',
    decision: 'Real test',
    status: 'open',
    createdAt: Date.now(),
  })
  const handler = mount(store)

  const unknown = fakeResponse()
  await handler(fakeRequest('GET', '/clarity/api/round?id=nope'), unknown)
  assert.equal(unknown.status, 404)
  assert.equal(json(unknown).error.code, 'unknown-round')

  const badTest = fakeResponse()
  await handler(
    fakeRequest('POST', '/clarity/api/test', JSON.stringify({ roundId: 't1', verdict: 'fail', observed: '' })),
    badTest,
  )
  assert.equal(badTest.status, 400)
  assert.equal(json(badTest).error.code, 'bad-request')

  const badAccept = fakeResponse()
  await handler(
    fakeRequest('POST', '/clarity/api/decide', JSON.stringify({ roundId: 't1', verdict: 'accept' })),
    badAccept,
  )
  assert.equal(badAccept.status, 400)
})

test('the test surface has no process endpoints', async () => {
  const store = new RoundStore()
  const handler = mount(store, {})
  for (const [method, route] of [
    ['POST', '/test/start'],
    ['POST', '/test/cancel'],
    ['GET', '/test/output'],
  ]) {
    const response = fakeResponse()
    await handler(fakeRequest(method, '/clarity/api' + route, method === 'POST' ? '{}' : undefined), response)
    assert.equal(response.status, 404, `${route} must not exist: the tab never owns a process`)
    assert.equal(json(response).error.code, 'not-found')
  }
})

test('pass and cancel need no observation, and the panel always sends the field', async () => {
  const store = new RoundStore()
  const handler = mount(store)

  /** Exactly what the panel posts: every field present, `observed` possibly empty. */
  const panelBody = (roundId, verdict) => JSON.stringify({ roundId, verdict, observed: '', screenshots: [] })
  const openGate = (id) => {
    store.open({
      id,
      kind: 'test',
      sessionId: 's1',
      candidate: 'dirty:0000000',
      prepared: { command: 'pnpm run verify', exitCode: 0, builtAt: 'now' },
      runThis: null,
      scenario: { preconditions: [], steps: [], expected: [], failureSignature: '', rollback: '' },
      status: 'open',
      createdAt: Date.now(),
    })
    // Nobody waits in this test; the route settles the round itself.
    store.wait(id).catch(() => {})
  }

  for (const verdict of ['pass', 'cancel']) {
    openGate(`t-${verdict}`)
    const response = fakeResponse()
    await handler(fakeRequest('POST', '/clarity/api/test', panelBody(`t-${verdict}`, verdict)), response)
    assert.equal(response.status, 200, `${verdict} with an empty observation: ${JSON.stringify(json(response))}`)
    assert.equal(json(response).result.observed, undefined, 'an empty observation is recorded as none')
  }

  for (const verdict of ['fail', 'blocked']) {
    openGate(`t-${verdict}`)
    const response = fakeResponse()
    await handler(fakeRequest('POST', '/clarity/api/test', panelBody(`t-${verdict}`, verdict)), response)
    assert.equal(response.status, 400, `${verdict} without an observation is refused`)
    assert.equal(json(response).error.message, 'fail and blocked need an observation')
  }

  // Whitespace is blank too: a stray space or newline left in a three-row
  // textarea means the same "I wrote nothing" as an untouched box.
  for (const verdict of ['pass', 'cancel']) {
    openGate(`w-${verdict}`)
    const response = fakeResponse()
    await handler(
      fakeRequest(
        'POST',
        '/clarity/api/test',
        JSON.stringify({ roundId: `w-${verdict}`, verdict, observed: ' \n ', screenshots: [] }),
      ),
      response,
    )
    assert.equal(response.status, 200, `${verdict} with a blank observation: ${JSON.stringify(json(response))}`)
  }

  openGate('w-fail')
  const blankFail = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/test',
      JSON.stringify({ roundId: 'w-fail', verdict: 'fail', observed: ' ', screenshots: [] }),
    ),
    blankFail,
  )
  assert.equal(blankFail.status, 400)
  assert.equal(
    json(blankFail).error.message,
    'fail and blocked need an observation',
    'a blank failure is refused as a failure, not as a bad argument',
  )

  // A non-string is still a bad argument, not "none": arguments are refused,
  // never silently dropped.
  openGate('w-number')
  const numberObserved = fakeResponse()
  await handler(
    fakeRequest(
      'POST',
      '/clarity/api/test',
      JSON.stringify({ roundId: 'w-number', verdict: 'pass', observed: 42, screenshots: [] }),
    ),
    numberObserved,
  )
  assert.equal(numberObserved.status, 400)
  assert.equal(json(numberObserved).error.message, 'observed must be a non-empty string')
})
