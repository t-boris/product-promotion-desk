// The core's one way to the network for connectors that work through a platform's own API (DEC-055). A connector never calls fetch itself: it
// asks this port, so a test hands it a fake and nothing else in the application learns how a request is made.
import { openAsBlob } from 'node:fs'
import type { HttpFile, HttpPort, HttpRequest, HttpResponse } from '../ports'

export const DEFAULT_HTTP_TIMEOUT_MS = 30_000
/** An upload of a video may take minutes on a slow line. */
export const UPLOAD_HTTP_TIMEOUT_MS = 10 * 60_000

/** A request that got no answer at all (no connection, a timeout): whether the platform acted on it is not known. */
export class HttpNoAnswerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HttpNoAnswerError'
  }
}

/** How long the platform asked to wait, from a Retry-After header in seconds; null when it did not say. */
export function retryAfterMs(headers: Record<string, string>): number | null {
  const seconds = Number(headers['retry-after'])
  return Number.isFinite(seconds) && seconds >= 0 ? Math.round(seconds * 1000) : null
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>

/** What a request carries: its body, the type that goes with it (a form names its own), and whether a file is in it. */
interface Payload {
  body?: string | FormData | Blob
  contentType?: string
  hasFile: boolean
}

/** A file is read from its path as a stream, never loaded whole (lesson 322). */
const openFile = (file: HttpFile): Promise<Blob> => openAsBlob(file.path, { type: file.mime })

async function formPayload(fields: Record<string, string | HttpFile>): Promise<Payload> {
  const form = new FormData()
  let hasFile = false
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value === 'string') {
      form.append(name, value)
      continue
    }
    hasFile = true
    const whole = await openFile(value)
    form.append(name, value.part ? whole.slice(value.part.start, value.part.end, value.mime) : whole, value.name)
  }
  return { body: form, hasFile }
}

async function payloadOf(req: HttpRequest): Promise<Payload> {
  if (req.json !== undefined) return { body: JSON.stringify(req.json), contentType: 'application/json', hasFile: false }
  if (req.urlencoded) return { body: new URLSearchParams(req.urlencoded).toString(), contentType: 'application/x-www-form-urlencoded', hasFile: false }
  if (req.form) return formPayload(req.form)
  if (req.file) return { body: await openFile(req.file), contentType: req.file.mime, hasFile: true }
  return { hasFile: false }
}

/** Why no answer came. The address may hold a key (Telegram puts the bot token in the path): the error never repeats it. */
function noAnswer(error: unknown, timeoutMs: number): HttpNoAnswerError {
  const name = error instanceof Error ? error.name : ''
  return new HttpNoAnswerError(name === 'TimeoutError' || name === 'AbortError' ? `no answer within ${Math.round(timeoutMs / 1000)} seconds` : 'the connection failed')
}

async function answerOf(response: Response): Promise<HttpResponse> {
  const headers: Record<string, string> = {}
  response.headers.forEach((value, key) => (headers[key.toLowerCase()] = value))
  try {
    return { status: response.status, headers, text: await response.text() }
  } catch {
    throw new HttpNoAnswerError('the answer broke off')
  }
}

async function send(fetchImpl: Fetch, req: HttpRequest): Promise<HttpResponse> {
  const headers: Record<string, string> = { ...(req.headers ?? {}) }
  const { body, contentType, hasFile } = await payloadOf(req)
  if (contentType !== undefined) headers['content-type'] = contentType
  const timeoutMs = req.timeoutMs ?? (hasFile ? UPLOAD_HTTP_TIMEOUT_MS : DEFAULT_HTTP_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetchImpl(req.url, { method: req.method, headers, body, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' })
  } catch (error) {
    throw noAnswer(error, timeoutMs)
  }
  return answerOf(response)
}

/** The real port: Node's fetch. */
export function createHttpPort(fetchImpl: Fetch = (url, init) => fetch(url, init)): HttpPort {
  return { request: (req) => send(fetchImpl, req) }
}
