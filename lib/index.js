/**
 * token-meter-local — host half (plain JavaScript).
 *
 * Intercepts EVERY streaming model call through the `llm/stream` waterfall
 * (conversation turns, session-title generation, compaction, subagents — all of
 * them), passes chunks through untouched, and persists each call's terminal
 * TokenUsage into its own `token_meter_local` storage domain:
 *
 *   table `days`     key: 'YYYY-MM-DD' (local time)  value: DayUsage
 *   table `sessions` key: sessionId                  value: SessionUsage
 *
 * The domain lives in the shared DSH storage backend, completely independent
 * of session logs — archiving or deleting a session never touches statistics.
 *
 * Routes (loopback-only, same-origin as the web shell):
 *   GET  /api/token-meter-local/stats  — every day record + every session record
 *   POST /api/token-meter-local/reset  — delete all collected statistics
 */

/** Stable cordis plugin name. */
export const name = 'token-meter-local'

/** webServer serves the browser half; storageDomain owns durable statistics. */
export const inject = ['webServer', 'storageDomain']

/** API path prefix. */
const API_PREFIX = '/api/token-meter-local'

/** Cap on JSON request bodies. */
const MAX_JSON_BODY_BYTES = 64 * 1024

/** Blank usage accumulator. */
function blankUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0, calls: 0 }
}

/** Local-time day key, lexicographically sortable. */
function dayKeyOf(ts) {
  const d = new Date(ts)
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

/** Extract the numeric fields of a TokenUsage, tolerating absent cache fields. */
function usageFields(usage) {
  return {
    input: Number(usage.inputTokens) || 0,
    output: Number(usage.outputTokens) || 0,
    cacheRead: Number(usage.cacheReadTokens) || 0,
    cacheWrite: Number(usage.cacheWriteTokens) || 0,
    reasoning: Number(usage.reasoningTokens) || 0,
  }
}

/**
 * The domain layer validates records against zod schemas at the durable read
 * boundary. Records written by this plugin are already plain JSON of our own
 * shape, so a structural passthrough satisfies the contract (parse returns the
 * value; safeParse rejects null, which is the medium's "never written" sentinel).
 */
const passthroughSchema = {
  parse: (value) => value,
  safeParse: (value) => ({ success: value !== null }),
}

/** Only answer requests from this machine. */
function isLoopbackRequest(req) {
  const addr = req?.socket?.remoteAddress || ''
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1'
}

/** Write one JSON response. */
function writeJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(text)
}

/** Read one JSON request body (capped), resolving undefined for empty bodies. */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_JSON_BODY_BYTES) {
        reject(new Error('request body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve(undefined)
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

/**
 * Mount the token meter: open the durable domain, intercept model streams,
 * and serve the statistics API.
 */
export function apply(ctx) {
  let domain
  let days
  let sessions
  let ready = false
  // Serializes record decisions; the domain serializes durability underneath.
  let queue = Promise.resolve()

  const opened = ctx.storageDomain
    .open({
      name: 'token_meter_local',
      version: 1,
      tables: {
        days: { valueSchema: passthroughSchema },
        sessions: { valueSchema: passthroughSchema },
      },
    })
    .then((handle) => {
      domain = handle
      days = handle.table('days')
      sessions = handle.table('sessions')
      ready = true
    })
    .catch((error) => {
      ctx.logger?.error?.('token-meter-local: failed to open domain', error)
    })

  ctx.effect(
    () => () => {
      ready = false
      if (domain) void domain.close()
    },
    'token-meter-local: domain',
  )

  /**
   * Fold one finished model call into the day and session aggregates.
   * Never throws: accounting must not disturb the conversation path.
   */
  const record = (meta, usage) => {
    queue = queue
      .then(async () => {
        await opened
        if (!ready) return
        const now = Date.now()
        const add = usageFields(usage)

        const key = dayKeyOf(now)
        const currentDay = days.get(key)
        if (currentDay === undefined) {
          await days.put(key, Object.assign(blankUsage(), add, { calls: 1 }))
        } else {
          await days.update(key, (cur) => ({
            input: cur.input + add.input,
            output: cur.output + add.output,
            cacheRead: cur.cacheRead + add.cacheRead,
            cacheWrite: cur.cacheWrite + add.cacheWrite,
            reasoning: cur.reasoning + add.reasoning,
            calls: cur.calls + 1,
          }))
        }

        const sid = meta.sessionId !== '' ? meta.sessionId : 'unknown'
        const currentSession = sessions.get(sid)
        if (currentSession === undefined) {
          await sessions.put(
            sid,
            Object.assign(blankUsage(), add, {
              calls: 1,
              sessionId: sid,
              provider: meta.provider,
              model: meta.model,
              purpose: meta.purpose !== '' ? meta.purpose : 'conversation',
              firstAt: now,
              lastAt: now,
            }),
          )
        } else {
          await sessions.update(sid, (cur) => ({
            sessionId: sid,
            provider: meta.provider !== '' ? meta.provider : cur.provider,
            model: meta.model !== '' ? meta.model : cur.model,
            purpose: meta.purpose !== '' ? meta.purpose : cur.purpose,
            firstAt: cur.firstAt,
            lastAt: now,
            input: cur.input + add.input,
            output: cur.output + add.output,
            cacheRead: cur.cacheRead + add.cacheRead,
            cacheWrite: cur.cacheWrite + add.cacheWrite,
            reasoning: cur.reasoning + add.reasoning,
            calls: cur.calls + 1,
          }))
        }
      })
      .catch((error) => {
        ctx.logger?.error?.('token-meter-local: record failed', error)
      })
  }

  // Waterfall around every streaming model call: read identity off the frozen
  // GenerateOptions, pass every chunk through untouched, keep the terminal
  // usage snapshot, and account it when the stream settles. Adapters emit one
  // cumulative usage chunk right before `finish`; keeping the last one is the
  // correct fold either way.
  ctx.on('llm/stream', (options, next) => {
    const meta = {
      sessionId: options && options.sessionId !== undefined ? String(options.sessionId) : '',
      provider: options && options.provider !== undefined ? String(options.provider) : '',
      model: options && options.model !== undefined ? String(options.model) : '',
      purpose: options && options.purpose !== undefined ? String(options.purpose) : '',
    }
    const upstream = next()
    return (async function* () {
      let usage
      try {
        for await (const chunk of upstream) {
          if (chunk && chunk.type === 'usage') usage = chunk.usage
          yield chunk
        }
      } finally {
        if (usage !== undefined) record(meta, usage)
      }
    })()
  })

  const statsRoute = {
    kind: 'exact',
    path: API_PREFIX + '/stats',
    handler: async (req, res) => {
      if (!isLoopbackRequest(req)) {
        writeJson(res, 403, { error: 'forbidden: loopback-only' })
        return
      }
      if (req.method !== 'GET') {
        writeJson(res, 405, { error: 'method not allowed: ' + req.method })
        return
      }
      try {
        await opened
        if (!ready) {
          writeJson(res, 200, { ready: false, days: [], sessions: [] })
          return
        }
        const dayList = []
        for (const [key, value] of days.entries()) dayList.push({ date: key, ...value })
        dayList.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        const totalOf = (r) => r.input + r.output + r.cacheRead + r.cacheWrite
        const sessionList = []
        for (const [, value] of sessions.entries()) sessionList.push(value)
        sessionList.sort((a, b) => totalOf(b) - totalOf(a))
        writeJson(res, 200, { ready: true, days: dayList, sessions: sessionList })
      } catch (error) {
        writeJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }

  const resetRoute = {
    kind: 'exact',
    path: API_PREFIX + '/reset',
    handler: async (req, res) => {
      if (!isLoopbackRequest(req)) {
        writeJson(res, 403, { error: 'forbidden: loopback-only' })
        return
      }
      if (req.method !== 'POST') {
        writeJson(res, 405, { error: 'method not allowed: ' + req.method })
        return
      }
      try {
        await readJsonBody(req)
        await opened
        if (!ready) {
          writeJson(res, 200, { ok: false })
          return
        }
        for (const key of [...days.keys()]) await days.delete(key)
        for (const key of [...sessions.keys()]) await sessions.delete(key)
        writeJson(res, 200, { ok: true })
      } catch (error) {
        writeJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
    },
  }

  ctx.effect(
    () => {
      const disposers = [statsRoute, resetRoute].map((route) => ctx.webServer.register(route))
      return () => {
        for (const dispose of disposers) dispose()
      }
    },
    'token-meter-local: routes',
  )
}
