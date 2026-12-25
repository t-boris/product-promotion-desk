// Google's services for an AI video, through the Gemini API and the owner's own key: scenes animated from the approved pictures (Gemini Omni, which
// Google named in place of Veo when it shut Veo down for these keys on 2026-10-22) and the voice (Gemini Speech). One endpoint serves both:
// POST /v1beta/interactions. Read in the documentation on 2026-12-24 (ai.google.dev/gemini-api/docs/omni, speech-generation, background-execution,
// pricing, api-errors). The key travels in a header only and is never put into an address, a log or a message.

import { readFile } from 'node:fs/promises'
import type { ReelShape, ReelVoice } from '../../shared/reel'
import { HttpNoAnswerError } from '../net/http'
import type { HttpPort, HttpResponse } from '../ports'

const BASE = 'https://generativelanguage.googleapis.com/v1beta'
export const VIDEO_MODEL = 'gemini-omni-1.2-flash'
export const VOICE_MODEL = 'gemini-3.8-flash-tts'
/** Dollars per second of a 720p video and per second of speech (from 2027-01-01, twice the price until then). Only to tell the owner "about". */
export const VIDEO_USD_PER_SECOND = 0.07
export const VOICE_USD_PER_SECOND = 0.00045

/** Pictures of one request, at most (the model takes six). */
export const VIDEO_MAX_PICTURES = 6
const POLL_MS = 5_000
const VIDEO_TIMEOUT_MS = 12 * 60_000
const VOICE_TIMEOUT_MS = 3 * 60_000

export const VOICES: ReelVoice[] = [
  { id: 'Sulafat', name: 'Sulafat', gender: 'female', tone: 'Warm' },
  { id: 'Vindemiatrix', name: 'Vindemiatrix', gender: 'female', tone: 'Gentle' },
  { id: 'Achernar', name: 'Achernar', gender: 'female', tone: 'Soft' },
  { id: 'Leda', name: 'Leda', gender: 'female', tone: 'Youthful' },
  { id: 'Laomedeia', name: 'Laomedeia', gender: 'female', tone: 'Upbeat' },
  { id: 'Kore', name: 'Kore', gender: 'female', tone: 'Firm' },
  { id: 'Achird', name: 'Achird', gender: 'male', tone: 'Friendly' },
  { id: 'Charon', name: 'Charon', gender: 'male', tone: 'Informative' },
  { id: 'Iapetus', name: 'Iapetus', gender: 'male', tone: 'Clear' },
  { id: 'Algieba', name: 'Algieba', gender: 'male', tone: 'Smooth' },
  { id: 'Puck', name: 'Puck', gender: 'male', tone: 'Upbeat' },
  { id: 'Orus', name: 'Orus', gender: 'male', tone: 'Firm' }
]
/** The languages offered for the voice, all in the service's list. */
export const VOICE_LANGUAGES = ['ru', 'en', 'es', 'de', 'fr', 'it', 'pt', 'pl', 'he']

export type ServiceFailure = 'refused' | 'key' | 'money' | 'limit' | 'no_answer' | 'failed'

/** A service did not do what it was asked; the message is for the owner, in words, and never holds the key. */
export class ServiceError extends Error {
  constructor(
    readonly kind: ServiceFailure,
    message: string
  ) {
    super(message)
    this.name = 'ServiceError'
  }
}

interface Part {
  type?: string
  data?: string
  uri?: string
  text?: string
}
interface Interaction {
  id?: string
  status?: string
  steps?: { type?: string; content?: Part[] }[]
  error?: { code?: string | number; message?: string; status?: string }
  errors?: { code?: string; message?: string }[]
}

const REFUSED = /safety|prohibited|blocklist|content_blocked|recitation|policy|recognizable/i

/** What the service said, short and without anything that looks like a key. */
const said = (message: string | undefined): string => (message ?? '').replace(/\b(?:AIza|AQ\.)[\w.-]+/g, '…').replace(/\s+/g, ' ').trim().slice(0, 240)

/** What tells a failure the owner can do something about from the others, and what is said about it. The first that matches counts. */
const FAILURES: { kind: ServiceFailure; matches: (status: number, code: string, words: string) => boolean; message: string }[] = [
  {
    kind: 'key',
    matches: (status, code, words) => status === 401 || status === 403 || /api[_ ]key/i.test(`${code} ${words}`),
    message: 'Google did not accept the key. Check that it was copied whole.'
  },
  {
    kind: 'money',
    matches: (status, code) => status === 402 || /payment_required/i.test(code),
    message: 'Google asks for money on the account of this key: add a prepayment in Google AI Studio and try again.'
  },
  {
    kind: 'limit',
    matches: (status, code) => status === 429 || /quota|resource_exhausted/i.test(code),
    message: "Google's limit for this key is reached for now (new accounts may make a few scenes a minute and some tens a day). Try again later."
  },
  // The service is out of order for a moment: what was ordered there is still being made.
  { kind: 'no_answer', matches: (status) => status >= 500, message: 'Google is overloaded or out of order now. Try again in a few minutes.' }
]

/** The service's own words about a problem, sorted into what the owner can do about it. */
export function failureOf(status: number, code: string, message: string | undefined): ServiceError {
  const words = said(message)
  if (REFUSED.test(code) || (status === 400 && REFUSED.test(words))) return new ServiceError('refused', words || 'The service did not say why.')
  const known = FAILURES.find((failure) => failure.matches(status, code, words))
  if (known) return new ServiceError(known.kind, known.message)
  return new ServiceError('failed', words ? `Google answered: ${words}` : `Google answered with an error (${status}).`)
}

/** Why something that was ordered was not made: the first problem the service names in its answer. */
function orderFailure(body: Interaction): ServiceError {
  const problem = body.errors?.[0]
  return failureOf(200, problem?.code ?? '', problem?.message)
}

export interface VideoRequest {
  prompt: string
  pictures: { path: string; mime: string }[]
  seconds: number
  shape: '9:16' | '16:9'
}

/** The shape the video service makes for a shape of the video: it knows only the tall and the wide one, the rest is cropped. */
export const serviceShape = (shape: ReelShape): '9:16' | '16:9' => (shape === '9:16' || shape === '4:5' ? '9:16' : '16:9')

export class GoogleMedia {
  constructor(
    private readonly http: HttpPort,
    private readonly sleep: (ms: number) => Promise<void>,
    private readonly fetchFile: (url: string, headers: Record<string, string>) => Promise<Buffer> = async (url, headers) => {
      const answer = await fetch(url, { headers, signal: AbortSignal.timeout(5 * 60_000) })
      if (!answer.ok) throw new ServiceError('failed', `The finished scene could not be downloaded (${answer.status}).`)
      return Buffer.from(await answer.arrayBuffer())
    }
  ) {}

  private async call(key: string, method: 'GET' | 'POST', path: string, json?: unknown, timeoutMs = 60_000): Promise<HttpResponse> {
    try {
      return await this.http.request({ method, url: `${BASE}/${path}`, headers: { 'x-goog-api-key': key }, ...(json === undefined ? {} : { json }), timeoutMs })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) throw new ServiceError('no_answer', `Google did not answer: ${error.message}.`)
      throw error
    }
  }

  private read(answer: HttpResponse): Interaction {
    let body: Interaction
    try {
      body = JSON.parse(answer.text) as Interaction
    } catch {
      throw failureOf(answer.status, '', undefined)
    }
    if (answer.status >= 400 || body.error) throw failureOf(answer.status, String(body.error?.code ?? body.error?.status ?? ''), body.error?.message)
    return body
  }

  /** Orders something of a model: a scene or spoken words. */
  private async order(key: string, json: { model: string } & Record<string, unknown>): Promise<Interaction> {
    return this.read(await this.call(key, 'POST', 'interactions', json, VOICE_TIMEOUT_MS))
  }

  /** Whether the key works and sees the model; free. That the account can pay is known only when something is made. */
  async check(key: string, role: 'video' | 'voice'): Promise<void> {
    const answer = await this.call(key, 'GET', `models/${role === 'video' ? VIDEO_MODEL : VOICE_MODEL}`, undefined, 30_000)
    this.read(answer)
  }

  private lastPart(body: Interaction, type: 'video' | 'audio'): Part | null {
    const parts = (body.steps ?? []).filter((step) => step.type === 'model_output').flatMap((step) => step.content ?? [])
    return parts.filter((part) => part.type === type && (part.data || part.uri)).at(-1) ?? null
  }

  /**
   * Starts one scene in the background and returns its number at the service: it is kept before anything is waited for, so that a scene already paid for
   * is collected after a restart instead of being ordered again.
   */
  async startVideo(key: string, request: VideoRequest): Promise<string> {
    const pictures = await Promise.all(request.pictures.slice(0, VIDEO_MAX_PICTURES).map(async (picture) => ({ type: 'image', data: (await readFile(picture.path)).toString('base64'), mime_type: picture.mime })))
    const body = await this.order(key, {
      model: VIDEO_MODEL,
      input: [...pictures, { type: 'text', text: request.prompt }],
      response_format: { type: 'video', aspect_ratio: request.shape, resolution: '720p', duration: `${request.seconds}s` },
      background: true,
      store: true
    })
    if (!body.id) throw new ServiceError('failed', 'Google took the scene but gave no number to ask about it.')
    return body.id
  }

  /** Waits for a started scene and returns its file. */
  async collectVideo(key: string, id: string, signal?: AbortSignal): Promise<Buffer> {
    const until = Date.now() + VIDEO_TIMEOUT_MS
    let silent = 0
    while (Date.now() < until) {
      if (signal?.aborted) throw new ServiceError('no_answer', 'The application stopped waiting for the scene.')
      let body: Interaction | null = null
      try {
        body = this.read(await this.call(key, 'GET', `interactions/${encodeURIComponent(id)}`, undefined, VOICE_TIMEOUT_MS))
        silent = 0
      } catch (error) {
        // Asking again costs nothing: a lost connection is no reason to give up a scene that is being made.
        if (!(error instanceof ServiceError) || error.kind !== 'no_answer' || ++silent > 5) throw error
      }
      const film = body && (await this.film(key, body))
      if (film) return film
      await this.sleep(POLL_MS)
    }
    throw new ServiceError('no_answer', 'Google did not return the scene in time.')
  }

  /** The file of a scene once it is made; null while the service is still at work on it. */
  private async film(key: string, body: Interaction): Promise<Buffer | null> {
    if (body.status === 'failed' || body.status === 'cancelled') throw orderFailure(body)
    if (body.status !== 'completed') return null
    const part = this.lastPart(body, 'video')
    if (part?.data) return Buffer.from(part.data, 'base64')
    // Only an address of the service itself is given the key.
    if (part?.uri?.startsWith(`${BASE}/`)) return this.fetchFile(part.uri, { 'x-goog-api-key': key })
    throw new ServiceError('refused', 'Google returned no video for this scene.')
  }

  /** Speaks one text, word for word; a WAV file. */
  async speak(key: string, text: string, voice: string, style = 'a calm, friendly narrator'): Promise<Buffer> {
    const words = { type: 'text', text, annotations: [{ type: 'speech_metadata', style }] }
    const body = await this.order(key, {
      model: VOICE_MODEL,
      input: [{ type: 'user_input', content: [words] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice }] }
    })
    const part = this.lastPart(body, 'audio')
    if (!part?.data) throw body.errors?.length ? orderFailure(body) : new ServiceError('refused', 'Google returned no sound for these words.')
    return Buffer.from(part.data, 'base64')
  }
}
