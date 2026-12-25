import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { ApiError, LOCAL_ONLY_METHODS, WEB_TOKEN_HEADER, type ApiEvent, type ApiMethod } from '../shared/api'
import type { Core } from '../core/core'

const MAX_BODY = 5 * 1024 * 1024
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2'
}

export interface WebServerOptions {
  core: Core
  port: number
  token: string
  /** Directory holding the built renderer (index.html and assets). */
  staticDir: string
}

export interface RunningWebServer {
  url: string
  port: number
  close(): Promise<void>
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

function tokenMatches(given: string | undefined, expected: string): boolean {
  if (!given) return false
  return timingSafeEqual(digest(given), digest(expected))
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const payload = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)
  res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers })
  res.end(payload)
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > MAX_BODY) throw new ApiError('too_large', 'Request body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const JSON_TYPE = { 'content-type': 'application/json' }

/** Every refusal has the same body: what went wrong as a code and in words. */
function refuse(res: ServerResponse, status: number, error: { code: string; message: string }, headers?: Record<string, string>): void {
  send(res, status, { ok: false, error }, headers)
}

/** What a request handler needs of the running server. */
interface Site {
  core: Core
  token: string
  staticDir: string
  sseClients: Set<ServerResponse>
  /** The Host headers the server answers to: its own loopback names, with the port it really got. */
  allowedHosts(): string[]
}

/** Refuses a request that names a foreign host or comes from a foreign page; true when it was refused. */
function refusedAsForeign(site: Site, req: IncomingMessage, res: ServerResponse): boolean {
  if (!site.allowedHosts().includes(req.headers.host ?? '')) {
    refuse(res, 403, { code: 'forbidden_host', message: 'Host not allowed' })
    return true
  }
  const origin = req.headers.origin
  const allowedOrigins = site.allowedHosts().map((h) => `http://${h}`)
  if (origin !== undefined && !allowedOrigins.includes(origin)) {
    refuse(res, 403, { code: 'forbidden_origin', message: 'Origin not allowed' })
    return true
  }
  return false
}

async function handle(site: Site, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (refusedAsForeign(site, req, res)) return
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`)
  if (req.method === 'POST' && url.pathname.startsWith('/api/')) return answerCall(site, url, req, res)
  if (req.method === 'GET' && url.pathname === '/events') return streamEvents(site, url, req, res)
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(site.staticDir, url.pathname, res)
  return refuse(res, 405, { code: 'method_not_allowed', message: 'Method not allowed' })
}

function tokenOf(req: IncomingMessage): string | undefined {
  const given = req.headers[WEB_TOKEN_HEADER]
  return Array.isArray(given) ? given[0] : given
}

async function answerCall(site: Site, url: URL, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!tokenMatches(tokenOf(req), site.token)) return refuse(res, 401, { code: 'unauthorized', message: 'Missing or wrong token' })
  const method = url.pathname.slice('/api/'.length) as ApiMethod
  // A secret never travels over the loopback web mode (DEC-014); only the Electron window may ask for it.
  if (LOCAL_ONLY_METHODS.has(method)) return refuse(res, 403, { code: 'local_only', message: 'This is only available in the application window.' }, JSON_TYPE)
  const raw = await readBody(req)
  let args: unknown
  try {
    args = raw ? (JSON.parse(raw) as { args?: unknown }).args : undefined
  } catch {
    return refuse(res, 400, { code: 'bad_request', message: 'Body is not valid JSON' })
  }
  try {
    const result = await site.core.router.call(method, args as never)
    return send(res, 200, { ok: true, result: result ?? null }, JSON_TYPE)
  } catch (error) {
    const e = error instanceof ApiError ? error : new ApiError('internal', error instanceof Error ? error.message : String(error))
    return refuse(res, e.code === 'not_implemented' ? 404 : 400, { code: e.code, message: e.message }, JSON_TYPE)
  }
}

/** Keeps the response open as an event stream; the server writes every event of the core to it until the client goes away. */
function streamEvents(site: Site, url: URL, req: IncomingMessage, res: ServerResponse): void {
  if (!tokenMatches(url.searchParams.get('token') ?? undefined, site.token)) return refuse(res, 401, { code: 'unauthorized', message: 'Missing or wrong token' })
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
  res.write(': connected\n\n')
  site.sseClients.add(res)
  const ping = setInterval(() => res.write(': ping\n\n'), 20000)
  req.on('close', () => {
    clearInterval(ping)
    site.sseClients.delete(res)
  })
}

async function serveStatic(staticDir: string, pathname: string, res: ServerResponse): Promise<void> {
  const requested = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '')
  let file = join(staticDir, requested)
  if (!file.startsWith(staticDir + sep) && file !== staticDir) return send(res, 403, 'Forbidden', { 'content-type': 'text/plain' })
  try {
    const info = await stat(file)
    if (info.isDirectory()) file = join(file, 'index.html')
  } catch {
    // Unknown path: single-page app fallback.
    file = join(staticDir, 'index.html')
  }
  try {
    const data = await readFile(file)
    send(res, 200, data, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' })
  } catch {
    send(res, 404, 'The UI has not been built (run npm run build).', { 'content-type': 'text/plain' })
  }
}

/**
 * Loopback web mode (DEC-006): serves the same UI to a browser tab. It binds to 127.0.0.1 only, requires the
 * per-launch token for every API call and event stream, and rejects foreign Host and Origin headers
 * (DNS-rebinding and cross-site protection). Every handler is the same one Electron IPC uses, so no
 * authorization control can be bypassed through it.
 */
export async function startWebServer(options: WebServerOptions): Promise<RunningWebServer> {
  const { core, token, staticDir } = options
  const sseClients = new Set<ServerResponse>()
  const unsubscribe = core.events.subscribe((event: ApiEvent) => {
    const frame = `data: ${JSON.stringify(event)}\n\n`
    for (const client of sseClients) client.write(frame)
  })

  let boundPort = options.port
  const site: Site = { core, token, staticDir, sseClients, allowedHosts: () => [`127.0.0.1:${boundPort}`, `localhost:${boundPort}`] }

  const server: Server = createServer((req, res) => {
    void handle(site, req, res).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!res.headersSent) refuse(res, 500, { code: 'internal', message })
      else res.end()
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (address && typeof address === 'object') boundPort = address.port

  return {
    url: `http://127.0.0.1:${boundPort}/?token=${token}`,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        unsubscribe()
        for (const client of sseClients) client.end()
        sseClients.clear()
        server.close(() => resolve())
        server.closeAllConnections()
      })
  }
}
