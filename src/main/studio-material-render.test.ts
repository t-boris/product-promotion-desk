// The Material of a session of the Studio rendered to markup (this file is compiled with the renderer): an item in each state of its speech, the
// transcript closed, open and in correction, the block about the speech model, the panel empty and filled, what an angle uses, and the words the
// panel decides without the screen. The components import the application's transport, which wants a window: its queries are stubbed first.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { inRussian } from '../shared/i18n/markup-fixture'
import { translateText } from '../shared/i18n/translate'
import type { StudioAngle, StudioMaterial } from '../shared/studio'
import { SPEECH_LANGUAGES, type MediaTranscript, type TranscriptionState } from '../shared/transcripts'
import type * as Hooks from '../renderer/src/hooks'
import type { AngleCard as AngleCardComponent } from '../renderer/src/pages/studio/AngleCard'
import type { MaterialItem as MaterialItemComponent, MaterialItemActions } from '../renderer/src/pages/studio/MaterialItem'
import type { MaterialPanelView as MaterialPanelViewComponent } from '../renderer/src/pages/studio/MaterialPanel'
import type { SpeechModelBlock as SpeechModelBlockComponent } from '../renderer/src/pages/studio/SpeechModelBlock'
import type { TranscriptView as TranscriptViewComponent } from '../renderer/src/pages/studio/TranscriptView'
import { aboutLine, frameMoments, givenLine, materialNote, megabytes, modelOffer, panelTitle, sizeText, speechLine, transcriptTitle, waitsForModel } from '../renderer/src/pages/studio/material-view'
import { withMaterial, emptyQuickForm } from '../renderer/src/pages/review/quick/quick-form'
import { captionArgs } from '../renderer/src/pages/review/quick/ai/caption-logic'
import { loaderWords, takesMany } from '../renderer/src/file-loader'

vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  return { ...real, useQuery: () => ({ data: undefined, error: null, loading: false, reload: () => undefined }) }
})

const html = (element: ReactElement): string => renderToStaticMarkup(element)
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''

const READY: TranscriptionState = { available: true, reason: null, model: { at: 'ready' }, downloadError: null, modelBytes: 574_926_293 }
const MISSING: TranscriptionState = { ...READY, model: { at: 'missing' } }
const DOWNLOADING: TranscriptionState = { ...READY, model: { at: 'downloading', received: 287_000_000, total: 574_926_293 } }
const UNAVAILABLE: TranscriptionState = { ...READY, available: false, reason: 'Speech cannot be turned into text on this computer: the program for it is built only for a Mac with Apple silicon.' }

const transcript = (over: Partial<MediaTranscript> = {}): MediaTranscript => ({
  mediaId: 'v1',
  state: 'done',
  progress: 100,
  languageRequested: 'auto',
  language: 'ru',
  text: 'Привет, это яхта. Он сделал предложение.',
  edited: false,
  segments: [
    { fromMs: 0, toMs: 4000, text: 'Привет, это яхта.' },
    { fromMs: 42_000, toMs: 47_000, text: 'Он сделал предложение.' }
  ],
  error: null,
  durationMs: 65_000,
  createdAt: '2026-12-03T10:00:00Z',
  finishedAt: '2026-12-03T10:00:05Z',
  ...over
})
const item = (id: string, over: Partial<StudioMaterial> = {}): StudioMaterial => ({
  id,
  sessionId: 's1',
  kind: 'video',
  title: 'yacht.mp4',
  text: '',
  position: 1,
  createdAt: '2026-12-03T10:00:00Z',
  media: { id: 'v1', name: 'yacht.mp4', mime: 'video/mp4', bytes: 12_400_000, width: 1080, height: 1920 },
  transcript: null,
  frames: [],
  given: null,
  ...over
})
const NOTE = item('n1', { kind: 'note', title: '', text: 'He proposed at sunset; she said yes.', media: null })
const ACTIONS: MaterialItemActions = { onRemove: () => undefined, onEditNote: () => undefined, onTranscribe: () => undefined, onCancelTranscript: () => undefined, onEditTranscript: () => undefined, onCopy: () => undefined }

let MaterialItem: typeof MaterialItemComponent
let MaterialPanelView: typeof MaterialPanelViewComponent
let SpeechModelBlock: typeof SpeechModelBlockComponent
let TranscriptView: typeof TranscriptViewComponent
let AngleCard: typeof AngleCardComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { call: async () => undefined, onChanged: () => () => undefined } })
  ;({ MaterialItem } = await import('../renderer/src/pages/studio/MaterialItem'))
  ;({ MaterialPanelView } = await import('../renderer/src/pages/studio/MaterialPanel'))
  ;({ SpeechModelBlock } = await import('../renderer/src/pages/studio/SpeechModelBlock'))
  ;({ TranscriptView } = await import('../renderer/src/pages/studio/TranscriptView'))
  ;({ AngleCard } = await import('../renderer/src/pages/studio/AngleCard'))
})

const shown = (material: StudioMaterial, speech: TranscriptionState | null = READY, more: Partial<Parameters<typeof MaterialItemComponent>[0]> = {}): string =>
  html(createElement(MaterialItem, { item: material, speech, languages: SPEECH_LANGUAGES, actions: ACTIONS, ...more }))

describe('an item of the material', () => {
  it('names the file as data, says its kind, size and length, and offers Remove that keeps the file in the library', () => {
    const markup = shown(item('m1', { transcript: transcript() }))
    expect(markup).toContain('<div class="studio-material-name" data-no-i18n="true" title="yacht.mp4">yacht.mp4</div>')
    expect(markup).toContain('<span>Video</span><span data-no-i18n="true">12.4 MB</span><span data-no-i18n="true">1:05</span>')
    expect(tagOf(markup, 'material-m1-remove')).toContain('title="Takes it out of this session. The file stays in the library."')
  })

  it('says the speech is not transcribed yet before anything was asked, and while the model is missing', () => {
    expect(shown(item('m1'))).toContain('<span role="status">The speech is not transcribed yet.</span>')
    expect(shown(item('m1', { transcript: transcript({ state: 'waiting', progress: 0 }) }), MISSING)).toContain('The speech is not transcribed yet.')
    expect(shown(item('m1', { transcript: transcript({ state: 'waiting', progress: 0 }) }), MISSING)).not.toContain('material-m1-cancel')
  })

  it('waits in the queue with a way out once the model is there', () => {
    const markup = shown(item('m1', { transcript: transcript({ state: 'waiting', progress: 0 }) }))
    expect(markup).toContain('Waiting to be transcribed…')
    expect(markup).toContain('data-testid="material-m1-cancel"')
  })

  it('shows the progress and Cancel while it is transcribed', () => {
    const markup = shown(item('m1', { transcript: transcript({ state: 'running', progress: 40 }) }))
    expect(markup).toContain('Transcribing on this computer: 40%')
    expect(markup).toMatch(/<progress class="studio-progress"[^>]*value="40"/)
    expect(markup).toContain('data-testid="material-m1-cancel"')
    expect(markup).not.toContain('data-testid="transcript-v1"')
  })

  it('says plainly that no speech was found, and lets the owner try again', () => {
    const markup = shown(item('m1', { transcript: transcript({ state: 'no_speech', text: '', segments: [], language: null }) }))
    expect(markup).toContain('<span role="status">No speech was found in it.</span>')
    expect(markup).toContain('data-testid="material-m1-again"')
    expect(markup).not.toContain('data-testid="transcript-v1"')
  })

  it('says why it failed or that it was stopped, with Transcribe to start it again', () => {
    const failed = shown(item('m1', { transcript: transcript({ state: 'failed', error: 'The sound of this file could not be read.' }) }))
    expect(failed).toContain('The sound of this file could not be read.')
    expect(failed).toContain('data-testid="material-m1-retry"')
    expect(shown(item('m1', { transcript: transcript({ state: 'cancelled' }) }))).toContain('The transcription was stopped.')
  })

  it('says what the AI is given when the text does not fit, and why it sees no frames', () => {
    const markup = shown(item('m1', { transcript: transcript(), given: { chars: 8000, ofChars: 20_000, untilMs: 300_000 } }), READY, { frameProblem: 'The window cannot play this video, so the AI is not shown its frames. What is said in it is still transcribed.' })
    expect(markup).toContain('The AI is given the first 5 minutes.')
    expect(markup).toContain('The window cannot play this video')
  })

  it('shows a note as the owner wrote it, with Edit, and no line about speech', () => {
    const markup = shown(NOTE)
    expect(markup).toContain('<p class="studio-material-note" data-no-i18n="true" data-testid="material-n1-note">He proposed at sunset; she said yes.</p>')
    expect(markup).toContain('data-testid="material-n1-edit"')
    expect(markup).not.toContain('material-n1-state')
    expect(tagOf(markup, 'material-n1-remove')).not.toContain('title=')
  })

  it('is said in Russian, with the owner\'s words left as they are', () => {
    const markup = inRussian(shown(item('m1', { transcript: transcript({ state: 'running', progress: 40 }) })))
    expect(markup).toContain('Расшифровка на этом компьютере: 40%')
    expect(markup.split('\n')).toEqual(expect.arrayContaining(['Видео', 'Удалить', 'Отмена', '12.4 MB', 'Убирает из этой сессии. Файл остаётся в библиотеке.']))
    expect(markup).toContain('yacht.mp4')
    expect(inRussian(shown(NOTE))).toContain('He proposed at sunset; she said yes.')
    expect(inRussian(shown(NOTE))).toContain('36 символов')
  })
})

describe('a transcript', () => {
  const view = (over: Partial<Parameters<typeof TranscriptViewComponent>[0]> = {}): string =>
    html(createElement(TranscriptView, { transcript: transcript(), languages: SPEECH_LANGUAGES, onEdit: () => undefined, onAgain: () => undefined, onCopy: () => undefined, ...over }))

  it('is closed until the owner opens it, and its heading names the language', () => {
    const markup = view()
    expect(tagOf(markup, 'transcript-v1')).not.toContain('open')
    expect(markup).toContain('<span>Transcript · Russian</span>')
  })

  it('shows each part with its time, as data, with Copy, correction and another language from a dropdown', () => {
    const markup = view({ defaultOpen: true })
    expect(tagOf(markup, 'transcript-v1')).toContain('open')
    expect(markup).toContain('<span class="studio-transcript-time" data-no-i18n="true">0:42</span><span data-no-i18n="true">Он сделал предложение.</span>')
    expect(markup).toContain('data-testid="transcript-v1-copy"')
    expect(markup).toContain('data-testid="transcript-v1-edit"')
    expect(markup).toMatch(/<select[^>]*data-testid="transcript-v1-language"/)
    expect(markup).toContain('>Detect the language</option>')
    for (const language of SPEECH_LANGUAGES.slice(0, 3)) expect(markup).toContain(`>${language.name}</option>`)
    expect(markup).toContain('data-testid="transcript-v1-again"')
  })

  it('opens the text for correction in a field, with Save and Cancel', () => {
    const markup = view({ editing: true })
    expect(markup).toMatch(/<textarea[^>]*data-testid="transcript-v1-text"[^>]*>Привет, это яхта\. Он сделал предложение\.<\/textarea>/)
    expect(markup).toContain('data-testid="transcript-v1-save"')
    expect(markup).toContain('data-testid="transcript-v1-discard"')
    expect(markup).not.toContain('transcript-v1-parts')
    expect(markup).toContain('The AI is given the text as you leave it.')
  })

  it('shows a corrected text as the owner left it and warns that transcribing again replaces it', () => {
    const markup = view({ defaultOpen: true, transcript: transcript({ edited: true, text: 'Привет, это яхта «Вива».' }) })
    expect(markup).toContain('Transcript · Russian · corrected by you')
    expect(markup).toContain('data-testid="transcript-v1-edited">Привет, это яхта «Вива».</p>')
    expect(markup).toContain('Transcribing again replaces your corrections with what is heard.')
  })

  it('is said in Russian around the heard words', () => {
    const markup = inRussian(view({ defaultOpen: true, transcript: transcript({ edited: true }) }))
    expect(markup).toContain('Расшифровка · Russian · исправлена вами')
    expect(markup).toContain('Расшифровать заново как…')
    expect(markup).toContain('Определить язык')
    expect(markup).toContain('Исправить текст')
  })
})

describe('the block about the speech model', () => {
  const block = (speech: TranscriptionState, over: Partial<Parameters<typeof SpeechModelBlockComponent>[0]> = {}): string => html(createElement(SpeechModelBlock, { speech, onDownload: () => undefined, onCancel: () => undefined, ...over }))

  it('offers one button with the size while the model is missing, after saying what waits for it', () => {
    const markup = block(MISSING, { waiting: true })
    expect(markup).toContain('<p class="studio-speech-lead">The speech is not transcribed yet.</p>')
    expect(markup).toMatch(/data-testid="speech-model-download"[^>]*>Download the speech model \(574 MB\)<\/button>/)
    expect(markup.match(/<button/g)).toHaveLength(1)
    expect(markup).toContain('nothing you record is sent anywhere')
  })

  it('shows the progress of the download and the way to stop it', () => {
    const markup = block(DOWNLOADING)
    expect(markup).toMatch(/<progress[^>]*value="49"[^>]*data-testid="speech-model-progress"/)
    expect(markup).toContain('Downloading the speech model: 287 of 574 MB')
    expect(markup).toContain('data-testid="speech-model-cancel"')
    expect(markup).not.toContain('speech-model-download')
  })

  it('says why the last download stopped', () => {
    expect(block({ ...MISSING, downloadError: 'The download was stopped. What came is kept: it continues from there.' })).toContain('data-testid="speech-model-error">The download was stopped.')
  })

  it('offers to remove a downloaded model in the Settings only', () => {
    expect(block(READY, { onRemove: () => undefined })).toContain('data-testid="speech-model-remove"')
    expect(block(READY)).not.toContain('<button')
  })

  it('says so, with no button, on a computer that cannot transcribe', () => {
    const markup = block(UNAVAILABLE)
    expect(markup).toContain('built only for a Mac with Apple silicon')
    expect(markup).not.toContain('<button')
  })

  it('is said in Russian', () => {
    expect(inRussian(block(MISSING, { waiting: true }))).toContain('Скачать модель речи (574 МБ)')
    expect(inRussian(block(DOWNLOADING))).toContain('Скачивание модели речи: 287 из 574 МБ')
    expect(inRussian(block(READY, { onRemove: () => undefined }))).toContain('Удалить модель')
  })
})

describe('the Material panel', () => {
  const panel = (items: StudioMaterial[], over: Partial<Parameters<typeof MaterialPanelViewComponent>[0]> = {}): string =>
    html(createElement(MaterialPanelView, { items, speech: READY, languages: SPEECH_LANGUAGES, open: true, note: '', onToggle: () => undefined, onNote: () => undefined, onAddNote: () => undefined, onChoose: () => undefined, onDownloadModel: () => undefined, onCancelModel: () => undefined, actions: ACTIONS, ...over }))

  it('says what to add while it is empty, with the one file loader and the note field', () => {
    const markup = panel([])
    expect(markup).toContain('data-testid="studio-material-empty"')
    expect(markup).toContain('Choose files…')
    expect(markup).toContain('Drop pictures, videos, recordings or text files here, or')
    expect(markup).toMatch(/<textarea[^>]*data-testid="studio-material-note"/)
    expect(tagOf(markup, 'studio-material-note-add')).toContain('disabled')
    expect(markup).not.toContain('data-testid="speech-model"')
  })

  it('counts its items in the heading and in the button that opens it in a narrow window', () => {
    const markup = panel([item('m1'), NOTE], { open: false })
    expect(markup).toContain('>Material (2)</h3>')
    expect(tagOf(markup, 'studio-material-toggle')).toContain('aria-expanded="false"')
    expect(tagOf(markup, 'studio-material')).toContain('class="studio-material collapsed"')
    expect(panel([item('m1')])).toContain('class="studio-material"')
  })

  it('offers the download of the model where a recording waits for it, once', () => {
    const markup = panel([item('m1'), item('m2', { title: 'talk.m4a', kind: 'audio' })], { speech: MISSING })
    expect(markup.match(/data-testid="speech-model-download"/g)).toHaveLength(1)
    expect(panel([NOTE], { speech: MISSING })).not.toContain('data-testid="speech-model"')
  })

  it('lists what of the chosen files was not taken, each with its reason', () => {
    const markup = panel([], { refused: [{ name: 'plan.pdf', why: 'This kind of file is not read here. Pictures (PNG, JPEG, GIF, WebP), videos (MP4, MOV, M4V, WebM), recordings (MP3, M4A, WAV, AAC, AIFF, OGG, Opus) and text files (TXT, MD, HTML, JSON, CSV) are. Paste the text of a PDF or a Word file as a note.' }] })
    expect(markup).toContain('data-testid="studio-material-refused"')
    expect(markup).toContain('<strong data-no-i18n="true">plan.pdf</strong>')
    expect(inRussian(markup)).toContain('Файлы такого вида здесь не читаются.')
  })

  it('is said in Russian', () => {
    const markup = inRussian(panel([item('m1')]))
    expect(markup).toContain('Материал (1)')
    expect(markup).toContain('Добавить заметку')
    expect(markup).toContain('Перетащите сюда изображения, видео, аудиозаписи или текстовые файлы, или')
  })
})

describe('what an angle uses of the material', () => {
  const angle: StudioAngle = {
    id: 'a1',
    sessionId: 's1',
    turnId: 't1',
    title: 'The yes',
    hook: 'You said yes at sunset',
    sketch: 'Open on the ring.',
    audience: 'Couples',
    format: 'video',
    platforms: ['instagram'],
    scores: { appeal: { value: 8, reason: 'r' }, clickbait: { value: 5, reason: 'r' }, honesty: { value: 9, reason: 'r' }, effort: { value: 4, reason: 'r' } },
    fit: [],
    risks: '',
    needs: '',
    parents: [],
    uses: [
      { materialId: 'm1', title: 'yacht.mp4', atMs: 42_000, why: 'the proposal moment' },
      { materialId: 'n1', title: 'a note', atMs: null, why: '' }
    ],
    status: 'new',
    createdAt: '2026-12-03T10:00:00Z'
  }
  const card = (): string => html(createElement(AngleCard, { angle, knownPlatforms: [{ platform: 'instagram', label: 'Instagram' }], chosen: false, selected: false, selectable: true, onStatus: () => undefined, onSelect: () => undefined, onChoose: () => undefined }))

  it('is said on the card: the file, the moment and why', () => {
    const markup = card()
    expect(markup).toContain('<span>Uses:</span> <span data-no-i18n="true">yacht.mp4</span> <span>at</span> <span data-no-i18n="true">0:42</span> — <span data-no-i18n="true">the proposal moment</span>')
    expect(markup).toContain('<span>Uses:</span> <span>a note</span>')
  })

  it('is said in Russian around the names', () => {
    const markup = inRussian(card())
    expect(markup).toContain('Опирается на:')
    expect(markup.split('\n')).toEqual(expect.arrayContaining(['yacht.mp4', 'на', '0:42', 'the proposal moment', 'заметка']))
  })
})

describe('the words of the panel', () => {
  it('sizes: megabytes are never rounded up on the button, and a small file is said in kilobytes', () => {
    expect(megabytes(574_926_293)).toBe(574)
    expect(sizeText(12_449_000)).toBe('12.4 MB')
    expect(sizeText(4200)).toBe('4 KB')
    expect(sizeText(10)).toBe('1 KB')
  })

  it('the line about an item: a note says its length in characters', () => {
    expect(aboutLine(NOTE)).toEqual([
      { text: 'Note', data: false },
      { text: '36 characters', data: false }
    ])
  })

  it('what the AI is given of a long item', () => {
    expect(givenLine(null)).toBeNull()
    expect(givenLine({ chars: 8000, ofChars: 9000, untilMs: 40_000 })).toBe('The AI is given the first minute.')
    expect(givenLine({ chars: 8000, ofChars: 30_000, untilMs: 720_000 })).toBe('The AI is given the first 12 minutes.')
    expect(givenLine({ chars: 8000, ofChars: 30_000, untilMs: null })).toBe('The AI is given the first 8000 of 30000 characters.')
    expect(givenLine({ chars: 0, ofChars: 500, untilMs: null })).toContain('The AI is not given this text')
  })

  it('the speech line: nothing for a picture or a note, the reason on a computer that cannot transcribe', () => {
    expect(speechLine(NOTE, READY)).toBeNull()
    expect(speechLine(item('p1', { kind: 'picture' }), READY)).toBeNull()
    expect(speechLine(item('m1'), UNAVAILABLE)).toBe(UNAVAILABLE.reason)
    expect(speechLine(item('m1', { transcript: transcript() }), READY)).toBeNull()
    expect(speechLine(item('m1', { transcript: transcript({ state: 'no_speech', error: 'This video has no sound the computer can read.' }) }), READY)).toBe('This video has no sound the computer can read.')
  })

  it('the transcript heading without a language', () => {
    expect(transcriptTitle(transcript({ language: null }))).toBe('Transcript')
  })

  it('the model offer follows the state of the model', () => {
    expect(modelOffer(MISSING)).toEqual({ at: 'missing', label: 'Download the speech model (574 MB)', error: null })
    expect(modelOffer(DOWNLOADING)).toMatchObject({ at: 'downloading', percent: 49 })
    expect(modelOffer(READY)).toEqual({ at: 'ready' })
    expect(modelOffer(UNAVAILABLE).at).toBe('unavailable')
  })

  it('a recording waits for the model until it is ready; a finished one does not', () => {
    expect(waitsForModel([item('m1')], MISSING)).toBe(true)
    expect(waitsForModel([item('m1')], READY)).toBe(false)
    expect(waitsForModel([item('m1')], UNAVAILABLE)).toBe(false)
    expect(waitsForModel([item('m1', { transcript: transcript() })], MISSING)).toBe(false)
    expect(waitsForModel([item('m1')], null)).toBe(false)
  })

  it('frames are spread over the video, never its first or last instant; a very short clip is one picture', () => {
    expect(frameMoments(60)).toEqual([5000, 15_000, 25_000, 35_000, 45_000, 55_000])
    expect(frameMoments(1)).toEqual([500])
    expect(frameMoments(Number.NaN)).toEqual([0])
  })

  it('the heading of the panel', () => {
    expect(panelTitle(0)).toBe('Material')
    expect(panelTitle(3)).toBe('Material (3)')
  })
})

describe('the post form opened from a session with material', () => {
  const VIDEO = { name: 'yacht.mp4', path: '/library/yacht.mp4', mime: 'video/mp4', sha256: 'a', mediaId: 'v1' }
  const PICTURE = { name: 'ring.jpg', path: '/library/ring.jpg', mime: 'image/jpeg', sha256: 'b', mediaId: 'p1' }

  it('puts the video or the picture of the material in an empty quick post, and never replaces what the owner chose', () => {
    expect(withMaterial(emptyQuickForm(), VIDEO)).toMatchObject({ source: 'video', video: VIDEO, picture: null })
    expect(withMaterial(emptyQuickForm(), PICTURE)).toMatchObject({ source: 'picture', picture: PICTURE, video: null })
    const own = { ...emptyQuickForm(), source: 'picture' as const, picture: PICTURE }
    expect(withMaterial(own, VIDEO)).toBe(own)
  })

  it('says which file was put in the post and that the others are in the library', () => {
    const media = [
      { mediaId: 'v1', name: 'yacht.mp4', mime: 'video/mp4' },
      { mediaId: 'p1', name: 'ring.jpg', mime: 'image/jpeg' },
      { mediaId: 'p2', name: 'deck.jpg', mime: 'image/jpeg' }
    ]
    expect(materialNote({ media, preselect: 'v1', hasText: true }, 'yacht.mp4')).toEqual({ placed: 'yacht.mp4', lines: ['is put in the post; 2 more files of the session are in the library.', 'The AI here also reads your notes and what is said in your recordings.'] })
    expect(materialNote({ media: media.slice(0, 2), preselect: 'v1', hasText: false }, 'yacht.mp4')?.lines).toEqual(['is put in the post; 1 more file of the session is in the library.'])
    expect(materialNote({ media: media.slice(0, 1), preselect: 'v1', hasText: false }, 'yacht.mp4')?.lines).toEqual(['is put in the post.'])
    expect(materialNote({ media: [], preselect: null, hasText: true }, null)).toEqual({ placed: null, lines: ['The AI here also reads your notes and what is said in your recordings.'] })
    expect(materialNote({ media: [], preselect: null, hasText: false }, null)).toBeNull()
  })

  it('tells the caption writer which session to read the material of, and nothing when there is none', () => {
    const post = { productId: 'p1', channelId: 'c1', platform: 'instagram', caption: '', angle: '', headline: '', video: false }
    expect(captionArgs({ ...post, sessionId: 's1' }, '').sessionId).toBe('s1')
    expect('sessionId' in captionArgs(post, '')).toBe(false)
  })

  it('the loader of the material takes several files of the four kinds', () => {
    expect(takesMany('session_material')).toBe(true)
    expect(loaderWords('session_material').choose).toBe('Choose files…')
  })
})

describe('what the core says about material and speech', () => {
  it('is said in Russian, with the names and numbers kept', () => {
    const said = [
      'A session holds at most 40 items of material.',
      'A note holds at most 8000 characters; this one has 9120. Shorten it, or split it into two.',
      'Between one and 6 frames are taken of a video.',
      'No text could be read from it.',
      '"talk.m4a" is a recording. A post carries pictures and videos only; a recording can be material of a session in the Studio.',
      '"talk.xyz" is not a recording this application reads (MP3, M4A, WAV, AAC, AIFF, OGG, Opus or WebM audio).',
      '"talk.wav" is larger than 512 MB.',
      '"talk.wav" is empty.',
      '"talk.wav" cannot be read.',
      'The transcript is longer than 200000 characters. Shorten it.',
      'The speech model could not be downloaded: fetch failed. What came is kept; try again.',
      'The server answered 503 for the speech model. Try again later.',
      'The download was stopped. What came is kept: it continues from there.',
      'The downloaded file is not the one expected, so it was removed. Start the download again.',
      'The sound of this file can only be read by loading it whole, and it is larger than 300 MB. Save it as MP4, MOV or M4A and add it again.',
      'This video has no sound the computer can read.',
      'The transcription took too long and was stopped. Try again.',
      'The transcription program stopped with an error. Try again; the log says more.',
      'A recording is being transcribed now. Wait for it, or cancel it first.',
      'Speech cannot be turned into text on this computer: the program for it is built only for a Mac with Apple silicon.',
      'A session of the Studio uses this file as material, so it stays in the library. Remove it from the material first, or leave it.',
      'is put in the post; 2 more files of the session are in the library.',
      'The AI is given the first 12 minutes.',
      'The AI is given the first 8000 of 30000 characters.'
    ]
    for (const line of said) expect(translateText(line, 'ru'), line).toMatch(/[а-я]/)
    for (const line of said) expect(translateText(line, 'ru'), line).not.toMatch(/\b(the|is|of|from)\b/)
    expect(translateText('"talk.wav" is larger than 512 MB.', 'ru')).toBe('«talk.wav» больше 512 МБ.')
    expect(translateText('The AI is given the first 2 minutes.', 'ru')).toBe('ИИ получает первые 2 минуты.')
    expect(translateText('The AI is given the first 21 minutes.', 'ru')).toBe('ИИ получает первую 21 минуту.')
  })
})
