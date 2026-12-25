import { jsonOrUndefined, noteProblem } from '../../shared/problems'
import {
  ApiError,
  WEB_TOKEN_HEADER,
  type ApiArgs,
  type ApiEvent,
  type ApiMethod,
  type ApiResult,
  type Transport
} from '../../shared/api'
import { createFanOut } from './fan-out'

type Envelope = { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } }

interface PreloadBridge {
  invoke(method: string, args: unknown): Promise<Envelope>
  onEvent(handler: (event: ApiEvent) => void): () => void
  /** The path of a file or folder that was dropped on the window. */
  pathOf?(file: File): string
}

declare global {
  interface Window {
    ppd?: PreloadBridge
  }
}

function unwrap<M extends ApiMethod>(envelope: Envelope): ApiResult<M> {
  if (envelope.ok) return envelope.result as ApiResult<M>
  throw new ApiError(envelope.error.code, envelope.error.message)
}

function ipcTransport(bridge: PreloadBridge): Transport {
  // Every hook of every screen subscribes; the bridge adds one ipcRenderer listener per onEvent call, so they share one (BUG-061).
  const subscribe = createFanOut<ApiEvent>((emit) => bridge.onEvent(emit))
  return {
    invoke: async (method, args) => unwrap(await bridge.invoke(method, args)),
    subscribe
  }
}

function webToken(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('token')
  try {
    if (fromUrl) {
      sessionStorage.setItem('ppd-token', fromUrl)
      return fromUrl
    }
    return sessionStorage.getItem('ppd-token') ?? ''
  } catch {
    return fromUrl ?? ''
  }
}

/** Gives an event of the stream, as it was sent, to every handler. */
function handOut(data: string, handlers: Set<(event: ApiEvent) => void>): void {
  const event = jsonOrUndefined(data) as ApiEvent | undefined
  if (event === undefined) {
    noteProblem('window', 'An event of the core could not be read')
    return
  }
  for (const h of handlers) {
    try {
      h(event)
    } catch (error) {
      // One part of the screen that fails must not keep the event from the others.
      noteProblem('window', `A part of the screen failed on the event "${event.type}"`, error)
    }
  }
}

async function post(method: ApiMethod, args: unknown, token: string): Promise<Response> {
  try {
    return await fetch(`/api/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [WEB_TOKEN_HEADER]: token },
      body: JSON.stringify({ args: args ?? null })
    })
  } catch {
    throw new ApiError('offline', 'The application is not reachable.')
  }
}

/** Loopback web mode: same API over HTTP, events over Server-Sent Events (DEC-006). */
function httpTransport(): Transport {
  const token = webToken()
  const handlers = new Set<(event: ApiEvent) => void>()
  let source: EventSource | null = null

  const ensureSource = (): void => {
    if (source) return
    source = new EventSource(`/events?token=${encodeURIComponent(token)}`)
    source.onmessage = (message) => handOut(message.data as string, handlers)
  }

  return {
    async invoke<M extends ApiMethod>(method: M, args: ApiArgs<M>): Promise<ApiResult<M>> {
      const response = await post(method, args, token)
      return unwrap<M>((await response.json()) as Envelope)
    },
    subscribe(handler) {
      handlers.add(handler)
      ensureSource()
      return () => handlers.delete(handler)
    }
  }
}

export const transport: Transport = window.ppd ? ipcTransport(window.ppd) : httpTransport()
