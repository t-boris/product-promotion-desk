// The real thing, end to end through the service: the system's converter and the shipped whisper.cpp program transcribe a real recording with
// the real model. It runs only when asked (it needs the 574 MB model on the disk, and takes seconds of the graphics processor):
//
//   PPD_REAL_WHISPER=<folder with both model files> PPD_REAL_WHISPER_FILE=<a recording with Russian speech> npx vitest run src/core/transcribe/real.test.ts
//
// PPD_REAL_WHISPER_SILENT=<a video in which nobody speaks> adds the check of the no-speech guard on a real file.

import { symlinkSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runProcess } from '../../ai/process'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { SPEECH_MODEL, VAD_MODEL } from './models'
import type { TranscriptionService } from './service'

const models = process.env.PPD_REAL_WHISPER
const spoken = process.env.PPD_REAL_WHISPER_FILE
const silent = process.env.PPD_REAL_WHISPER_SILENT

describe.skipIf(!models || !spoken)('a real recording through the service', () => {
  let world: World
  let dataDir: string
  const begin = (): TranscriptionService => {
    dataDir = mkdtempSync(join(tmpdir(), 'ppd-real-whisper-'))
    mkdirSync(join(dataDir, 'models'))
    for (const file of [SPEECH_MODEL, VAD_MODEL]) symlinkSync(join(models as string, file.name), join(dataDir, 'models', file.name))
    world = makeWorld({ deps: { dataDir, transcription: { binary: join(__dirname, '..', '..', '..', 'resources', 'bin', 'darwin-arm64', 'whisper-cli'), run: runProcess } } })
    return world.core.services.transcription as TranscriptionService
  }
  afterAll(async () => {
    await closeWorld(world)
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('transcribes Russian speech with times, detects the language, and says nobody speaks in a clip without speech', async () => {
    const service = begin()
    expect(service.state()).toMatchObject({ available: true, model: { at: 'ready' } })
    const item = await world.core.services.media!.addFile(spoken as string, { productId: world.product.id, name: 'spoken.mov', origin: 'picked', description: '' })
    const started = Date.now()
    service.request({ mediaId: item.id })
    await service.idle()
    const done = service.get(item.id)
    console.log(JSON.stringify({ ms: Date.now() - started, state: done?.state, language: done?.language, durationMs: done?.durationMs, segments: done?.segments }, null, 1))
    expect(done).toMatchObject({ state: 'done', language: 'ru', progress: 100 })
    expect(done?.segments.length).toBeGreaterThan(0)
    expect(done?.text).toMatch(/[а-яё]{4,}/i)
    expect(done?.segments.at(-1)?.toMs).toBeLessThanOrEqual((done?.durationMs ?? 0) + 1000)
    expect(readdirSync(join(dataDir, 'tmp', 'transcribe'))).toEqual([])

    if (silent) {
      const quiet = await world.core.services.media!.addFile(silent, { productId: world.product.id, name: 'silent.mp4', origin: 'picked', description: '' })
      service.request({ mediaId: quiet.id })
      await service.idle()
      console.log(JSON.stringify(service.get(quiet.id)))
      expect(service.get(quiet.id)).toMatchObject({ state: 'no_speech', text: '', segments: [] })
    }
  }, 600_000)
})
