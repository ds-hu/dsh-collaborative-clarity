/**
 * Collaborative Clarity — host half.
 *
 * A tool opens a round, publishes it to the browser half, and then waits. The
 * browser submits a structured decision, which resolves the tool call. No
 * polling: the browser holds one SSE connection, and the wait is a promise in
 * this process.
 *
 * This file deliberately imports nothing from `@deepseek-ai/*`. The plugin is
 * installed with `link:`, so Node would resolve such imports from this checkout
 * instead of the running harness; using the `ctx` services directly keeps one
 * module identity and lets the plugin ship without a build or dependency tree.
 */

import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { lstat, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'

import { renderArtifact } from './artifacts.js'

/** The route prefix the browser half fetches from. */
export const API_PREFIX = '/clarity/api'

/**
 * The history route's exact path.
 *
 * It sits under `/api` rather than `/clarity/api` on purpose: the Connection's
 * exact Fetch registry owns `/api` routes, admits only the authenticated owner
 * Peer, and scopes the registration to the fiber that read it. The browser
 * calls it same-origin with its cookie, like every other `/api` request.
 */
export const HISTORY_PATH = '/api/clarity.history'

/** Cordis plugin name, used by loader diagnostics. */
export const name = 'collaborative-clarity'

/** Services this half needs. Both are required: a round without a waiter or a surface is not a round. */
export const inject = ['tools', 'webServer']

/** The two model-facing tool names. */
export const ROUND_TOOL = 'clarity_round'
export const TEST_TOOL = 'clarity_test'

/** Largest artifact file a round will read. */
const MAX_ARTIFACT_BYTES = 400_000

/** Screenshot limits: what one test gate will accept. */
const MAX_SCREENSHOTS = 4
const MAX_SCREENSHOT_BYTES = 8 * 1024 * 1024
const MAX_BODY_BYTES = 36 * 1024 * 1024

/** The ledger line's schema marker. A reader refuses an unknown major instead of guessing. */
const LEDGER_SCHEMA = 'clarity.ledger/1'

/** Longest accepted `archive` argument, in characters. */
const MAX_ARCHIVE_CHARS = 400

/** Largest ledger line, in UTF-8 bytes. A longer one is truncated at a field boundary. */
const MAX_LEDGER_BYTES = 8 * 1024

/** How much of a ledger's tail the duplicate check reads. */
const LEDGER_TAIL_BYTES = 256 * 1024

/**
 * The rules, published as an always-on system section.
 *
 * They sit in the policy region rather than inside the tool description: the
 * model meets them while deciding what to do, not while scanning a schema. The
 * description keeps the mechanism, so each rule is stated in one place only.
 */
export const GUIDANCE_SECTION = 'clarity:guidance'
export const GUIDANCE_ORDER = 2950
export const GUIDANCE_TEXT = [
  'Open a clarity_round when a request leaves a visual or behavioural choice open — "make it nicer", "A or B", which layout — or when it criticises something already rendered: show the choice, say which variant you recommend, and wait, before writing any implementation.',
  'Open one blocking round before you build a core that is not yet decided — a new mechanism, a data model, a flow that is hard to undo — and let the artifact be that core: data flow, invariants, failure modes. A wrong core is the expensive kind of wrong; a wrong surface can be revised. When the request has already fixed the shape, there is nothing to decide: build it.',
  'Blocking is the default. When the backend can proceed without the answer, pass blocking: false: the call returns at once with the round and job ids, and the decision arrives as a background job completion you collect with job_output; if the backend was ready first, implement the recommended variant and say so, and if the decision rejects it, take the change back out. A subagent\'s background round is held until the user answers because the job would be cancelled if the subagent is disposed first; the result carries downgraded: true. For a genuinely background round, open it from the root conversation. The tab shows one round at a time, newest first: a second open round waits behind the visible one, so do not open two expecting both on screen.',
  'Once a direction is accepted, finish the work and report — do not call it tested until a clarity_test gate passes, because a green contract run is not a person running the scenario. Do not open a round to confirm a decided thing, to ask permission, or to split one task into approvals. One decision per round.',
  'A summary is derived, not remembered: before you compress a round or a document into prose — a record, a changelog line, a report — re-read the final draft at the path it names, because it may have changed since the round closed; never summarize the version you remember. The draft is also one description among several: make the other documents, comments and user-facing text agree with it in the same pass — a sentence that still describes the old shape is a conflict to fix, not a leftover.',
].join('\n\n')

/** One variant the user can choose. */
const VARIANT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', description: 'Stable id used in the result; "a" and "b" are conventional.' },
    label: { type: 'string', description: 'The label shown above the artifact. Defaults to the file name.' },
    path: {
      type: 'string',
      description:
        'The artifact file, relative to the session working directory. `.html` renders as a document, Markdown as prose, and every other text file as numbered source whose lines can be annotated.',
    },
    note: { type: 'string', description: 'One sentence of framing shown under the label.' },
    real: { type: 'array', items: { type: 'string' }, description: 'What this artifact actually is.' },
    mocked: { type: 'array', items: { type: 'string' }, description: 'What is faked.' },
    omitted: { type: 'array', items: { type: 'string' }, description: 'What is deliberately not shown.' },
    why: {
      type: 'string',
      description: 'One sentence arguing for this variant. Every variant carries its own why.',
    },
    recommended: {
      type: 'boolean',
      description: 'Exactly one variant sets this true; it is the round recommendation.',
    },
    cost: {
      type: 'array',
      items: { type: 'string' },
      description: 'What taking this variant costs, one line each. Shown inside its card, above the fidelity rows.',
    },
  },
  required: ['id', 'path'],
}

/** The fields a variant may carry — the same list the schema declares. */
const VARIANT_FIELDS = ['id', 'label', 'path', 'note', 'real', 'mocked', 'omitted', 'why', 'recommended', 'cost']

/**
 * Where a comment points inside an artifact.
 *
 * `variant` is the whole draft; the other three name a location so the agent does
 * not have to infer which element, phrase, or line the user meant.
 */
const ANCHOR_SCHEMA = {
  oneOf: [
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['element'] },
        selector: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['kind', 'selector'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['text'] },
        quote: { type: 'string' },
        prefix: { type: 'string' },
        suffix: { type: 'string' },
      },
      required: ['kind', 'quote'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['line'] },
        path: { type: 'string' },
        start: { type: 'number' },
        end: { type: 'number' },
      },
      required: ['kind', 'path', 'start', 'end'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        kind: { type: 'string', enum: ['variant'] },
      },
      required: ['kind'],
    },
  ],
}

/** One comment the user attached to a variant (or to the round when variantId is absent). */
const COMMENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    variantId: { type: 'string' },
    text: { type: 'string' },
    anchor: ANCHOR_SCHEMA,
    artifactHash: { type: 'string' },
  },
  required: ['text'],
}

/** The canonical result of either tool. */
const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    status: { type: 'string', enum: ['pending', 'decided', 'tested', 'cancelled'] },
    roundId: { type: 'string' },
    jobId: { type: 'string' },
    downgraded: {
      type: 'boolean',
      description:
        'True when a subagent asked for blocking:false and the call was held for the answer instead: the decision is in this result.',
    },
    recommendation: { type: 'string' },
    verdict: { type: 'string', enum: ['accept', 'revise', 'reject', 'pass', 'fail', 'blocked'] },
    selected: {
      type: 'string',
      description: 'The variant an accept accepted or a revise revises. Absent on reject and cancel, which name no variant.',
    },
    comments: { type: 'array', items: COMMENT_SCHEMA },
    note: { type: 'string' },
    observed: { type: 'string' },
    screenshots: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          bytes: { type: 'number' },
        },
      },
    },
    archive: {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        duplicate: {
          type: 'boolean',
          description: 'True when an identical line for this round was already in the ledger; nothing was appended.',
        },
        code: {
          type: 'string',
          enum: ['archive-write', 'archive-conflict'],
          description:
            'Why nothing was appended: the ledger could not be written, or this round already settled with a different result.',
        },
      },
      required: ['ok'],
      description:
        'The outcome of the ledger append. Absent when the round carried no archive argument. A failure here never changes the user’s verdict.',
    },
    reason: { type: 'string' },
  },
  required: ['status', 'roundId'],
}

/**
 * The in-process round store.
 *
 * A round is ephemeral by design: its durable record is the decision in the
 * session log. Persisting the HTML would make a stale surface survive a restart.
 */
export class RoundStore {
  constructor() {
    /** @type {Map<string, object>} */
    this.rounds = new Map()
    /** @type {Map<string, object>} */
    this.waiters = new Map()
    /** @type {Set<import('node:http').ServerResponse>} */
    this.clients = new Set()
    /**
     * What a round's settle needs but the browser must never see, by round id.
     *
     * The ledger directory and the round's working directory are both filesystem
     * paths: one is where the receipt is written, the other is where it happened.
     * Neither belongs on the round object, which `/clarity/api` and the SSE
     * stream publish, so both live in this side table instead.
     * @type {Map<string, {archive?: string, cwd?: string}>}
     */
    this.settlements = new Map()
  }

  /**
   * Publish one round and notify the connected browser.
   * @param {object} round - the round to publish.
   * @param {{archive?: string | null, cwd?: string | null}} [options] - settle-side paths, never published.
   * @returns {object} the same round.
   */
  open(round, options = {}) {
    this.rounds.set(round.id, round)
    const settings = options !== null && typeof options === 'object' ? options : {}
    const archive = typeof settings.archive === 'string' && settings.archive !== '' ? settings.archive : undefined
    const cwd = typeof settings.cwd === 'string' && settings.cwd !== '' ? settings.cwd : undefined
    if (archive !== undefined || cwd !== undefined) this.settlements.set(round.id, { archive, cwd })
    this.broadcast('round', round)
    return round
  }

  /**
   * The working directory a round was opened with.
   *
   * It is kept off the round because the round is published; the screenshot
   * writer asks for it explicitly instead.
   * @param {string} roundId - the round id.
   * @returns {string} the directory, or the process directory when none was recorded.
   */
  cwdOf(roundId) {
    const settlement = this.settlements.get(roundId)
    if (settlement !== undefined && typeof settlement.cwd === 'string' && settlement.cwd !== '') return settlement.cwd
    return process.cwd()
  }

  /**
   * Read one round.
   * @param {string} id - the round id.
   * @returns {object | undefined} the round.
   */
  get(id) {
    return this.rounds.get(id)
  }

  /**
   * Every round still waiting for an answer.
   * @returns {object[]} open rounds, oldest first.
   */
  openRounds() {
    return [...this.rounds.values()]
      .filter((round) => round.status === 'open')
      .sort((a, b) => a.createdAt - b.createdAt)
  }

  /**
   * Wait for the user to answer one round.
   * @param {string} roundId - the round to wait on.
   * @param {AbortSignal | undefined} signal - the tool call's cancellation.
   * @returns {Promise<object>} the result handed back to the model.
   */
  wait(roundId, signal) {
    return new Promise((resolve) => {
      const entry = { resolve, signal, onAbort: undefined }
      const onAbort = () => {
        if (this.waiters.get(roundId) !== entry) return
        this.waiters.delete(roundId)
        signal?.removeEventListener('abort', onAbort)
        // The caller is gone, so nobody can collect this round: close it and
        // tell the browser, or it stays on screen (and in `/rounds`) forever.
        this.abandon(roundId, 'the tool call was aborted')
        resolve({ status: 'cancelled', roundId, reason: 'the tool call was aborted' })
      }
      entry.onAbort = onAbort
      this.waiters.set(roundId, entry)
      if (signal?.aborted) {
        this.waiters.delete(roundId)
        this.abandon(roundId, 'the tool call was aborted')
        resolve({ status: 'cancelled', roundId, reason: 'the tool call was aborted' })
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  /**
   * Resolve one waiter, if it is still waiting.
   *
   * This is the one place a settled result passes through, so it is where the
   * ledger line is appended: both a browser verdict (`decide` / `test`) and the
   * job that collects a non-blocking round see the result only after this runs.
   * A cancelled result is not a decision and writes nothing.
   * @param {string} roundId - the round to settle.
   * @param {object} value - the result to hand the model.
   * @returns {void}
   */
  settle(roundId, value) {
    const round = this.rounds.get(roundId)
    const settlement = this.settlements.get(roundId)
    if (
      round !== undefined &&
      settlement !== undefined &&
      typeof settlement.archive === 'string' &&
      (value.status === 'decided' || value.status === 'tested')
    ) {
      value.archive = appendLedgerLine(settlement.archive, ledgerLineOf(round, value, settlement))
    }
    const entry = this.waiters.get(roundId)
    if (entry === undefined) return
    this.waiters.delete(roundId)
    entry.signal?.removeEventListener('abort', entry.onAbort)
    entry.resolve(value)
  }

  /**
   * Record a decision and resolve the waiting tool call.
   * @param {string} roundId - the round id.
   * @param {object} payload - sanitised verdict, selected, comments, note.
   * @returns {object} the canonical result.
   */
  decide(roundId, payload) {
    const round = this.requireOpen(roundId)
    // `selected` answers "which one", a question only accept and revise ask. A
    // reject covers every variant and a cancel covers none, so a selection
    // travelling with them read as "the user chose this, and rejected it".
    const picks = payload.verdict === 'accept' || payload.verdict === 'revise'
    const value = {
      status: payload.verdict === 'cancel' ? 'cancelled' : 'decided',
      roundId,
      ...(payload.verdict === 'cancel' ? { reason: 'the user cancelled the round' } : { verdict: payload.verdict }),
      ...(picks && payload.selected !== undefined ? { selected: payload.selected } : {}),
      ...(payload.comments.length === 0 ? {} : { comments: payload.comments }),
      ...(payload.note === '' ? {} : { note: payload.note }),
    }
    round.status = payload.verdict === 'accept' ? 'accepted' : payload.verdict === 'cancel' ? 'cancelled' : payload.verdict
    round.result = value
    this.settle(roundId, value)
    this.broadcast('decided', { roundId, status: round.status })
    round.onSettled?.(value)
    return value
  }

  /**
   * Record a real-test verdict and resolve the waiting tool call.
   * @param {string} roundId - the round id.
   * @param {object} payload - sanitised verdict, observed text, and screenshot paths.
   * @returns {object} the canonical result.
   */
  test(roundId, payload) {
    const round = this.requireOpen(roundId)
    if (payload.verdict === 'cancel') {
      // The tab's exit from a gate it will not finish: no verdict, round closed.
      const cancelled = { status: 'cancelled', roundId, reason: 'the user cancelled the test' }
      round.status = 'cancelled'
      round.result = cancelled
      this.settle(roundId, cancelled)
      this.broadcast('decided', { roundId, status: 'cancelled' })
      round.onSettled?.(cancelled)
      return cancelled
    }
    const value = {
      status: 'tested',
      roundId,
      verdict: payload.verdict,
      ...(payload.observed === '' ? {} : { observed: payload.observed }),
      ...(payload.screenshots === undefined || payload.screenshots.length === 0
        ? {}
        : { screenshots: payload.screenshots }),
    }
    round.status = 'tested'
    round.result = value
    this.settle(roundId, value)
    this.broadcast('tested', { roundId, status: 'tested' })
    round.onSettled?.(value)
    return value
  }

  /**
   * Cancel a round that no browser decision is resolving.
   *
   * Used by a backgrounded round whose job was killed: the job is the caller,
   * so it marks the round cancelled and notifies the browser, without waiting
   * for a modal that may never come.
   * @param {string} roundId - the round id.
   * @param {string} reason - why it was cancelled.
   * @returns {object | undefined} the canonical cancelled result.
   */
  abandon(roundId, reason = 'the round was cancelled') {
    const round = this.rounds.get(roundId)
    if (round === undefined || round.status !== 'open') return undefined
    const value = { status: 'cancelled', roundId, reason }
    round.status = 'cancelled'
    round.result = value
    round.onAbandoned?.(reason)
    this.settle(roundId, value)
    this.broadcast('decided', { roundId, status: 'cancelled' })
    return value
  }

  /**
   * Throw a stable error when a round is missing or no longer answerable.
   * @param {string} roundId - the round id.
   * @returns {object} the open round.
   */
  requireOpen(roundId) {
    const round = this.rounds.get(roundId)
    if (round === undefined) throw new HttpError(404, 'unknown-round', `unknown round: ${roundId}`)
    if (round.status !== 'open') throw new HttpError(409, 'round-closed', `round is already ${round.status}`)
    return round
  }

  /**
   * Attach one SSE client and keep it alive until it disconnects.
   * @param {import('node:http').ServerResponse} res - the response to stream on.
   * @returns {void}
   */
  subscribe(res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 1000\n\n')
    this.clients.add(res)
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n')
      } catch {
        cleanup()
      }
    }, 25_000)
    const cleanup = () => {
      clearInterval(ping)
      this.clients.delete(res)
    }
    res.on('close', cleanup)
    res.on('error', cleanup)
  }

  /**
   * Send one named event to every connected browser.
   * @param {string} event - the SSE event name.
   * @param {object} data - the JSON payload.
   * @returns {void}
   */
  broadcast(event, data) {
    for (const res of [...this.clients]) {
      try {
        sendEvent(res, event, data)
      } catch {
        this.clients.delete(res)
      }
    }
  }

  /** Close every stream and release every waiter when the plugin unloads. */
  close() {
    for (const round of this.rounds.values()) {
      if (round.status === 'open') round.onAbandoned?.('the plugin was unloaded')
    }
    for (const res of [...this.clients]) {
      try {
        res.end()
      } catch {
        // The connection is already gone.
      }
    }
    this.clients.clear()
    for (const roundId of [...this.waiters.keys()]) {
      this.settle(roundId, { status: 'cancelled', roundId, reason: 'the plugin was unloaded' })
    }
  }
}

/** One HTTP failure with a code the client can show. */
class HttpError extends Error {
  /**
   * @param {number} status - HTTP status.
   * @param {string} code - stable machine code.
   * @param {string} message - human message.
   */
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

// --- the decision ledger -----------------------------------------------------
//
// One thin line per settled round, appended to `<dir>/ledger.jsonl` at settle.
// It is a receipt, not a second record: it names the files the round showed, the
// hash each had when the round read it, the user's verdict, and the hash of the
// result the tool returned. Nothing in this plugin reads it back — deleting the
// ledger changes nothing the tab shows — and it duplicates no record, so
// invariant 7 is untouched.

/**
 * A refusal at the `archive` argument boundary.
 *
 * The message carries the stable code because a thrown tool error crosses the
 * registry as text; the code on the error is for a host that can read it.
 * @param {string} code - `archive-outside` or `archive-missing`.
 * @param {string} message - the refusal, naming `arguments.archive`.
 * @returns {Error} the error to throw.
 */
function archiveError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

/**
 * Validate the tools' optional `archive` argument and resolve its directory.
 *
 * The rule is containment, not relativity: the directory and its
 * `ledger.jsonl` must resolve under the round's working directory, before and
 * after `realpath`, so `..`, an absolute path outside that directory, a drive
 * letter and a UNC prefix are all refused by the same check. The directory must
 * already exist — the host creates nothing for an argument — and the host
 * creates no ledger file either until a round actually settles.
 *
 * @param {unknown} value - the raw argument; `undefined` when the model omitted it.
 * @param {string} cwd - the tool call's working directory.
 * @returns {Promise<string | null>} the real ledger directory, or null when the argument is absent.
 */
async function archiveDirectoryOf(value, cwd) {
  if (value === undefined) return null
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('arguments.archive must be a non-empty string')
  }
  if (value.length > MAX_ARCHIVE_CHARS) {
    throw new Error(`arguments.archive is too long (max ${MAX_ARCHIVE_CHARS} characters)`)
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('arguments.archive must not contain a NUL or control character')
  }

  // The lexical check first: `..`, an absolute path outside the working
  // directory, a drive letter and a UNC prefix are refused even when the path
  // does not exist, so a typo cannot become a different code.
  const lexicalBase = resolve(cwd)
  const requested = resolve(cwd, value)
  if (!isInsideDirectory(lexicalBase, requested) || !isInsideDirectory(lexicalBase, join(requested, 'ledger.jsonl'))) {
    throw archiveError(
      'archive-outside',
      `arguments.archive must stay inside the working directory (archive-outside): ${value}`,
    )
  }

  const directory = await realDirectoryOrNull(requested)
  if (directory === null) {
    throw archiveError('archive-missing', `arguments.archive must name an existing directory (archive-missing): ${value}`)
  }
  // Then the real check: a symlinked working directory is compared by its real
  // path too, so a legitimate archive under it is not refused, while a symlink
  // that escapes the worktree is.
  const base = await realDirectory(cwd)
  if (!isInsideDirectory(base, directory) || !isInsideDirectory(base, join(directory, 'ledger.jsonl'))) {
    throw archiveError(
      'archive-outside',
      `arguments.archive must stay inside the working directory (archive-outside): ${value}`,
    )
  }

  let stats
  try {
    stats = await stat(directory)
  } catch {
    stats = null
  }
  if (stats === null || !stats.isDirectory()) {
    throw archiveError('archive-missing', `arguments.archive must name an existing directory (archive-missing): ${value}`)
  }
  if (!(await ledgerStaysInside(base, join(directory, 'ledger.jsonl')))) {
    throw archiveError(
      'archive-outside',
      `arguments.archive must keep its ledger inside the working directory (archive-outside): ${value}`,
    )
  }
  return directory
}

/**
 * The real path of a directory, falling back to its resolved spelling.
 * @param {string} directory - the directory.
 * @returns {Promise<string>} its real path when it can be read.
 */
async function realDirectory(directory) {
  try {
    return await realpath(directory)
  } catch {
    return resolve(directory)
  }
}

/**
 * The real path of a directory, or null when it cannot be resolved.
 * @param {string} directory - the directory.
 * @returns {Promise<string | null>} the real path.
 */
async function realDirectoryOrNull(directory) {
  try {
    return await realpath(directory)
  } catch {
    return null
  }
}

/**
 * Whether a path is inside a directory, by the platform's own path rules.
 * @param {string} base - the containing directory.
 * @param {string} target - the candidate path.
 * @returns {boolean} true when it resolves inside (or is) `base`.
 */
function isInsideDirectory(base, target) {
  const difference = relative(base, target)
  return (
    difference === '' ||
    (!isAbsolute(difference) && difference !== '..' && !difference.startsWith(`..${sep}`))
  )
}

/**
 * Whether the ledger file itself still resolves inside the working directory.
 *
 * An absent file is fine — the settle creates it. A symlink is checked through
 * `realpath`, and a broken one is refused rather than followed: writing through
 * it would create the file wherever it points, which is exactly the escape the
 * containment rule exists to stop.
 * @param {string} base - the working directory's real path.
 * @param {string} ledger - the ledger file path.
 * @returns {Promise<boolean>} true when the ledger stays inside.
 */
async function ledgerStaysInside(base, ledger) {
  try {
    return isInsideDirectory(base, await realpath(ledger))
  } catch (error) {
    if (error?.code !== 'ENOENT') return false
    try {
      await lstat(ledger)
      return false
    } catch (second) {
      return second?.code === 'ENOENT'
    }
  }
}

/**
 * Serialise a value as canonical JSON: UTF-8, object keys sorted, no
 * insignificant whitespace, arrays in order.
 * @param {unknown} value - the value to serialise.
 * @returns {string} its canonical JSON.
 */
function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item === undefined ? null : item)).join(',')}]`
  }
  const fields = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
  return `{${fields.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
}

/**
 * The result a ledger line hashes: the settle value without the archive outcome.
 *
 * `archive` describes the write, not the decision, and it differs between a
 * first write and a retried one (`ok:true` versus `duplicate:true`); hashing it
 * would make every retry a false conflict. A held subagent's tool result carries
 * `downgraded` (added after the wait), and the log entry the fold reads carries
 * it too, so a round that will say so is hashed with it.
 * @param {object} round - the settled round.
 * @param {object} result - the settle value.
 * @returns {object} the value a retry can reproduce.
 */
function ledgerResultOf(round, result) {
  if (result === null || typeof result !== 'object') return result
  const { archive: _archive, ...rest } = result
  if (round !== null && typeof round === 'object' && round.downgraded === true) return { ...rest, downgraded: true }
  return rest
}

/**
 * One line's worth of a settle.
 *
 * Artifact hashes come from the round, which took them when it read the bytes
 * (invariant 2's files); the ledger never re-reads an artifact at settle, so an
 * artifact edited after the round opened is still described by what the user
 * saw. A missing hash is written as `null`, never invented.
 *
 * @param {object} round - the settled round.
 * @param {object} result - the canonical result.
 * @param {{cwd?: string}} settlement - the settle-side paths kept off the round.
 * @returns {object} the line, fitted to the 8 KiB cap.
 */
function ledgerLineOf(round, result, settlement) {
  const kind = round.kind === 'test' ? 'test' : 'decision'
  const session = round.session !== null && typeof round.session === 'object' ? round.session : {}
  const createdAt = Number.isFinite(round.createdAt) ? round.createdAt : Date.now()
  const cwd = settlement !== null && typeof settlement === 'object' ? settlement.cwd : undefined
  const line = {
    schema: LEDGER_SCHEMA,
    id: typeof round.id === 'string' ? round.id : '',
    kind,
    outcome: typeof result.status === 'string' ? result.status : null,
    // What the round asked. A decision round's own sentence; a test gate's
    // `decision` is already `Real test: <candidate>`, so both kinds answer
    // "what was decided" without a second field.
    question: typeof round.decision === 'string' ? round.decision : '',
    verdict: typeof result.verdict === 'string' ? result.verdict : null,
    selected: typeof result.selected === 'string' ? result.selected : null,
    note: typeof result.note === 'string' ? result.note : '',
    observed: typeof result.observed === 'string' ? result.observed : '',
    comments: ledgerCommentsOf(result.comments),
    artifacts: kind === 'test' ? [] : ledgerArtifactsOf(round.variants),
    screenshots: ledgerScreenshotsOf(result.screenshots),
    session: {
      id:
        typeof session.id === 'string' && session.id !== ''
          ? session.id
          : typeof round.sessionId === 'string'
            ? round.sessionId
            : '',
      origin: session.origin === 'subagent' ? 'subagent' : 'root',
      parentSession:
        typeof session.parentSession === 'string' && session.parentSession !== '' ? session.parentSession : null,
    },
    cwd: typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd(),
    openedAt: new Date(createdAt).toISOString(),
    decidedAt: new Date().toISOString(),
    resultHash: `sha256:${createHash('sha256').update(canonicalJson(ledgerResultOf(round, result)), 'utf8').digest('hex')}`,
    partial: result.partial === true,
  }
  return fitLedgerLine(line)
}

/**
 * The ledger's comment shape: which variant, which part of it, which render it
 * was written against, and the words.
 * @param {unknown} value - the result's comments.
 * @returns {{variant: string | null, anchor: object | null, artifactHash: string | null, text: string}[]} the comments.
 */
function ledgerCommentsOf(value) {
  if (!Array.isArray(value)) return []
  return value.map((comment) => {
    const record = comment !== null && typeof comment === 'object' ? comment : {}
    return {
      variant: typeof record.variantId === 'string' ? record.variantId : null,
      anchor: record.anchor !== null && typeof record.anchor === 'object' ? record.anchor : null,
      artifactHash: typeof record.artifactHash === 'string' ? record.artifactHash : null,
      text: typeof record.text === 'string' ? record.text : '',
    }
  })
}

/**
 * The ledger's artifact shape: position, the path the round recorded, and the
 * hash it took when it read the bytes.
 * @param {unknown} value - the round's variants.
 * @returns {{position: number, path: string, sha256: string | null}[]} the artifacts.
 */
function ledgerArtifactsOf(value) {
  if (!Array.isArray(value)) return []
  return value.map((variant, index) => {
    const record = variant !== null && typeof variant === 'object' ? variant : {}
    return {
      position: index + 1,
      path: typeof record.source === 'string' ? record.source : '',
      sha256: typeof record.sha256 === 'string' ? record.sha256 : null,
    }
  })
}

/**
 * Screenshot paths only; the host copies no image into the ledger.
 * @param {unknown} value - the result's screenshots.
 * @returns {string[]} their paths.
 */
function ledgerScreenshotsOf(value) {
  if (!Array.isArray(value)) return []
  const paths = []
  for (const shot of value) {
    if (typeof shot === 'string' && shot !== '') paths.push(shot)
    else if (shot !== null && typeof shot === 'object' && typeof shot.path === 'string' && shot.path !== '') {
      paths.push(shot.path)
    }
  }
  return paths
}

/**
 * The UTF-8 size of a line as it will be written.
 * @param {object} line - the line.
 * @returns {number} its byte count.
 */
function ledgerBytes(line) {
  return Buffer.byteLength(JSON.stringify(line), 'utf8')
}

/**
 * Fit a line to the 8 KiB cap by dropping whole fields or whole comments.
 *
 * The user's comments are the one field that can legitimately be enormous, so
 * they are trimmed from the tail first, one whole comment at a time — never cut
 * inside a string, so the line stays valid JSON. The marker says the record is
 * short, and nothing that remains is invented.
 * @param {object} line - the full line.
 * @returns {object} the line, with `truncated: true` only when something was dropped.
 */
function fitLedgerLine(line) {
  if (ledgerBytes(line) <= MAX_LEDGER_BYTES) return line
  const marked = (candidate) => ({ ...candidate, truncated: true })
  const fits = (candidate) => ledgerBytes(marked(candidate)) <= MAX_LEDGER_BYTES

  const fitted = { ...line, comments: line.comments.slice() }
  while (fitted.comments.length > 0 && !fits(fitted)) fitted.comments.pop()
  if (fits(fitted)) return marked(fitted)

  fitted.note = ''
  fitted.observed = ''
  if (fits(fitted)) return marked(fitted)
  fitted.screenshots = []
  if (fits(fitted)) return marked(fitted)
  fitted.artifacts = []
  if (fits(fitted)) return marked(fitted)
  // Last resort: drop optional fields, keeping what makes the line checkable —
  // the schema, the round, the verdict and the result hash.
  for (const key of ['session', 'cwd', 'openedAt', 'decidedAt']) {
    delete fitted[key]
    if (fits(fitted)) return marked(fitted)
  }
  return marked(fitted)
}

/**
 * Append one line to a ledger, deduplicating and detecting conflicts first.
 *
 * The tail check reads at most the last 256 KiB and parses lines backwards; an
 * unparseable line is skipped, so a torn tail costs one entry, not the file. The
 * append itself is one `O_APPEND` write of one line — no lock, because there is
 * none to take across two worktrees. A failed write returns a value and leaves
 * the verdict alone.
 *
 * @param {string} directory - the ledger directory, already validated.
 * @param {object} line - the line to write.
 * @returns {{ok: boolean, duplicate?: boolean, code?: string}} the archive outcome.
 */
function appendLedgerLine(directory, line) {
  const text = JSON.stringify(line)
  try {
    const ledger = join(directory, 'ledger.jsonl')
    const tail = ledgerTailOf(ledger)
    if (tail !== null) {
      const existing = ledgerEntryFor(tail, line.id)
      if (existing !== null) {
        if (existing.resultHash === line.resultHash) return { ok: true, duplicate: true }
        return { ok: false, code: 'archive-conflict' }
      }
    }
    // A torn tail is its own line: separating it keeps the new line parseable
    // instead of gluing two objects into one unreadable one.
    const separator = tail !== null && tail.text !== '' && !tail.text.endsWith('\n') ? '\n' : ''
    appendFileSync(ledger, `${separator}${text}\n`, { encoding: 'utf8', flag: 'a' })
    return { ok: true }
  } catch {
    return { ok: false, code: 'archive-write' }
  }
}

/**
 * Read the tail of a ledger, or null when it does not exist yet.
 * @param {string} ledger - the ledger file.
 * @returns {{text: string, partialFirstLine: boolean} | null} the tail and whether it starts mid-line.
 */
function ledgerTailOf(ledger) {
  let handle
  try {
    handle = openSync(ledger, 'r')
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
  try {
    const size = fstatSync(handle).size
    const start = Math.max(0, size - LEDGER_TAIL_BYTES)
    const length = size - start
    if (length === 0) return { text: '', partialFirstLine: start > 0 }
    const buffer = Buffer.allocUnsafe(length)
    let read = 0
    while (read < length) {
      const count = readSync(handle, buffer, read, length - read, start + read)
      if (count === 0) break
      read += count
    }
    return { text: buffer.subarray(0, read).toString('utf8'), partialFirstLine: start > 0 }
  } finally {
    closeSync(handle)
  }
}

/**
 * Find the newest parseable line for one round in a ledger tail.
 * @param {{text: string, partialFirstLine: boolean}} tail - the tail read.
 * @param {string} id - the round id to look for.
 * @returns {object | null} the recorded line, or null when this round is new.
 */
function ledgerEntryFor(tail, id) {
  const lines = tail.text.split('\n')
  if (tail.partialFirstLine && lines.length > 0) lines.shift()
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const raw = lines[index].trim()
    if (raw === '') continue
    let entry
    try {
      entry = JSON.parse(raw)
    } catch {
      continue
    }
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
    if (entry.id === id) return entry
  }
  return null
}

/**
 * Publish the timing rule into the system prompt.
 *
 * The prompt service is read without an inject requirement, so a composition
 * without it keeps the tools and loses only the section.
 * @param {object} ctx - the plugin context.
 * @returns {() => void} the disposer.
 */
export function registerGuidance(ctx) {
  const systemPrompt = ctx.get('systemPrompt')
  if (systemPrompt === undefined || typeof systemPrompt.section !== 'function') return () => {}
  return systemPrompt.section({ name: GUIDANCE_SECTION, order: GUIDANCE_ORDER, text: GUIDANCE_TEXT })
}

/** Cap on sessions one history read walks: the conversation plus its subagent descendants. */
const MAX_HISTORY_SESSIONS = 50

/** Cap on clarity events one session sends, so a very long log stays bounded. */
const MAX_HISTORY_EVENTS = 2_000

/** Cap on sessions whose folded events are remembered between reads. */
const MAX_HISTORY_CACHE = 32

/** A session id the route accepts: bounded, and no character a URL or a log path treats specially. */
const HISTORY_SESSION_ID = /^[A-Za-z0-9._:-]{1,200}$/

/** The tool that collects a background job's result. */
const JOB_OUTPUT_TOOL = 'job_output'

/**
 * Folded clarity events per session, keyed by the observation cut they covered.
 *
 * The cut is checked on every request — a new event arrives, and the browser
 * must never read a stale tail — but checking it is cheap: `observeSession`
 * answers a header, a cursor and a revision without materializing the log, and
 * only a moved cursor (or a cold log rewritten under a new revision) refolds.
 * An entry is `{ cursor, revision, events }`, where `events` is the folded
 * array the route sends — never the observation's own lazy log.
 */
const historyCache = new Map()

/**
 * Register the read-only history route the browser half fetches.
 *
 * `sessionQuery` is mounted by dsh-base but is not a required service of this
 * plugin: a composition without it keeps every other surface and loses only
 * history. The inject arena owns the registration, so unloading the plugin —
 * or the service — removes the exact route with it.
 *
 * @param {object} ctx - the plugin context.
 * @returns {void}
 */
export function registerHistoryRoute(ctx) {
  if (ctx === null || typeof ctx !== 'object' || typeof ctx.inject !== 'function') return
  ctx.inject(['connection', 'sessionQuery'], (arena) => {
    const { connection, sessionQuery } = arena ?? {}
    if (connection === null || typeof connection !== 'object') return
    if (connection.fetch === null || typeof connection.fetch !== 'object') return
    if (typeof connection.fetch.register !== 'function') return
    if (sessionQuery === null || typeof sessionQuery !== 'object') return
    if (typeof sessionQuery.traceSession !== 'function' || typeof sessionQuery.readSession !== 'function') return
    return connection.fetch.register({
      path: HISTORY_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: (request) => readHistory(sessionQuery, request),
    })
  })
}

/**
 * Answer one history request.
 *
 * The request names a conversation; the answer is that conversation followed by
 * every subagent below it. A historical fork carries `parentSession` but no
 * `origin`, so it — and its whole subtree — is not part of this conversation's
 * history: a fork is a different branch of the same work, not a delegate.
 *
 * The caller's signal is checked before the trace and around every session read,
 * and handed to both services: a tab that has moved on must not keep a fifty-
 * session walk alive, and `observeSession` cancels a cold stat on the same signal.
 *
 * @param {object} sessionQuery - the `sessionQuery` service.
 * @param {Request} request - the exact Fetch request.
 * @returns {Promise<Response>} the JSON answer; failures are answered, never thrown.
 */
async function readHistory(sessionQuery, request) {
  try {
    const signal = request.signal
    if (isHistoryAborted(signal)) return historyAborted()
    const sessionId = (new URL(request.url).searchParams.get('sessionId') ?? '').trim()
    if (!HISTORY_SESSION_ID.test(sessionId)) {
      return historyResponse(400, {
        error: {
          code: 'bad-request',
          message: 'sessionId must be 1-200 characters of A-Z, a-z, 0-9, ".", "_", ":", "-"',
        },
      })
    }

    let trace
    try {
      trace = await sessionQuery.traceSession(sessionId, signal)
    } catch (error) {
      if (isHistoryAborted(signal)) return historyAborted()
      return historyFailure(error)
    }
    if (isHistoryAborted(signal)) return historyAborted()

    const ids = [sessionId]
    collectHistoryIds(trace, ids)
    const sessions = []
    for (const [index, id] of ids.entries()) {
      if (isHistoryAborted(signal)) return historyAborted()
      try {
        const { header, events } = await historyOf(sessionQuery, id, signal)
        // The caller stopped waiting while this session was read: answer the
        // abort instead of walking the rest of the tree nobody will read.
        if (isHistoryAborted(signal)) return historyAborted()
        if (header === null) {
          if (index === 0) {
            return historyResponse(500, {
              error: { code: 'history-failed', message: `session ${id} carries no header` },
            })
          }
          continue
        }
        sessions.push({
          sessionId: id,
          origin: header.origin === 'subagent' ? 'subagent' : 'root',
          parentSession: header.parentSession ?? null,
          delegationDepth: header.delegationDepth ?? 0,
          events,
        })
      } catch (error) {
        if (isHistoryAborted(signal)) return historyAborted()
        // A subagent whose log is gone or corrupt costs only its own events; the
        // rest of the conversation is still history the user can browse.
        if (index === 0) return historyFailure(error)
      }
    }
    return historyResponse(200, { sessions })
  } catch (error) {
    if (isHistoryAborted(request.signal)) return historyAborted()
    return historyFailure(error)
  }
}

/**
 * Whether this request's caller has already gone away.
 * @param {AbortSignal | undefined} signal - the request's signal.
 * @returns {boolean} true once it is aborted.
 */
function isHistoryAborted(signal) {
  return signal !== undefined && signal !== null && signal.aborted === true
}

/**
 * Collect the subagent descendants of a trace, depth first.
 *
 * Only a node whose header says `origin: 'subagent'` is admitted, and only an
 * admitted node's children are visited. A fork's children are its own branch,
 * however deep, and never become this conversation's history.
 *
 * @param {object} trace - the `traceSession` result.
 * @param {string[]} ids - the target first, then admitted descendants appended in place.
 * @returns {void}
 */
function collectHistoryIds(trace, ids) {
  const seen = new Set(ids)
  const walk = (nodes) => {
    if (!Array.isArray(nodes)) return
    for (const node of nodes) {
      if (ids.length >= MAX_HISTORY_SESSIONS) return
      const record = node !== null && typeof node === 'object' ? node.session : null
      const header = record !== null && typeof record === 'object' ? record.header : null
      if (header === null || typeof header !== 'object' || header.origin !== 'subagent') continue
      const id = typeof header.id === 'string' ? header.id : ''
      if (id === '' || seen.has(id)) continue
      seen.add(id)
      ids.push(id)
      walk(node.descendants)
    }
  }
  walk(trace !== null && typeof trace === 'object' ? trace.descendants : undefined)
}

/**
 * Read one session and its clarity events, reusing the fold while the cut stands still.
 *
 * `observeSession` is the point read: it resolves a live session, or stats one
 * stored session, without listing the corpus, and its `events` is a lazy getter,
 * so proving "nothing new" costs a header and a cursor instead of a replayed
 * log. The fold is cached under that cut's `cursor` and `revision` — the two
 * things an appended event or a rewritten cold log changes — and the lease is
 * disposed in `finally`, so the cache never pins the observation behind it.
 *
 * A harness without `observeSession` keeps the old `readSession` path; see
 * {@link historyOfRead}.
 *
 * @param {object} sessionQuery - the `sessionQuery` service.
 * @param {string} sessionId - the session to read.
 * @param {AbortSignal} [signal] - cancellation for the observation.
 * @returns {Promise<{header: object | null, events: object[]}>} its header and folded events.
 */
async function historyOf(sessionQuery, sessionId, signal) {
  if (typeof sessionQuery.observeSession !== 'function') return historyOfRead(sessionQuery, sessionId)
  const observation = await sessionQuery.observeSession(sessionId, { projectionMode: 'none', signal })
  if (observation === null || typeof observation !== 'object') {
    throw new Error(`session ${sessionId} could not be read`)
  }
  try {
    const header = observation.header !== null && typeof observation.header === 'object' ? observation.header : null
    const cursor = typeof observation.cursor === 'number' ? observation.cursor : -1
    const revision = observation.revision
    const cached = historyCache.get(sessionId)
    // A live observation materializes `events` on first read, so the hit is
    // decided before touching it: an unchanged cut is the whole answer.
    if (cached !== undefined && cached.cursor === cursor && cached.revision === revision) {
      return { header, events: cached.events }
    }
    const raw = observation.events
    const events = foldHistory(Array.isArray(raw) ? raw : [])
    historyCache.set(sessionId, { cursor, revision, events })
    trimHistoryCache()
    return { header, events }
  } finally {
    const dispose = observation[Symbol.dispose]
    if (typeof dispose === 'function') dispose.call(observation)
  }
}

/**
 * The `readSession` path, kept for a harness that predates `observeSession`.
 *
 * It lists the whole corpus and replays the session on every call, which is
 * what made one persisted session cost a second on a large store. Nothing new
 * goes through it; it exists so an older host still answers.
 *
 * @param {object} sessionQuery - the `sessionQuery` service.
 * @param {string} sessionId - the session to read.
 * @returns {Promise<{header: object | null, events: object[]}>} its header and folded events.
 */
async function historyOfRead(sessionQuery, sessionId) {
  const snapshot = await sessionQuery.readSession(sessionId)
  if (snapshot === null || typeof snapshot !== 'object') throw new Error(`session ${sessionId} could not be read`)
  const header = snapshot.session !== null && typeof snapshot.session === 'object' ? snapshot.session : null
  const raw = Array.isArray(snapshot.events) ? snapshot.events : []
  const cursor = lastSeqOf(raw)
  const cached = historyCache.get(sessionId)
  if (cached !== undefined && cached.cursor === cursor) return { header, events: cached.events }
  const events = foldHistory(raw)
  historyCache.set(sessionId, { cursor, revision: undefined, events })
  trimHistoryCache()
  return { header, events }
}

/**
 * Fold a raw log into the bounded array the route sends.
 * @param {object[]} raw - the session's raw events.
 * @returns {object[]} the clarity events, at most `MAX_HISTORY_EVENTS` of the newest.
 */
function foldHistory(raw) {
  const folded = clarityEventsOf(raw)
  return folded.length > MAX_HISTORY_EVENTS ? folded.slice(folded.length - MAX_HISTORY_EVENTS) : folded
}

/** Keep the fold cache bounded by forgetting its oldest entries. */
function trimHistoryCache() {
  while (historyCache.size > MAX_HISTORY_CACHE) {
    const oldest = historyCache.keys().next().value
    if (oldest === undefined) break
    historyCache.delete(oldest)
  }
}

/**
 * Answer a request whose caller stopped waiting before the read finished.
 *
 * 499 is nginx's spelling of "the client closed the request"; the body is for
 * the log, because the browser is no longer listening for it.
 *
 * @returns {Response} the abort answer.
 */
function historyAborted() {
  return historyResponse(499, {
    error: { code: 'history-aborted', message: 'the request was aborted before history was read' },
  })
}

/**
 * The highest seq in one raw log, or -1 when it has no events.
 * @param {object[]} events - the raw events.
 * @returns {number} the watermark.
 */
function lastSeqOf(events) {
  let last = -1
  for (const event of events) {
    if (event !== null && typeof event === 'object' && typeof event.seq === 'number' && event.seq > last) {
      last = event.seq
    }
  }
  return last
}

/**
 * Fold one session's raw log into the clarity events the browser half needs.
 *
 * Only a clarity `tool/call` and its `tool/result` cross the wire. A pending
 * result from a background round is the one exception: its fate was recorded as
 * job events, which the transcript fold does not read, so the settlement is
 * written back as the final `tool/result` the round would have had if it had
 * blocked. Every other job event, notice, and `job_output` exchange is read here
 * only to recover that final, and never sent.
 *
 * @param {object[]} events - the session's raw events, in log order.
 * @returns {object[]} call/result events in ascending seq order.
 */
function clarityEventsOf(events) {
  const calls = new Map()
  const results = new Map()
  const settlements = new Map()
  const jobReads = new Map()
  const jobResults = new Map()
  const notices = new Map()
  const looseNotices = []

  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    const data = event.data
    if (data === null || typeof data !== 'object') continue

    if (event.type === 'tool/call') {
      const callId = typeof data.callId === 'string' ? data.callId : ''
      if (callId === '') continue
      if (data.name === ROUND_TOOL || data.name === TEST_TOOL) {
        calls.set(callId, { callId, name: data.name, event })
      } else if (data.name === JOB_OUTPUT_TOOL) {
        const args = readJsonObject(data.arguments)
        const jobId = args !== null && typeof args.job_id === 'string' ? args.job_id : ''
        if (jobId !== '') jobReads.set(callId, jobId)
      }
      continue
    }

    if (event.type === 'tool/result' && event.surfaceOp === 'append') {
      const message = data.message
      if (message === null || typeof message !== 'object') continue
      const source = message.source
      const callId = source !== null && typeof source === 'object' && typeof source.callId === 'string' ? source.callId : ''
      if (callId === '') continue
      if (calls.has(callId)) {
        results.set(callId, { event, value: singleTextJson(message.content) })
        continue
      }
      const jobId = jobReads.get(callId)
      if (jobId !== undefined) {
        const value = firstJsonObject(resultText(message))
        if (value !== null) jobResults.set(jobId, value)
      }
      continue
    }

    if (event.type === 'job/settled' && data.kind === 'clarity') {
      const jobId = typeof data.jobId === 'string' ? data.jobId : ''
      if (jobId !== '') settlements.set(jobId, event)
      continue
    }

    if (event.type === 'user/message' && data.source !== null && typeof data.source === 'object' && data.source.kind === 'tool-jobs') {
      const text = messageText(data.content)
      // The notice's own sentence names the round's question; only the result
      // block carries these two fields, which is how it is told apart.
      const value = firstJsonObject(text, (candidate) => typeof candidate.roundId === 'string' && typeof candidate.status === 'string')
      if (value === null) continue
      const jobId = jobIdOfNotice(text)
      if (jobId === '') looseNotices.push(value)
      else notices.set(jobId, value)
    }
  }

  const chosen = []
  let order = 0
  const push = (seq, event) => {
    chosen.push({ seq, order, event })
    order += 1
  }

  for (const call of calls.values()) {
    push(seqOf(call.event), call.event)
    const result = results.get(call.callId)
    if (result === undefined) continue
    push(seqOf(result.event), result.event)
    const final = finalOf(call, result.value, settlements, jobResults, notices, looseNotices)
    if (final === null) continue
    push(seqOf(final), final)
  }

  chosen.sort((left, right) => left.seq - right.seq || left.order - right.order)
  return chosen.map((entry) => entry.event)
}

/**
 * The synthetic final `tool/result` for a pending background round, when one is owed.
 *
 * Nothing is invented for a job that was killed, torn down, or settled without a
 * detail: an unanswered round stays unanswered, and the row the transcript fold
 * draws from a pending result is simply absent.
 *
 * A final rebuilt from the settlement's detail alone carries `partial: true`:
 * the verdict survived, but the selected variant, the comments and the note were
 * in a result nobody read back. The missing fields are never filled in — the
 * record says it is incomplete instead of reading as a whole decision.
 *
 * @param {object} call - the clarity call.
 * @param {object | null} value - the parsed pending result.
 * @param {Map<string, object>} settlements - jobId → `job/settled`.
 * @param {Map<string, object>} jobResults - jobId → the collected result.
 * @param {Map<string, object>} notices - jobId → a result inlined in a tool-jobs notice.
 * @param {object[]} looseNotices - inlined results whose notice named no job id.
 * @returns {object | null} the event to append, or null when no final is owed.
 */
function finalOf(call, value, settlements, jobResults, notices, looseNotices) {
  if (value === null || typeof value !== 'object' || value.status !== 'pending') return null
  const jobId = typeof value.jobId === 'string' ? value.jobId : ''
  if (jobId === '') return null
  const settlement = settlements.get(jobId)
  if (settlement === undefined) return null
  if (settlement.data.status !== 'completed' || typeof settlement.data.detail !== 'string') return null
  const roundId = typeof value.roundId === 'string' ? value.roundId : ''
  if (roundId === '') return null

  let full = jobResults.get(jobId)
  if (full === undefined) full = notices.get(jobId)
  if (full === undefined && looseNotices.length > 0) {
    full = looseNotices.find((candidate) => candidate.roundId === roundId)
  }
  if (full !== undefined && (full === null || typeof full !== 'object' || full.roundId !== roundId)) full = undefined
  const final = full ?? {
    status: call.name === TEST_TOOL ? 'tested' : 'decided',
    roundId,
    verdict: settlement.data.detail,
    // Only the detail survived. This is the one field this fallback adds: a
    // reader must be able to tell a rebuilt verdict from a collected result.
    partial: true,
  }
  return {
    type: 'tool/result',
    seq: settlement.seq,
    time: settlement.time,
    surfaceOp: 'append',
    data: {
      message: {
        source: { callId: call.callId },
        content: [{ type: 'text', text: JSON.stringify(final) }],
        isError: false,
      },
    },
  }
}

/**
 * Build one JSON error or data response.
 * @param {number} status - the HTTP status.
 * @param {object} body - the JSON body.
 * @returns {Response} the response, never cached.
 */
function historyResponse(status, body) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

/**
 * Answer a session-query failure with the shape the browser already knows.
 * @param {unknown} error - the rejected read.
 * @returns {Response} 404 for an unknown session, 500 otherwise.
 */
function historyFailure(error) {
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : ''
  const message = error instanceof Error && error.message !== '' ? error.message : String(error)
  if (code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
    return historyResponse(404, { error: { code: 'unknown-session', message } })
  }
  return historyResponse(500, { error: { code: 'history-failed', message } })
}

/**
 * Read one event's seq, or zero when an event carries none.
 * @param {object} event - the event.
 * @returns {number} its seq.
 */
function seqOf(event) {
  return typeof event.seq === 'number' ? event.seq : 0
}

/**
 * Parse a tool result whose content is exactly one text block.
 * @param {unknown} content - the message's content array.
 * @returns {object | null} the parsed object, or null.
 */
function singleTextJson(content) {
  if (!Array.isArray(content) || content.length !== 1) return null
  const block = content[0]
  if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') return null
  return readJsonObject(block.text)
}

/**
 * Read the text of a one-block tool result.
 * @param {object} message - the tool result message.
 * @returns {string} its text, or '' when it is not a single text block.
 */
function resultText(message) {
  if (!Array.isArray(message.content) || message.content.length !== 1) return ''
  const block = message.content[0]
  return block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string' ? block.text : ''
}

/**
 * Join every text block of a message.
 * @param {unknown} content - the message's content array.
 * @returns {string} the text.
 */
function messageText(content) {
  if (!Array.isArray(content)) return ''
  let text = ''
  for (const block of content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') text += block.text
  }
  return text
}

/**
 * Parse one JSON object, refusing arrays and primitives.
 * @param {unknown} text - the candidate text.
 * @returns {object | null} the object, or null.
 */
function readJsonObject(text) {
  if (typeof text !== 'string' || text.trim() === '') return null
  try {
    const value = JSON.parse(text)
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

/**
 * Find the first JSON object embedded in text.
 *
 * A `job_output` read ends with a status line, and a completion notice carries a
 * sentence before its inlined result, so the whole text rarely parses. The scan
 * starts at every `{` rather than only the first, because the notice's own
 * sentence contains the round's question and a question may hold a brace.
 *
 * @param {string} text - the text to scan.
 * @param {(value: object) => boolean} [accept] - which parsed object counts.
 * @returns {object | null} the first accepted object, or null.
 */
function firstJsonObject(text, accept) {
  const whole = readJsonObject(text)
  if (whole !== null && (accept === undefined || accept(whole))) return whole
  if (typeof text !== 'string') return null
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    const candidate = balancedObject(text, start)
    if (candidate === null) continue
    const value = readJsonObject(candidate)
    if (value !== null && (accept === undefined || accept(value))) return value
  }
  return null
}

/**
 * Slice one balanced `{…}` object out of text.
 * @param {string} text - the text.
 * @param {number} start - index of the opening brace.
 * @returns {string | null} the slice, or null when the brace never closes.
 */
function balancedObject(text, start) {
  let depth = 0
  let quoted = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') quoted = false
      continue
    }
    if (character === '"') quoted = true
    else if (character === '{') depth += 1
    else if (character === '}') {
      depth -= 1
      if (depth === 0) return text.slice(start, index + 1)
    }
  }
  return null
}

/**
 * The job id a completion notice names, when it names one.
 * @param {string} text - the notice text.
 * @returns {string} the id, or ''.
 */
function jobIdOfNotice(text) {
  const match = /background job ([A-Za-z0-9._:-]{1,200})/.exec(text)
  return match === null ? '' : match[1]
}

/**
 * Mount the host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 */
export function apply(ctx) {
  const store = new RoundStore()
  ctx.effect(() => registerApi(ctx, store), 'collaborative-clarity api')
  ctx.effect(() => registerGuidance(ctx), 'collaborative-clarity guidance')
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => registerHistoryRoute(ctx), 'collaborative-clarity history')
  } else {
    registerHistoryRoute(ctx)
  }
  ctx.effect(() => {
    const disposeRound = ctx.tools.register(decisionTool(store, ctx))
    const disposeTest = ctx.tools.register(testTool(store, ctx))
    return () => {
      disposeRound()
      disposeTest()
    }
  }, 'collaborative-clarity tools')
}

/**
 * Define the decision tool.
 * @param {RoundStore} store - the shared round store.
 * @param {object} ctx - the plugin context, used to find the session directory.
 * @returns {object} a registry-ready tool definition.
 */
export function decisionTool(store, ctx) {
  return {
    name: ROUND_TOOL,
    description: [
      'Open a decision round in the user\'s right Sidebar and wait for their decision.',
      'One decision, one or two variants. Each variant carries its own advice: `why` is the one sentence that argues for it, `cost` is what taking it costs. Every variant has its own why, and exactly one variant sets `recommended: true` — that variant is the round\'s recommendation, and its why is shown inside its card.',
      'Each variant names one file: `.html` renders as a document, Markdown as prose, any other text file as numbered source whose lines can be annotated. Keep it self-contained — no network, no external assets, no build; show final copy, mock only the change and its immediate context, and design at 360px first. The file is the record, so it can be edited and reopened without resending it.',
      'By default the call blocks until the user accepts, requests a revision, rejects, or cancels. With `blocking: false` it returns { status: "pending", roundId, jobId, recommendation } at once and the decision arrives as a background job; collect it with `job_output` (and the job settles when the user decides). Use blocking for core design, non-blocking for a UI choice the backend does not depend on. A subagent\'s background round is held until the user answers because the job would be cancelled if the subagent is disposed first; the result carries `downgraded: true`. For a genuinely background round, open it from the root conversation.',
      'The blocking result is structured: { status, roundId, verdict, comments, note } — `reason` instead of `verdict` on a cancel, and `selected` only when the verdict is accept or revise, naming the variant it acts on.',
      'Pass `archive` to leave one machine-written line per settle in a directory you name, committed with the pull request the decision was made for; omit it and nothing is written.',
      'In this mode, do not use ask_user_question for the decision: the round is the question.',
      'If the user requests a revision, open a new round with the changed artifact; never silently rewrite the accepted one.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        decision: { type: 'string', description: 'One interrogative sentence. The tab header is this sentence.' },
        context: { type: 'string', description: 'At most three sentences: why now, and what changes.' },
        variants: {
          type: 'array',
          items: VARIANT_SCHEMA,
          description: 'One or two variants. Two is the maximum shown side by side; one is fine when the decision is a yes/no.',
        },
        blocking: {
          type: 'boolean',
          description:
            'Default true: the call waits for the decision. False returns { status: "pending", jobId } immediately; the round becomes a background job that settles when the user decides, and `job_output` collects the decision. In a subagent the background round is held until the user answers — the job would be cancelled if the subagent is disposed first — and the result carries `downgraded: true`.',
        },
        archive: {
          type: 'string',
          description:
            'Optional directory whose ledger.jsonl this round appends one line to when it settles. Relative to the session working directory; it must already exist and stay inside that directory. Omit it and nothing is written, no directory is created, and the result carries no archive field.',
        },
      },
      required: ['decision', 'variants'],
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      refuseUnknown(args ?? {}, ['decision', 'context', 'variants', 'blocking', 'archive'], 'arguments')
      const session = sessionInfoOf(ctx, exec)
      const cwd = workingDirectoryOf(ctx, exec)
      // The archive directory is validated here, before anything is published:
      // a refused path must not leave a round for the browser to answer.
      const archive = await archiveDirectoryOf(args.archive, cwd)
      const variants = await normaliseVariants(args.variants, cwd)
      // Every variant carries its own why; exactly one sets `recommended: true`, and
      // that flag is the round's recommendation. normaliseVariants already refused any
      // other count, so the seat is not ambiguous here.
      const recommended = variants.filter((variant) => variant.recommended === true)
      if (args.blocking !== undefined && typeof args.blocking !== 'boolean') {
        throw new Error('blocking must be a boolean')
      }
      // The plugin deliberately does not register a job for a subagent: the job
      // would be cancelled when the subagent is disposed. Its `blocking:false`
      // is held for the answer instead, so only a session that can really
      // background the round needs the jobs service. Fail before publishing a
      // round nobody could collect.
      const background = args.blocking === false && !isSubagentSession(session)
      if (background) jobsOf(ctx)
      const round = {
        id: `clarity-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`,
        kind: 'decision',
        sessionId: session.id,
        session,
        // A subagent's `blocking:false` is held for the answer and the result
        // says so; the ledger hashes the result the tool really returns.
        downgraded: args.blocking === false && !background,
        decision: requireString(args.decision, 'decision', 500),
        context: args.context === undefined ? '' : requireString(args.context, 'context', 3_000),
        variants,
        status: 'open',
        createdAt: Date.now(),
      }
      // `archive` and `cwd` are settle-side paths, kept off the published round.
      store.open(round, { archive, cwd })
      if (background) {
        const jobId = startRoundJob(ctx, store, round, exec)
        return {
          status: 'pending',
          roundId: round.id,
          jobId,
          recommendation: recommended[0].id,
        }
      }
      const result = await store.wait(round.id, exec.signal)
      // A subagent asked for a round the plugin does not put in the background
      // (the job would die with the subagent): the answer is the result, and the
      // result says how it was held.
      return args.blocking === false ? { ...result, downgraded: true } : result
    },
  }
}

/**
 * Register a non-blocking round as a background job.
 *
 * The job settles when the user decides, so the decision reaches the model as
 * a completion notice and is collected through the ordinary `job_output`
 * tool — the same lifecycle a background command has. Killing the job (or the
 * owner going away) cancels the round; deciding the round settles the job.
 *
 * @param {object} ctx - the plugin context.
 * @param {RoundStore} store - the round store.
 * @param {object} round - the open round.
 * @param {object} exec - the tool execution, for the owning session.
 * @returns {string} the registry-issued job id.
 */
function startRoundJob(ctx, store, round, exec) {
  const jobs = jobsOf(ctx)
  let finish
  const done = new Promise((resolve) => {
    finish = resolve
  })
  let settled = false
  const settle = (outcome) => {
    if (settled) return
    settled = true
    finish(outcome)
  }
  round.onSettled = (value) => {
    if (value.status === 'cancelled') {
      settle({ status: 'killed', detail: value.reason ?? 'cancelled' })
      return
    }
    settle({
      status: 'completed',
      detail: value.verdict ?? value.status,
      result: JSON.stringify(value),
    })
  }
  round.onAbandoned = (reason) => settle({ status: 'killed', detail: reason })

  let jobId
  try {
    jobId = jobs.start({
      kind: 'clarity',
      label: `clarity: ${round.decision}`.slice(0, 160),
      owner: exec.agent.id,
      outputLimitBytes: 16_384,
      run(job) {
        job.append(`Waiting for the user's decision: ${round.decision}\n`, { channel: 'log' })
        return {
          cancel(reason) {
            store.abandon(round.id, reason ?? 'cancelled by the model')
          },
          done,
        }
      },
    })
  } catch (cause) {
    round.onSettled = undefined
    round.onAbandoned = undefined
    store.abandon(round.id, 'the round could not be registered as a background job')
    throw new Error(
      `could not register the round as a background job: ${cause instanceof Error ? cause.message : String(cause)}`,
    )
  }
  round.jobId = jobId
  return jobId
}

/**
 * Read the jobs service, or explain how to get it.
 * @param {object} ctx - the plugin context.
 * @returns {object} the jobs registry.
 */
function jobsOf(ctx) {
  const jobs = ctx.get('jobs')
  if (jobs === undefined || typeof jobs.start !== 'function') {
    throw new Error(
      'blocking:false needs the jobs service: load @deepseek-ai/dsh-tool-jobs in this profile, or leave blocking at true',
    )
  }
  return jobs
}

/**
 * Define the real-test tool.
 * @param {RoundStore} store - the shared round store.
 * @param {object} ctx - the plugin context, used for the screenshot directory.
 * @returns {object} a registry-ready tool definition.
 */
export function testTool(store, ctx = { get: () => undefined }) {
  return {
    name: TEST_TOOL,
    description: [
      'Open a real-test gate in the user\'s right Sidebar and wait for the result.',
      'Run the build yourself first, then pass it as `prepared`: the command, its exit code (0), and when it finished. The tab shows that record; it never runs anything.',
      'Pass `runThis` when the user needs something running to see the change: one command line they can copy and run in their own terminal. The tab never starts, stops, or reads a process — whoever starts it owns it.',
      'Also pass a 3-7 step scenario with an expected observable, a failure signature, and a rollback.',
      'The tool blocks while the user runs the scenario. They record pass, fail, or blocked with what they observed, and may attach up to four screenshots.',
      'A pass is the only evidence that can mark the change tested. A fail is evidence too: fix, prepare again, and open a new test gate. Never call a feature done because contract tests are green.',
      'Pass `archive` to leave one machine-written line per settle in a directory you name; omit it and nothing is written.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        candidate: { type: 'string', description: 'Commit SHA, or "dirty:<hash>" when the tree is dirty.' },
        prepared: {
          type: 'object',
          additionalProperties: false,
          properties: {
            command: { type: 'string' },
            exitCode: { type: 'number' },
            builtAt: { type: 'string' },
          },
          required: ['command', 'exitCode', 'builtAt'],
          description:
            'The build you already ran at this candidate: the exact command, its exit code (must be 0), and when it finished. The tab shows it as a secondary line, not as an action.',
        },
        runThis: {
          type: 'string',
          description:
            'One command line the user can copy and run to see the change, e.g. "node demo/serve.mjs". The tab shows it with a copy button and never executes it. Omit when the change is already running.',
        },
        scenario: {
          type: 'object',
          additionalProperties: false,
          properties: {
            preconditions: { type: 'array', items: { type: 'string' } },
            steps: { type: 'array', items: { type: 'string' } },
            expected: { type: 'array', items: { type: 'string' } },
            failureSignature: { type: 'string' },
            rollback: { type: 'string' },
          },
          required: ['preconditions', 'steps', 'expected', 'failureSignature', 'rollback'],
          description: 'A person must be able to follow this without asking questions.',
        },
        archive: {
          type: 'string',
          description:
            'Optional directory whose ledger.jsonl this gate appends one line to when it settles. Relative to the session working directory; it must already exist and stay inside that directory. Omit it and nothing is written, no directory is created, and the result carries no archive field.',
        },
      },
      required: ['candidate', 'prepared', 'scenario'],
    },
    output: {
      schema: RESULT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      refuseUnknown(args ?? {}, ['candidate', 'prepared', 'runThis', 'scenario', 'archive'], 'arguments')
      const session = sessionInfoOf(ctx, exec)
      const candidate = requireString(args.candidate, 'candidate', 200)
      const prepared = args.prepared
      if (prepared === null || typeof prepared !== 'object') throw new Error('prepared is required')
      if (prepared.exitCode !== 0) {
        throw new Error('the prepared build did not exit 0; fix it before opening a test gate')
      }
      const cwd = workingDirectoryOf(ctx, exec)
      // Validated before the round is published, like every other argument.
      const archive = await archiveDirectoryOf(args.archive, cwd)
      const preparedCommand = requireString(prepared.command, 'prepared.command', 2_000).trim()
      const runThis =
        args.runThis === undefined || args.runThis === null
          ? null
          : requireString(args.runThis, 'runThis', 2_000).trim()
      const scenario = args.scenario
      if (scenario === null || typeof scenario !== 'object') throw new Error('scenario is required')
      const normalisedScenario = {
        preconditions: normaliseStrings(scenario.preconditions, 'scenario.preconditions', 2_000, 0),
        steps: normaliseStrings(scenario.steps, 'scenario.steps', 2_000, 1),
        expected: normaliseStrings(scenario.expected, 'scenario.expected', 2_000, 1),
        failureSignature: requireString(scenario.failureSignature, 'scenario.failureSignature', 2_000),
        rollback: requireString(scenario.rollback, 'scenario.rollback', 2_000),
      }
      const round = {
        id: `clarity-test-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`,
        kind: 'test',
        sessionId: session.id,
        session,
        decision: `Real test: ${candidate}`,
        candidate,
        prepared: {
          command: preparedCommand,
          exitCode: prepared.exitCode,
          builtAt: requireString(prepared.builtAt, 'prepared.builtAt', 200),
        },
        runThis,
        scenario: normalisedScenario,
        status: 'open',
        createdAt: Date.now(),
      }
      // `archive` and `cwd` are settle-side paths, kept off the published round.
      store.open(round, { archive, cwd })
      return await store.wait(round.id, exec.signal)
    },
  }
}

/**
 * Get the conversation id from the tool execution.
 * @param {object} exec - the tool run context.
 * @returns {string} the session id.
 */
function sessionOf(exec) {
  const id = exec?.agent?.id
  if (typeof id !== 'string' || id === '') throw new Error('this tool needs an active conversation')
  return id
}

/**
 * What a round knows about the conversation that opened it.
 *
 * The live agent's header is the freshest copy. The session service answers
 * when the execution carries none, and it is the only source for an ancestor's
 * header. Both may be absent — a bare execution face, an older harness — and a
 * round still opens; it simply has no lineage.
 *
 * @param {object} ctx - the plugin context.
 * @param {object} exec - the tool execution, for its owning agent.
 * @returns {{id: string, parentSession: string | null, origin: string, delegationDepth: number, lineage: string[]}} the session.
 */
function sessionInfoOf(ctx, exec) {
  const id = sessionOf(exec)
  const header = headerOf(ctx, exec)
  const origin = isSubagentHeader(header) ? 'subagent' : 'root'
  const parentSession =
    header !== null && typeof header.parentSession === 'string' && header.parentSession !== ''
      ? header.parentSession
      : null
  const delegationDepth =
    header !== null && typeof header.delegationDepth === 'number' ? header.delegationDepth : 0
  return {
    id,
    parentSession,
    origin,
    delegationDepth,
    lineage: origin === 'subagent' ? ancestorsOf(ctx, parentSession) : [],
  }
}

/**
 * Whether a session is a subagent's: its header classifies it, or its depth does.
 * @param {{origin: string, delegationDepth: number}} session - the session metadata.
 * @returns {boolean} true for a subagent.
 */
function isSubagentSession(session) {
  return session.origin === 'subagent' || session.delegationDepth > 0
}

/**
 * Whether a header classifies its session as a subagent's.
 * @param {object | null} header - the session header, when one was read.
 * @returns {boolean} true for a subagent.
 */
function isSubagentHeader(header) {
  if (header === null) return false
  return (
    header.origin === 'subagent' ||
    (typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
  )
}

/**
 * The live session header, else the session service's copy, else null.
 * @param {object} ctx - the plugin context.
 * @param {object} exec - the tool execution.
 * @returns {object | null} the header.
 */
function headerOf(ctx, exec) {
  try {
    const runtime = exec?.agent?.session?.header
    if (runtime !== null && typeof runtime === 'object') return runtime
  } catch {
    // The live session is unreadable; the service below is the fallback.
  }
  return headerById(ctx, exec?.agent?.id)
}

/**
 * One session's header from the session service, or null where there is none.
 * @param {object} ctx - the plugin context.
 * @param {string | undefined} id - the session id.
 * @returns {object | null} the header.
 */
function headerById(ctx, id) {
  try {
    const session = ctx?.get?.('sessions')?.get?.(id)
    const header = session?.header
    return header !== null && typeof header === 'object' ? header : null
  } catch {
    return null
  }
}

/**
 * A subagent's ancestors, root-first.
 *
 * The walk starts at the child's parent and climbs by `parentSession`, and it
 * continues only through genuine subagents. A historical fork keeps a
 * `parentSession` but carries no `origin`: it is the end of the lineage, not a
 * reason to walk into the fork's source. An ancestor whose header is unavailable
 * stays in the list — its id came from the descendant's own header — and ends
 * the walk too.
 * @param {object} ctx - the plugin context.
 * @param {string | null} parentSession - the child's direct parent.
 * @returns {string[]} the ancestors, root first.
 */
function ancestorsOf(ctx, parentSession) {
  const lineage = []
  const seen = new Set()
  let id = parentSession
  while (typeof id === 'string' && id !== '' && !seen.has(id)) {
    seen.add(id)
    lineage.push(id)
    const header = headerById(ctx, id)
    if (header === null || header.origin !== 'subagent') break
    id = typeof header.parentSession === 'string' ? header.parentSession : null
  }
  return lineage.reverse()
}

/**
 * Whether a round belongs to a conversation: its own, or one of its ancestors'.
 *
 * A subagent's round is answerable from the root conversation's tab, where the
 * user actually is; the round id alone still names the round on `/decide`.
 * @param {object} round - the round.
 * @param {string} sessionId - the conversation asking.
 * @returns {boolean} true when the conversation may see the round.
 */
export function belongsTo(round, sessionId) {
  if (round === null || typeof round !== 'object') return false
  if (typeof sessionId !== 'string' || sessionId === '') return false
  if (round.sessionId === sessionId) return true
  const lineage = round.session !== null && typeof round.session === 'object' ? round.session.lineage : null
  return Array.isArray(lineage) && lineage.includes(sessionId)
}

/**
 * Validate and copy the variants, rendering each one's artifact file.
 * @param {unknown} value - the model's variant array.
 * @param {string} cwd - directory for relative artifact paths.
 * @returns {Promise<object[]>} clean variants.
 */
export async function normaliseVariants(value, cwd = process.cwd()) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) {
    throw new Error('variants must contain one or two items')
  }
  const seen = new Set()
  const variants = []
  for (const [index, variant] of value.entries()) {
    if (variant === null || typeof variant !== 'object') throw new Error(`variants[${index}] must be an object`)
    refuseUnknown(variant, VARIANT_FIELDS, `variants[${index}]`)
    const id = requireString(variant.id, `variants[${index}].id`, 40)
    if (seen.has(id)) throw new Error(`duplicate variant id: ${id}`)
    seen.add(id)
    const { html, source, sha256 } = await readArtifact(variant, index, cwd)
    variants.push({
      id,
      label: variant.label === undefined ? basename(source) : requireString(variant.label, `variants[${index}].label`, 120),
      html,
      source,
      // The hash of the bytes that were just read, so a ledger line can describe
      // what the user saw even if the file is edited before the round settles.
      sha256,
      note: variant.note === undefined ? '' : requireString(variant.note, `variants[${index}].note`, 500),
      real: normaliseStrings(variant.real, `variants[${index}].real`, 500, 0),
      mocked: normaliseStrings(variant.mocked, `variants[${index}].mocked`, 500, 0),
      omitted: normaliseStrings(variant.omitted, `variants[${index}].omitted`, 500, 0),
      why: requireString(variant.why, `variants[${index}].why`, 1_000),
      recommended: normaliseRecommended(variant.recommended, `variants[${index}].recommended`),
      cost: normaliseStrings(variant.cost, `variants[${index}].cost`, 1_000, 0),
    })
  }
  const recommended = variants.filter((variant) => variant.recommended === true)
  if (recommended.length !== 1) {
    throw new Error(
      `exactly one variant must set recommended:true; ${recommended.length === 0 ? 'none does' : `${recommended.length} do`}`,
    )
  }
  return variants
}

/**
 * Resolve one variant's artifact from the file it names.
 * @param {object} variant - the model's variant.
 * @param {number} index - its position, for diagnostics.
 * @param {string} cwd - directory for relative paths.
 * @returns {Promise<{html: string, source: string, sha256: string}>} the rendered document, its path, and the bytes' hash.
 */
async function readArtifact(variant, index, cwd) {
  const requested = requireString(variant.path, `variants[${index}].path`, 2_000)
  const absolute = isAbsolute(requested) ? requested : resolve(cwd, requested)
  let bytes
  try {
    bytes = await readFile(absolute)
  } catch (cause) {
    throw new Error(`variants[${index}].path could not be read: ${absolute} (${cause.code ?? cause.message})`)
  }
  if (bytes.length > MAX_ARTIFACT_BYTES) {
    throw new Error(`variants[${index}].path is too large (max ${MAX_ARTIFACT_BYTES} bytes): ${absolute}`)
  }
  if (bytes.subarray(0, 8_192).includes(0)) {
    throw new Error(`variants[${index}].path is not a text file: ${absolute}`)
  }
  const text = bytes.toString('utf8')
  if (text.trim() === '') throw new Error(`variants[${index}].path is empty: ${absolute}`)
  const inside = !relative(cwd, absolute).startsWith('..')
  const source = inside ? relative(cwd, absolute).split('\\').join('/') : absolute
  const sha256 = `sha256:${createHash('sha256').update(bytes).digest('hex')}`
  return { html: renderArtifact({ path: source, text }), source, sha256 }
}

/**
 * Find the directory relative artifact paths resolve against.
 * @param {object} ctx - the plugin context.
 * @param {object} exec - the tool execution.
 * @returns {string} the session working directory, or the process directory.
 */
function workingDirectoryOf(ctx, exec) {
  try {
    const cwd = ctx.get('sessions')?.get?.(exec.agent.id)?.header?.cwd
    if (typeof cwd === 'string' && cwd !== '') return cwd
  } catch {
    // The session store is unavailable; fall back to the process directory.
  }
  return process.cwd()
}

/**
 * Validate a string array and copy it.
 * @param {unknown} value - the candidate array.
 * @param {string} name - diagnostic name.
 * @param {number} maxLength - per-item cap.
 * @param {number} minItems - required length.
 * @returns {string[]} the clean array.
 */
function normaliseStrings(value, name, maxLength, minItems) {
  if (value === undefined) {
    if (minItems === 0) return []
    throw new Error(`${name} is required`)
  }
  if (!Array.isArray(value)) throw new Error(`${name} must be an array`)
  if (value.length < minItems) throw new Error(`${name} needs at least ${minItems} item${minItems === 1 ? '' : 's'}`)
  return value.map((item, index) => requireString(item, `${name}[${index}]`, maxLength))
}

/**
 * Validate a variant's `recommended` flag.
 * @param {unknown} value - the candidate flag, absent when the variant is not the recommendation.
 * @param {string} name - diagnostic name.
 * @returns {boolean} the flag, false when absent.
 */
function normaliseRecommended(value, name) {
  if (value === undefined) return false
  if (typeof value !== 'boolean') throw new Error(`${name} must be a boolean`)
  return value
}

/**
 * Refuse a field the schema does not declare.
 *
 * The registry hands the model's arguments over unvalidated, so a misspelled or
 * invented key would otherwise be dropped in silence instead of corrected.
 * @param {object} value - the candidate object.
 * @param {string[]} allowed - its declared fields.
 * @param {string} name - diagnostic name.
 * @returns {void}
 */
function refuseUnknown(value, allowed, name) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`${name}.${key} is not a field`)
  }
}

/**
 * Require a non-empty, bounded string.
 * @param {unknown} value - the candidate.
 * @param {string} name - diagnostic name.
 * @param {number} maxLength - maximum length.
 * @returns {string} the string.
 */
function requireString(value, name, maxLength) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} must be a non-empty string`)
  if (value.length > maxLength) throw new Error(`${name} is too long (max ${maxLength} characters)`)
  return value
}

/**
 * Register the HTTP surface used by the browser half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - the plugin context.
 * @param {RoundStore} store - the shared round store.
 * @returns {() => void} the disposer.
 */
export function registerApi(ctx, store) {
  const dispose = ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      const route = url.pathname.slice(API_PREFIX.length) || '/'
      try {
        if (req.method === 'GET' && route === '/events') {
          store.subscribe(res)
          for (const round of store.openRounds()) sendEvent(res, 'round', round)
          return
        }
        if (req.method === 'GET' && route === '/round') {
          const id = url.searchParams.get('id') ?? ''
          const round = store.get(id)
          if (round === undefined) throw new HttpError(404, 'unknown-round', `unknown round: ${id}`)
          sendJson(res, 200, { round })
          return
        }
        if (req.method === 'GET' && route === '/rounds') {
          const sessionId = url.searchParams.get('sessionId') ?? ''
          const rounds = store
            .openRounds()
            .filter((round) => sessionId === '' || belongsTo(round, sessionId))
          sendJson(res, 200, { rounds })
          return
        }
        if (req.method === 'GET' && route === '/health') {
          sendJson(res, 200, { ok: true, openRounds: store.openRounds().length })
          return
        }
        if (req.method === 'POST' && route === '/decide') {
          const body = await readBody(req)
          const roundId = requireString(body.roundId, 'roundId', 200)
          const verdict = requireVerdict(body.verdict, ['accept', 'revise', 'reject', 'cancel'])
          const round = store.requireOpen(roundId)
          const selected = body.selected === undefined ? undefined : requireString(body.selected, 'selected', 40)
          if (verdict === 'accept') {
            if (selected === undefined) throw new HttpError(400, 'bad-request', 'accept needs a selected variant')
            if (!round.variants.some((variant) => variant.id === selected)) {
              throw new HttpError(400, 'bad-request', `unknown variant: ${selected}`)
            }
          }
          const comments = normaliseComments(body.comments)
          const note = body.note === undefined || body.note === '' ? '' : requireString(body.note, 'note', 4_000)
          if ((verdict === 'revise' || verdict === 'reject') && comments.length === 0 && note === '') {
            throw new HttpError(400, 'bad-request', `${verdict} needs a comment or a note`)
          }
          const result = store.decide(roundId, { verdict, selected, comments, note })
          sendJson(res, 200, { ok: true, result })
          return
        }
        if (req.method === 'POST' && route === '/test') {
          const body = await readBody(req)
          const roundId = requireString(body.roundId, 'roundId', 200)
          const verdict = requireVerdict(body.verdict, ['pass', 'fail', 'blocked', 'cancel'])
          // An empty observation is "none", not a bad argument: the panel sends
          // the field whenever the box is not blank, and pass / cancel are
          // allowed to carry none. Validating before that decision made both of
          // them impossible to submit ("observed must be a non-empty string")
          // while the next line said they were fine. Whitespace counts as blank —
          // a stray space or newline left in a three-row textarea is the same
          // "I wrote nothing" as an untouched box.
          const rawObserved = body.observed === undefined ? '' : body.observed
          const observed =
            rawObserved === '' || (typeof rawObserved === 'string' && rawObserved.trim() === '')
              ? ''
              : requireString(rawObserved, 'observed', 4_000)
          if (verdict !== 'pass' && verdict !== 'cancel' && observed === '') {
            throw new HttpError(400, 'bad-request', 'fail and blocked need an observation')
          }
          const round = store.requireOpen(roundId)
          // The working directory is kept off the round (it is published); the
          // store still knows it, and the screenshot writer is the one caller
          // that needs it.
          const screenshots = await saveScreenshots(store.cwdOf(round.id), round.id, body.screenshots)
          const result = store.test(roundId, { verdict, observed, screenshots })
          sendJson(res, 200, { ok: true, result })
          return
        }
        throw new HttpError(404, 'not-found', `no route: ${route}`)
      } catch (error) {
        const status = error instanceof HttpError ? error.status : req.method === 'POST' ? 400 : 500
        const code = error instanceof HttpError ? error.code : req.method === 'POST' ? 'bad-request' : 'route-failed'
        const message = error instanceof Error ? error.message : String(error)
        sendJson(res, status, { error: { code, message } })
      }
    },
  })
  return () => {
    dispose()
    store.close()
  }
}

/**
 * Write one SSE frame.
 * @param {import('node:http').ServerResponse} res - the stream.
 * @param {string} event - the event name.
 * @param {object} data - the payload.
 * @returns {void}
 */
function sendEvent(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

/**
 * Write one JSON response.
 * @param {import('node:http').ServerResponse} res - the response.
 * @param {number} status - the status code.
 * @param {object} body - the JSON body.
 * @returns {void}
 */
function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

/**
 * Read a JSON object body with a size cap.
 * @param {import('node:http').IncomingMessage} req - the request.
 * @returns {Promise<Record<string, unknown>>} the parsed body.
 */
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = /** @type {Buffer} */ (chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too-large', `request body exceeds ${MAX_BODY_BYTES} bytes`)
    chunks.push(buffer)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  const parsed = JSON.parse(raw)
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'bad-request', 'body must be a JSON object')
  }
  return parsed
}

/**
 * Write the screenshots a test gate attached to disk.
 *
 * They are files rather than tool image content: the paths travel back in the
 * test result, so a reader that can view images may open one — and nothing has
 * to try. The prompt deliberately does not ask for it. The directory is inside
 * the project (`.clarity/screenshots/<round>/`) so the paths stay readable and
 * the files are easy to delete.
 *
 * @param {string} cwd - the round's working directory, kept off the round itself.
 * @param {string} roundId - the round the shots belong to.
 * @param {unknown} value - the browser's `screenshots` array.
 * @returns {Promise<{path: string, bytes: number}[]>} the written files.
 */
async function saveScreenshots(cwd, roundId, value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new HttpError(400, 'bad-request', 'screenshots must be an array')
  if (value.length > MAX_SCREENSHOTS) {
    throw new HttpError(400, 'bad-request', `too many screenshots (max ${MAX_SCREENSHOTS})`)
  }
  if (value.length === 0) return []

  const directory = resolve(cwd, '.clarity', 'screenshots', roundId)

  // Validate and decode every shot before touching the disk: a refused gate must
  // not leave half its screenshots behind.
  const decoded = []
  for (const [index, shot] of value.entries()) {
    if (shot === null || typeof shot !== 'object' || Array.isArray(shot)) {
      throw new HttpError(400, 'bad-request', `screenshots[${index}] must be an object`)
    }
    rejectUnknown(shot, ['name', 'dataUrl'], `screenshots[${index}]`)
    const dataUrl = requireString(shot.dataUrl, `screenshots[${index}].dataUrl`, 12_000_000)
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (match === null) {
      throw new HttpError(400, 'bad-request', `screenshots[${index}] must be a PNG, JPEG, or WebP data URL`)
    }
    const bytes = Buffer.from(match[2], 'base64')
    if (bytes.length === 0) throw new HttpError(400, 'bad-request', `screenshots[${index}] is empty`)
    if (bytes.length > MAX_SCREENSHOT_BYTES) {
      throw new HttpError(413, 'too-large', `screenshots[${index}] exceeds ${MAX_SCREENSHOT_BYTES} bytes`)
    }
    const extension = match[1] === 'image/png' ? 'png' : match[1] === 'image/jpeg' ? 'jpg' : 'webp'
    decoded.push({ bytes, extension })
  }

  await mkdir(directory, { recursive: true })
  const saved = []
  for (const [index, shot] of decoded.entries()) {
    const absolute = resolve(directory, `shot-${index + 1}.${shot.extension}`)
    await writeFile(absolute, shot.bytes)
    const inside = !relative(cwd, absolute).startsWith('..')
    saved.push({
      path: inside ? relative(cwd, absolute).split('\\').join('/') : absolute,
      bytes: shot.bytes.length,
    })
  }
  return saved
}

/**
 * Read a verdict from an allowed set.
 * @param {unknown} value - the candidate.
 * @param {string[]} allowed - the accepted values.
 * @returns {string} the verdict.
 */
function requireVerdict(value, allowed) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new HttpError(400, 'bad-request', `verdict must be one of: ${allowed.join(', ')}`)
  }
  return value
}

/**
 * Validate and copy comments.
 * @param {unknown} value - the candidate array.
 * @returns {{variantId?: string, text: string, anchor?: object, artifactHash?: string}[]} clean comments.
 */
function normaliseComments(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new HttpError(400, 'bad-request', 'comments must be an array')
  if (value.length > 40) throw new HttpError(400, 'bad-request', 'too many comments (max 40)')
  return value.map((comment, index) => {
    if (comment === null || typeof comment !== 'object' || Array.isArray(comment)) {
      throw new HttpError(400, 'bad-request', `comments[${index}] must be an object`)
    }
    rejectUnknown(comment, ['variantId', 'text', 'anchor', 'artifactHash'], `comments[${index}]`)
    const clean = { text: requireString(comment.text, `comments[${index}].text`, 4_000) }
    if (comment.variantId !== undefined) {
      clean.variantId = requireString(comment.variantId, `comments[${index}].variantId`, 40)
    }
    if (comment.anchor !== undefined) {
      clean.anchor = normaliseAnchor(comment.anchor, `comments[${index}].anchor`)
    }
    if (comment.artifactHash !== undefined) {
      clean.artifactHash = requireString(comment.artifactHash, `comments[${index}].artifactHash`, 128)
    }
    return clean
  })
}

/**
 * Validate one anchor and copy only its known fields.
 * @param {unknown} value - the candidate anchor.
 * @param {string} name - diagnostic name.
 * @returns {object} a clean anchor.
 */
function normaliseAnchor(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'bad-request', `${name} must be an object`)
  }
  const kind = value.kind
  if (kind === 'variant') {
    rejectUnknown(value, ['kind'], name)
    return { kind: 'variant' }
  }
  if (kind === 'element') {
    rejectUnknown(value, ['kind', 'selector', 'text'], name)
    const anchor = {
      kind: 'element',
      selector: requireString(value.selector, `${name}.selector`, 500),
    }
    if (value.text !== undefined) anchor.text = optionalString(value.text, `${name}.text`, 500)
    return anchor
  }
  if (kind === 'text') {
    rejectUnknown(value, ['kind', 'quote', 'prefix', 'suffix'], name)
    const anchor = {
      kind: 'text',
      quote: requireString(value.quote, `${name}.quote`, 500),
    }
    if (value.prefix !== undefined) anchor.prefix = optionalString(value.prefix, `${name}.prefix`, 200)
    if (value.suffix !== undefined) anchor.suffix = optionalString(value.suffix, `${name}.suffix`, 200)
    return anchor
  }
  if (kind === 'line') {
    rejectUnknown(value, ['kind', 'path', 'start', 'end'], name)
    const start = positiveInteger(value.start, `${name}.start`)
    const end = positiveInteger(value.end, `${name}.end`)
    if (end < start) throw new HttpError(400, 'bad-request', `${name}.end must be at least ${name}.start`)
    return {
      kind: 'line',
      path: requireString(value.path, `${name}.path`, 500),
      start,
      end,
    }
  }
  throw new HttpError(400, 'bad-request', `${name}.kind must be one of: element, text, line, variant`)
}

/**
 * Refuse fields the anchor shape does not own.
 * @param {Record<string, unknown>} value - the candidate object.
 * @param {string[]} allowed - the field names.
 * @param {string} name - diagnostic name.
 * @returns {void}
 */
function rejectUnknown(value, allowed, name) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new HttpError(400, 'bad-request', `${name}.${key} is not allowed`)
  }
}

/**
 * Read an optional string and keep it bounded.
 * @param {unknown} value - the candidate.
 * @param {string} name - diagnostic name.
 * @param {number} maxLength - maximum length.
 * @returns {string} the string.
 */
function optionalString(value, name, maxLength) {
  if (typeof value !== 'string') throw new HttpError(400, 'bad-request', `${name} must be a string`)
  if (value.length > maxLength) throw new HttpError(400, 'bad-request', `${name} is too long (max ${maxLength} characters)`)
  return value
}

/**
 * Read a positive integer.
 * @param {unknown} value - the candidate.
 * @param {string} name - diagnostic name.
 * @returns {number} the integer.
 */
function positiveInteger(value, name) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new HttpError(400, 'bad-request', `${name} must be a positive integer`)
  }
  return value
}
