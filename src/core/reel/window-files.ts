// The files of an AI video as the window gets them: a small picture of a screenshot, a visual or a scene, a piece of a recording or of a made scene to
// play, and the sample of a voice.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import type { ReelFile } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { createLimiter } from '../media/limiter'
import { openPlainFile } from '../media/plain-file'
import { MEDIA_FOLDER } from '../media/store'
import { VOICES } from './google'
import type { ReelServices } from './services'
import { REELS_FOLDER, type ReelDoc, type ReelStore } from './store'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const PIECE = 4 * 1024 * 1024
/** A sentence that says nothing of the owner's: the sample of a voice is heard before anything of the script may leave the computer. */
const SAMPLE: Record<string, string> = {
  ru: 'Здравствуйте! Так будет звучать голос в вашем видео.',
  en: 'Hello! This is how the voice in your video will sound.',
  es: '¡Hola! Así sonará la voz de tu vídeo.',
  de: 'Hallo! So wird die Stimme in Ihrem Video klingen.',
  fr: 'Bonjour ! Voici comment sonnera la voix de votre vidéo.',
  it: 'Ciao! Ecco come suonerà la voce del tuo video.',
  pt: 'Olá! É assim que vai soar a voz do seu vídeo.',
  pl: 'Dzień dobry! Tak będzie brzmiał głos w Twoim filmie.',
  he: 'שלום! כך יישמע הקול בסרטון שלך.'
}

/** The file behind a visual: the site's own material, or the picture drawn for it. */
function visualFile(doc: ReelDoc, visualId: Id): string | null | undefined {
  const visual = doc.visuals.find((v) => v.id === visualId)
  if (visual?.source === 'screenshot') return doc.own.shots[String(visual.shotStep)]
  return visual?.source === 'recording' ? doc.own.recording : doc.own.pictures[visualId]
}

function fileName(doc: ReelDoc, file: ReelFile): string | null | undefined {
  switch (file?.kind) {
    case 'shot':
      return doc.own.shots[String(file.step)]
    case 'visual':
      return visualFile(doc, file.visualId)
    case 'recording':
      return doc.own.recording
    case 'take':
      return doc.own.takes[file.takeId]?.file
    default:
      return undefined
  }
}

export class ReelWindowFiles {
  private readonly reading = createLimiter(3, 30, () => new ApiError('invalid_state', 'Too many pieces of videos are asked for at once. Press play again in a moment.'))

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly services: ReelServices
  ) {}

  private path(id: Id, file: ReelFile): string {
    const name = fileName(this.store.get(id).doc, file)
    if (!name) throw new ApiError('not_found', 'That file is not kept any more.')
    return this.store.path(id, name)
  }

  async picture(id: Id, file: ReelFile, wantedSide?: number): Promise<string> {
    const path = this.path(id, file)
    const side = Math.min(2400, Math.max(64, Math.round(Number(wantedSide) || 800)))
    const tools = this.core.mediaTools
    if (path.endsWith('.mp4')) return (await tools?.poster?.(path, 'video/mp4', side)) ?? ''
    if (tools) return tools.thumbnail(path, side)
    return `data:image/${path.endsWith('.jpg') ? 'jpeg' : path.endsWith('.webp') ? 'webp' : 'png'};base64,${(await readFile(path)).toString('base64')}`
  }

  read(id: Id, args: { file: ReelFile; offset: number; length?: number }): Promise<{ base64: string; total: number }> {
    const path = this.path(id, args.file)
    const { offset } = args
    if (!Number.isSafeInteger(offset) || offset < 0) throw new ApiError('invalid_input', 'Say where in the video to read from.')
    const wanted = Number.isSafeInteger(args.length) && (args.length as number) > 0 ? Math.min(args.length as number, PIECE) : PIECE
    return this.reading(async () => {
      const file = await openPlainFile(path)
      try {
        const { size: total } = await file.stat()
        const piece = Buffer.alloc(Math.max(0, Math.min(wanted, total - offset)))
        const { bytesRead } = piece.length > 0 ? await file.read(piece, 0, piece.length, offset) : { bytesRead: 0 }
        return { base64: piece.subarray(0, bytesRead).toString('base64'), total }
      } finally {
        await file.close().catch(() => undefined)
      }
    })
  }

  /** How a voice sounds, kept after the first time: the same sentence is never paid for twice. */
  async sample(args: { voice: string; language: string }): Promise<string> {
    const text = SAMPLE[args?.language]
    if (!text || !VOICES.some((voice) => voice.id === args.voice)) throw new ApiError('invalid_input', 'The voice service has no such voice.')
    const folder = join(this.core.dataDir, MEDIA_FOLDER, REELS_FOLDER, 'samples')
    const path = join(folder, `${args.voice}-${args.language}.wav`)
    const kept = await readFile(path).catch(() => null)
    if (kept) return `data:audio/wav;base64,${kept.toString('base64')}`
    if (this.services.missing('voice')) throw new ApiError('no_key', 'Choose the voice service in Settings and add its key to hear a voice.')
    let sound: Buffer
    try {
      sound = await this.services.google.speak(await this.services.key('voice'), text, args.voice)
    } catch (error) {
      throw error instanceof ApiError ? error : new ApiError('voice_failed', words(error))
    }
    await mkdir(folder, { recursive: true })
    await writeFile(path, sound)
    return `data:audio/wav;base64,${sound.toString('base64')}`
  }
}
