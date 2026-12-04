// How the transcription program is asked and how its output is read. The JSON and the progress lines are what whisper.cpp 1.9.6 really wrote on
// the owner's Mac (the Russian test recording, and a real video of the library in which nobody speaks).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { clockOf, SPEECH_LANGUAGES, isSpeechLanguage, speechLanguageName } from '../../shared/transcripts'
import { progressOf, readWhisperJson, textOf, timeoutFor, whisperArgs } from './whisper'

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8')

describe('what the program is started with', () => {
  it('names the model, the sound, the language, the JSON to write, progress, and the voice detection with its model', () => {
    expect(whisperArgs({ model: '/m/speech.bin', vadModel: '/m/vad.bin', wav: '/w/sound.wav', language: 'auto', outBase: '/w/result' })).toEqual([
      '-m', '/m/speech.bin', '-f', '/w/sound.wav', '-l', 'auto', '-oj', '-of', '/w/result', '-pp', '--vad', '-vm', '/m/vad.bin'
    ])
    expect(whisperArgs({ model: 'm', vadModel: 'v', wav: 'w', language: 'ru', outBase: 'o' }).slice(4, 6)).toEqual(['-l', 'ru'])
  })

  it('may run for two minutes and three times the length of the recording', () => {
    expect(timeoutFor(0)).toBe(120_000)
    expect(timeoutFor(600_000)).toBe(120_000 + 1_800_000)
  })
})

describe('the progress it prints', () => {
  it('is read from the lines of a real run, and from nothing else', () => {
    const lines = fixture('progress.stderr').split('\n')
    expect(lines.map(progressOf).filter((p) => p !== null)).toEqual([17, 37, 54, 71, 87, 100])
    expect(progressOf('whisper_full_with_state: auto-detected language: en (p = 0.999874)')).toBeNull()
    expect(progressOf('progress = 250%')).toBe(100)
  })
})

describe('the result it writes', () => {
  it('gives the segments of real Russian speech with their times, and the language', () => {
    const heard = readWhisperJson(JSON.parse(fixture('russian.json')))
    expect(heard.language).toBe('ru')
    expect(heard.segments).toEqual([
      { fromMs: 0, toMs: 6310, text: 'Здравствуйте! Сегодня мы запускаем новую функцию, которая превращает идею в готовую публикацию.' },
      { fromMs: 6630, toMs: 12350, text: 'Она пишет текст, подбирает картинку и ставит публикацию на четверг, на 9.30 утра.' },
      { fromMs: 12650, toMs: 16670, text: 'На прошлой неделе в лист ожидания записались 64 человека.' }
    ])
    expect(textOf(heard.segments)).toMatch(/^Здравствуйте! .* 64 человека\.$/)
  })

  it('says nobody speaks for a real video without speech: no segment, and no language (the program leaves its default there)', () => {
    const raw = JSON.parse(fixture('no-speech.json')) as { result: { language: string } }
    expect(raw.result.language).toBe('en')
    expect(readWhisperJson(raw)).toEqual({ language: null, segments: [] })
  })

  it('leaves out what only marks a sound, so a clip of music and gasps has no speech', () => {
    const segment = (text: string, from = 0) => ({ offsets: { from, to: from + 1000 }, text })
    const marks = { result: { language: 'en' }, transcription: [segment(' [MUSIC]'), segment(' *Gasp*', 1000), segment(' (applause)', 2000), segment(' ♪♪', 3000), segment('   ', 4000), segment(' ...', 5000)] }
    expect(readWhisperJson(marks)).toEqual({ language: null, segments: [] })
    const mixed = { result: { language: 'en' }, transcription: [segment(' [MUSIC]'), segment(' Welcome aboard (finally).', 1000)] }
    expect(readWhisperJson(mixed)).toEqual({ language: 'en', segments: [{ fromMs: 1000, toMs: 2000, text: 'Welcome aboard (finally).' }] })
  })

  it('refuses what is not the program’s JSON', () => {
    expect(() => readWhisperJson({ text: 'hello' })).toThrow(/does not read/)
    expect(() => readWhisperJson({ transcription: [{ text: 'no times' }] })).toThrow(/does not read/)
    expect(() => readWhisperJson(null)).toThrow(/does not read/)
  })
})

describe('the languages and the times', () => {
  it('lists English, Russian and Spanish first, then the others by name, each once', () => {
    expect(SPEECH_LANGUAGES.slice(0, 3)).toEqual([
      { code: 'en', name: 'English' },
      { code: 'ru', name: 'Russian' },
      { code: 'es', name: 'Spanish' }
    ])
    const rest = SPEECH_LANGUAGES.slice(3).map((l) => l.name)
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'en')))
    expect(SPEECH_LANGUAGES).toHaveLength(100)
    expect(new Set(SPEECH_LANGUAGES.map((l) => l.code)).size).toBe(100)
    expect(isSpeechLanguage('yue')).toBe(true)
    expect(isSpeechLanguage('auto')).toBe(false)
    expect(isSpeechLanguage('toString')).toBe(false)
    expect(speechLanguageName('ru')).toBe('Russian')
    expect(speechLanguageName('xx')).toBe('xx')
  })

  it('writes a moment as minutes and seconds, with hours when there are some', () => {
    expect(clockOf(0)).toBe('0:00')
    expect(clockOf(42_900)).toBe('0:42')
    expect(clockOf(725_000)).toBe('12:05')
    expect(clockOf(3_729_000)).toBe('1:02:09')
  })
})
