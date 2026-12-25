// The transcription service with a stand-in for the programs: what waits for the model, one recording at a time, progress, cancelling, a run that
// takes too long, a recording without speech or without sound, a second run in a chosen language, the owner's correction, and what an
// interrupted run leaves behind.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { MediaTranscript } from '../../shared/transcripts'
import type { MediaItem } from '../../shared/types'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import type { ProcessRunner, SoundDecoder } from '../ports'
import { mp4Bytes } from '../testing/fakes'
import type { ModelFile } from './models'
import { NOT_ON_THIS_COMPUTER, type TranscriptionService } from './service'
import { DECODE_MAX_BYTES, NoSoundError, TOO_LARGE_TO_DECODE, soundToWav } from './sound'

const RUSSIAN = readFileSync(join(__dirname, 'fixtures', 'russian.json'), 'utf8')
const NO_SPEECH = readFileSync(join(__dirname, 'fixtures', 'no-speech.json'), 'utf8')
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const SPEECH_BYTES = Buffer.from('the speech model')
const VAD_BYTES = Buffer.from('the voice model')
const dataUrl = (bytes: Buffer): string => `data:application/octet-stream;base64,${bytes.toString('base64')}`
const FILES: { speech: ModelFile; vad: ModelFile } = {
  speech: { name: 'speech.bin', url: dataUrl(SPEECH_BYTES), bytes: SPEECH_BYTES.length, sha256: sha(SPEECH_BYTES) },
  vad: { name: 'vad.bin', url: dataUrl(VAD_BYTES), bytes: VAD_BYTES.length, sha256: sha(VAD_BYTES) }
}

/** Waits until the recording's run has started, instead of a fixed pause that a loaded machine can outlast. */
async function running(service: TranscriptionService, mediaId: string): Promise<void> {
  for (let i = 0; i < 300 && service.get(mediaId)?.state !== 'running'; i++) await new Promise((r) => setTimeout(r, 10))
}

/** A stand-in for the two programs. A test sets what the converter and the transcriber do; every start is recorded. */
class FakePrograms {
  readonly started: { command: string; args: string[] }[] = []
  /** The length of the sound the converter writes, in milliseconds; null: it refuses the file. */
  soundMs: number | null = 17_000
  /** The JSON the transcriber writes. */
  json = RUSSIAN
  outcome: 'exited' | 'timeout' = 'exited'
  exitCode = 0
  progress = [17, 54, 100]
  /** Set: the transcriber waits here until it is released or stopped. */
  gate: Promise<void> | null = null
  running = 0
  mostAtOnce = 0

  readonly run: ProcessRunner = async (options) => {
    this.started.push({ command: options.command, args: options.args })
    if (options.command.endsWith('afconvert')) {
      if (this.soundMs === null) return { outcome: 'exited', exitCode: 1, stdout: '', stderr: "Error: Couldn't open input file ('typ?')" }
      writeFileSync(options.args.at(-1) as string, Buffer.alloc(44 + this.soundMs * 32))
      return { outcome: 'exited', exitCode: 0, stdout: '', stderr: '' }
    }
    this.running += 1
    this.mostAtOnce = Math.max(this.mostAtOnce, this.running)
    try {
      for (const percent of this.progress) options.onStderrLine?.(`whisper_print_progress_callback: progress = ${String(percent).padStart(3)}%`)
      if (this.gate) {
        const stopped = new Promise<'aborted'>((resolve) => options.signal?.addEventListener('abort', () => resolve('aborted'), { once: true }))
        if ((await Promise.race([this.gate, stopped])) === 'aborted') return { outcome: 'aborted', exitCode: null, stdout: '', stderr: '' }
      }
      if (this.outcome === 'timeout') return { outcome: 'timeout', exitCode: null, stdout: '', stderr: '' }
      if (this.exitCode === 0) writeFileSync(`${options.args[options.args.indexOf('-of') + 1]}.json`, this.json)
      return { outcome: 'exited', exitCode: this.exitCode, stdout: '', stderr: this.exitCode === 0 ? '' : 'error: failed to initialize whisper context' }
    } finally {
      this.running -= 1
    }
  }
  whisperStarts(): string[][] {
    return this.started.filter((s) => s.command.endsWith('whisper-cli')).map((s) => s.args)
  }
}

let world: World
let dataDir: string
let programs: FakePrograms
afterEach(async () => {
  await closeWorld(world)
  rmSync(dataDir, { recursive: true, force: true })
})

function start(options: { model?: boolean; binary?: string | null; decoder?: SoundDecoder; tools?: boolean } = {}): TranscriptionService {
  dataDir = mkdtempSync(join(tmpdir(), 'ppd-transcribe-'))
  programs = new FakePrograms()
  if (options.model !== false) {
    mkdirSync(join(dataDir, 'models'))
    writeFileSync(join(dataDir, 'models', 'speech.bin'), SPEECH_BYTES)
    writeFileSync(join(dataDir, 'models', 'vad.bin'), VAD_BYTES)
  }
  const binary = options.binary === undefined ? '/app/bin/whisper-cli' : options.binary
  const tools = options.tools === false ? {} : { transcription: { binary, run: programs.run, decoder: options.decoder } }
  world = makeWorld({ deps: { dataDir, speechModelFiles: FILES, ...tools } })
  return world.core.services.transcription as TranscriptionService
}

let made = 0
async function recording(name = 'talk.mp4'): Promise<MediaItem> {
  made += 1
  const source = join(dataDir, `source-${made}.mp4`)
  writeFileSync(source, mp4Bytes(`r${made}`))
  return world.core.services.media!.addFile(source, { productId: world.product.id, name, origin: 'picked', description: '' })
}
const stateOf = (service: TranscriptionService, id: string): string | undefined => service.get(id)?.state
const call = <M extends Parameters<World['core']['router']['call']>[0]>(method: M, args: Parameters<typeof world.core.router.call<M>>[1]) => world.core.router.call(method, args)

describe('where transcription is possible', () => {
  it('says plainly that it is not on a computer without the program, and queues nothing', async () => {
    for (const options of [{ binary: null }, { tools: false }]) {
      const service = start(options)
      expect(service.state()).toMatchObject({ available: false, reason: NOT_ON_THIS_COMPUTER })
      const item = await recording()
      expect(() => service.request({ mediaId: item.id })).toThrow(NOT_ON_THIS_COMPUTER)
      expect(() => service.fetchModel()).toThrow(NOT_ON_THIS_COMPUTER)
      expect(service.get(item.id)).toBeNull()
      // The afterEach closes the last one.
      if ('binary' in options) await closeWorld(world)
    }
  })

  it('takes a video or an audio file only', async () => {
    const service = start()
    const item = await world.core.services.media!.addFile(join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png'), { productId: world.product.id, name: 'p.png', origin: 'picked', description: '' })
    expect(() => service.request({ mediaId: item.id })).toThrow(/Only an audio file or a video/)
    expect(() => service.request({ mediaId: 'nothing' })).toThrow(/not found/i)
  })
})

describe('a recording is transcribed', () => {
  it('gives the text, the segments with their times, the language and the length, and leaves no work file', async () => {
    const service = start()
    const scopes: string[] = []
    world.core.events.subscribe((event) => {
      if (event.type === 'changed') scopes.push(event.scope)
    })
    const item = await recording()
    expect(service.request({ mediaId: item.id })).toMatchObject({ state: 'waiting', languageRequested: 'auto' })
    await service.idle()
    const done = service.get(item.id) as MediaTranscript
    expect(done).toMatchObject({ state: 'done', progress: 100, language: 'ru', edited: false, error: null, durationMs: 17_000 })
    expect(done.segments).toHaveLength(3)
    expect(done.segments[2]).toEqual({ fromMs: 12650, toMs: 16670, text: 'На прошлой неделе в лист ожидания записались 64 человека.' })
    expect(done.text).toBe(done.segments.map((s) => s.text).join(' '))
    expect(done.finishedAt).not.toBeNull()
    // The converter got the library's file and a WAV in the work folder; the program got that WAV, both models and the language.
    const [convert, whisper] = programs.started
    expect(convert.command).toBe('/usr/bin/afconvert')
    expect(convert.args.slice(0, 6)).toEqual(['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1'])
    expect(convert.args[6]).toBe(item.path)
    expect(whisper.command).toBe('/app/bin/whisper-cli')
    expect(whisper.args).toEqual(['-m', join(dataDir, 'models', 'speech.bin'), '-f', convert.args[7], '-l', 'auto', '-oj', '-of', join(dataDir, 'tmp', 'transcribe', item.id, 'result'), '-pp', '--vad', '-vm', join(dataDir, 'models', 'vad.bin')])
    expect(convert.args[7].startsWith(join(dataDir, 'tmp', 'transcribe'))).toBe(true)
    expect(existsSync(join(dataDir, 'tmp', 'transcribe', item.id))).toBe(false)
    expect(scopes).toContain('transcripts')
    expect(scopes).toContain('studio')
    // Asked again without "again", the transcript that exists is the answer and nothing runs.
    expect(service.request({ mediaId: item.id }).state).toBe('done')
    await service.idle()
    expect(programs.whisperStarts()).toHaveLength(1)
    expect(await call('transcripts.get', { mediaId: item.id })).toMatchObject({ state: 'done' })
  })

  it('says nobody speaks when the program hears no speech, and when a video has no sound at all', async () => {
    const service = start()
    programs.json = NO_SPEECH
    const silent = await recording('waves.mp4')
    service.request({ mediaId: silent.id })
    await service.idle()
    expect(service.get(silent.id)).toMatchObject({ state: 'no_speech', text: '', segments: [], language: null, error: null })

    programs.soundMs = null
    const mute = await recording('screen.mp4')
    service.request({ mediaId: mute.id })
    await service.idle()
    expect(service.get(mute.id)).toMatchObject({ state: 'no_speech', error: 'This video has no sound the computer can read.' })
    // The program was not started for it.
    expect(programs.whisperStarts()).toHaveLength(1)
  })

  it('transcribes one recording at a time, in the order they were asked for', async () => {
    const service = start()
    let release: () => void = () => undefined
    programs.gate = new Promise((resolve) => (release = resolve))
    const first = await recording('one.mp4')
    const second = await recording('two.mp4')
    service.request({ mediaId: first.id })
    service.request({ mediaId: second.id })
    // Waits for the first run to reach the gate instead of a fixed pause: under a full run of the tests thirty milliseconds were not always enough.
    for (let i = 0; i < 200 && service.get(first.id)?.progress !== 100; i++) await new Promise((r) => setTimeout(r, 10))
    expect(stateOf(service, first.id)).toBe('running')
    expect(service.get(first.id)?.progress).toBe(100)
    expect(stateOf(service, second.id)).toBe('waiting')
    release()
    await service.idle()
    expect(stateOf(service, first.id)).toBe('done')
    expect(stateOf(service, second.id)).toBe('done')
    expect(programs.mostAtOnce).toBe(1)
    expect(programs.whisperStarts().map((args) => args[args.indexOf('-of') + 1])).toEqual([join(dataDir, 'tmp', 'transcribe', first.id, 'result'), join(dataDir, 'tmp', 'transcribe', second.id, 'result')])
  })

  it('stops a running one when the owner cancels it, and goes on with the next; a waiting one is simply taken out', async () => {
    const service = start()
    programs.gate = new Promise(() => undefined)
    const first = await recording('one.mp4')
    const second = await recording('two.mp4')
    const third = await recording('three.mp4')
    for (const item of [first, second, third]) service.request({ mediaId: item.id })
    await running(service, first.id)
    expect(service.cancel({ mediaId: second.id }).state).toBe('cancelled')
    expect(service.cancel({ mediaId: first.id })).toMatchObject({ state: 'cancelled', text: '' })
    programs.gate = null
    await service.idle()
    expect(stateOf(service, first.id)).toBe('cancelled')
    expect(stateOf(service, second.id)).toBe('cancelled')
    expect(stateOf(service, third.id)).toBe('done')
    expect(readdirSync(join(dataDir, 'tmp', 'transcribe'))).toEqual([])
    expect(() => service.cancel({ mediaId: 'nothing' })).toThrow(/no transcript/)
  })

  it('reports a run that took too long and one the program failed, in words, and goes on', async () => {
    const service = start()
    programs.outcome = 'timeout'
    const slow = await recording('slow.mp4')
    service.request({ mediaId: slow.id })
    await service.idle()
    expect(service.get(slow.id)).toMatchObject({ state: 'failed', error: 'The transcription took too long and was stopped. Try again.', progress: 0 })
    programs.outcome = 'exited'
    programs.exitCode = 3
    const broken = await recording('broken.mp4')
    service.request({ mediaId: broken.id })
    await service.idle()
    expect(service.get(broken.id)).toMatchObject({ state: 'failed', error: 'The transcription program stopped with an error. Try again; the log says more.' })
    // A failed one is tried again when asked.
    programs.exitCode = 0
    service.request({ mediaId: broken.id })
    await service.idle()
    expect(stateOf(service, broken.id)).toBe('done')
  })

  it('runs again in the language the owner chose, in place of the transcript there was', async () => {
    const service = start()
    const item = await recording()
    service.request({ mediaId: item.id })
    await service.idle()
    service.edit({ mediaId: item.id, text: 'Corrected.' })
    const again = await call('transcripts.start', { mediaId: item.id, language: 'es', again: true })
    expect(again).toMatchObject({ state: 'waiting', languageRequested: 'es', text: '', edited: false })
    await service.idle()
    expect(service.get(item.id)).toMatchObject({ state: 'done', languageRequested: 'es', language: 'es', edited: false })
    expect(programs.whisperStarts()[1].slice(4, 6)).toEqual(['-l', 'es'])
    expect(() => service.request({ mediaId: item.id, language: 'klingon', again: true })).toThrow(/Choose a language from the list/)
  })
})

describe('the owner corrects a transcript', () => {
  it('keeps the corrected text and the heard times; only a finished transcript can be corrected', async () => {
    const service = start()
    const item = await recording()
    programs.gate = new Promise(() => undefined)
    service.request({ mediaId: item.id })
    await running(service, item.id)
    expect(() => service.edit({ mediaId: item.id, text: 'x' })).toThrow(/Only a finished transcript/)
    service.cancel({ mediaId: item.id })
    programs.gate = null
    service.request({ mediaId: item.id })
    await service.idle()
    const edited = await call('transcripts.edit', { mediaId: item.id, text: '  Здравствуйте, Борис!\r\nВторая строка.  ' })
    expect(edited).toMatchObject({ text: 'Здравствуйте, Борис!\nВторая строка.', edited: true })
    expect(edited.segments).toHaveLength(3)
    expect(() => service.edit({ mediaId: item.id, text: '   ' })).toThrow(/cannot be empty/)
  })
})

describe('the speech model', () => {
  it('is waited for: a recording asked before it is there starts once it is downloaded', async () => {
    const service = start({ model: false })
    expect(service.state()).toMatchObject({ available: true, model: { at: 'missing' }, modelBytes: SPEECH_BYTES.length + VAD_BYTES.length })
    const item = await recording()
    service.request({ mediaId: item.id })
    await service.idle()
    expect(stateOf(service, item.id)).toBe('waiting')
    expect(programs.started).toEqual([])
    await call('transcripts.fetchModel', undefined)
    const until = Date.now() + 3000
    while (Date.now() < until && stateOf(service, item.id) !== 'done') await new Promise((r) => setTimeout(r, 10))
    expect(stateOf(service, item.id)).toBe('done')
    expect(service.state().model).toEqual({ at: 'ready' })
    expect((await call('transcripts.removeModel', undefined)).model).toEqual({ at: 'missing' })
    // The transcript made stays without the model.
    expect(stateOf(service, item.id)).toBe('done')
  })

  it('is not removed while a recording is being transcribed', async () => {
    const service = start()
    programs.gate = new Promise(() => undefined)
    const item = await recording()
    service.request({ mediaId: item.id })
    await running(service, item.id)
    await expect(service.removeModel()).rejects.toThrow(/being transcribed now/)
  })
})

describe('what an interrupted run leaves', () => {
  it('waits again at the next start, and its work files are gone', async () => {
    const service = start()
    const item = await recording()
    world.core.db.prepare("INSERT INTO media_transcripts (media_id, language_requested, state, progress, created_at) VALUES (?, 'auto', 'running', 40, ?)").run(item.id, '2026-12-03T10:00:00.000Z')
    mkdirSync(join(dataDir, 'tmp', 'transcribe', 'left-over'), { recursive: true })
    writeFileSync(join(dataDir, 'tmp', 'transcribe', 'left-over', 'sound.wav'), 'x')
    await service.recover()
    await service.idle()
    expect(stateOf(service, item.id)).toBe('done')
    expect(existsSync(join(dataDir, 'tmp', 'transcribe', 'left-over'))).toBe(false)
  })
})

describe('the sound of a recording', () => {
  const ok = { outcome: 'exited' as const, exitCode: 0, stdout: '', stderr: '' }
  const refuses: ProcessRunner = async () => ({ ...ok, exitCode: 1 })

  it('comes from the system’s converter, and its length is read from the file it wrote', async () => {
    start()
    const wav = join(dataDir, 'a.wav')
    const run: ProcessRunner = async (options) => {
      writeFileSync(options.args.at(-1) as string, Buffer.alloc(44 + 32 * 2500))
      return ok
    }
    expect(await soundToWav({ run, decoder: null }, '/x/talk.mp4', wav, true)).toBe(2500)
  })

  it('is decoded in the window when the converter refuses the file, unless the file is too large for that', async () => {
    start()
    const wav = join(dataDir, 'b.wav')
    const source = join(dataDir, 'talk.webm')
    writeFileSync(source, 'small')
    const asked: string[] = []
    const decoder: SoundDecoder = {
      decode: async (from, to) => {
        asked.push(from)
        writeFileSync(to, Buffer.alloc(44 + 32 * 1000))
      }
    }
    expect(await soundToWav({ run: refuses, decoder }, source, wav, true)).toBe(1000)
    expect(asked).toEqual([source])

    const big = join(dataDir, 'big.webm')
    writeFileSync(big, '')
    const { truncateSync } = await import('node:fs')
    truncateSync(big, DECODE_MAX_BYTES + 1)
    await expect(soundToWav({ run: refuses, decoder }, big, wav, true)).rejects.toThrow(TOO_LARGE_TO_DECODE)
    expect(TOO_LARGE_TO_DECODE).toContain('300 MB')
    expect(asked).toHaveLength(1)
  })

  it('says there is no sound to read when neither way reads it, in the words of the kind of file', async () => {
    start()
    const wav = join(dataDir, 'c.wav')
    const source = join(dataDir, 'x.webm')
    writeFileSync(source, 'small')
    const fails: SoundDecoder = { decode: async () => Promise.reject(new Error('EncodingError: Unable to decode audio data')) }
    await expect(soundToWav({ run: refuses, decoder: fails }, source, wav, true)).rejects.toThrow(new NoSoundError('This video has no sound the computer can read.'))
    await expect(soundToWav({ run: refuses, decoder: fails }, source, wav, false)).rejects.toThrow('The sound of this file could not be read.')
    await expect(soundToWav({ run: refuses, decoder: null }, source, wav, false)).rejects.toBeInstanceOf(NoSoundError)
  })
})
