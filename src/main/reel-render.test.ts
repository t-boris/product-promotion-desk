// The screens of an AI video (feature ai-video-reel-creation-from-script-to-finished): every stage in the states its owner meets, in English and in
// Russian, the sheets that ask first, the blocks of the Settings and the buttons that open a video. The words as they stand in the
// source are checked in reel-words.test.ts, so that a state no test draws cannot stay in English either.
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import type { Reel, ReelScope, ReelServicesView } from '../shared/reel'
import type { MediaItem } from '../shared/types'
import type { PostOrigin, StudioIdea } from '../shared/studio'
import { postsVideoHref, postsVideoOf, reelHref, studioVideoOf } from '../renderer/src/route'
import { ServiceRow, type KeyStep } from '../renderer/src/pages/ReelServicesCard'
import { dropPost, keepPost, keptPost, type KeptPost } from '../renderer/src/pages/review/kept-post'
import { emptyForm } from '../renderer/src/pages/review/DraftEditor'
import { chooseVideo, emptyQuickForm, quickInput } from '../renderer/src/pages/review/quick/quick-form'
import { toAttachment } from '../renderer/src/pages/review/PostEditorParts'
import { VideoActions } from '../renderer/src/pages/review/quick/OwnVideo'
import { IdeaCard } from '../renderer/src/pages/studio/IdeaCard'
import { ConfirmMakeView } from '../renderer/src/pages/studio/reel/ConfirmMakeSheet'
import { ConsentSheet } from '../renderer/src/pages/studio/reel/ConsentSheet'
import { DeskContext, type ReelDesk } from '../renderer/src/pages/studio/reel/desk'
import { ReelView } from '../renderer/src/pages/studio/reel/ReelPage'
import { DeleteRecordingSheet, WholeRecording } from '../renderer/src/pages/studio/reel/RecordingTools'
import { RedoBox } from '../renderer/src/pages/studio/reel/RedoBox'
import { ShapeChangeSheet } from '../renderer/src/pages/studio/reel/ShapeChangeSheet'
import { DeleteShotSheet } from '../renderer/src/pages/studio/reel/ShotTools'
import { openReel } from '../renderer/src/pages/studio/reel/start-reel'
import { VisualLook } from '../renderer/src/pages/studio/reel/VisualCard'
import { VideosListView } from '../renderer/src/pages/studio/reel/VideosList'
import { keptPart, lackOf, nothingCaptured, readClock, sceneList, scriptBlock, siteOnly } from '../renderer/src/pages/studio/reel/reel-view'
import { ESTIMATES, LIST, SCENES, SERVICES, STATES, VISITED, english, lacking, reelOf } from './reel-fixtures'

vi.hoisted(() => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '#/studio' }, addEventListener: () => undefined, removeEventListener: () => undefined })
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))

import { drawScript } from './reel-subtitles'
const nothing = (): void => undefined
const deskOf = (reel: Reel, services: ReelServicesView | undefined = SERVICES): ReelDesk => ({ reel, services, engine: 'Codex', busy: false, act: async () => true, save: async () => true, go: nothing, askVisit: nothing })
/** What the core says itself (why a step or a scene failed): its words and their Russian are the core's. */
const saidByCore = (reel: Reel): (string | null | undefined)[] => [reel.scriptProblem, reel.redo?.problem, reel.visit?.stop?.reason, reel.making?.voice.problem, reel.making?.assembly.problem, ...(reel.making?.scenes ?? []).map((s) => s.problem), ...reel.visuals.map((v) => v.problem)]
const page = (name: string): string => renderToStaticMarkup(createElement(ReelView, { desk: deskOf(reelOf(name), STATES[name].services) }))
const inDesk = (name: string, element: ReactElement): string => renderToStaticMarkup(createElement(DeskContext.Provider, { value: deskOf(reelOf(name), STATES[name].services) }, element))

const decode = (text: string): string => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
/** What is the owner's own is not translated. */
const NOT_TRANSLATED = /translate="no"|data-no-i18n/
/** The words an element says in its attributes. */
const wordsOfAttributes = (attributes: string): string[] => [...attributes.matchAll(/ (?:placeholder|title|aria-label)="([^"]*)"/g)].map(([, value]) => decode(value))
/** Whether an element has a closing tag, so that something can stand in it. */
const holdsMore = (tag: string, attributes: string): boolean => !/^(input|br|img|path|circle|rect|line|hr|polyline|polygon|ellipse)$/i.test(tag) && !attributes.endsWith('/')
/** The words a person would read or hear: the texts and the labels outside of what is the owner's own, each as the screen's own piece of text. */
function wordsOf(html: string): string[] {
  const found: string[] = [], open: boolean[] = []
  for (const [, close, tag, attributes, text] of html.matchAll(/<(\/?)([a-z0-9]+)((?:"[^"]*"|[^>"])*)>|([^<]+)/gi)) {
    if (text !== undefined) {
      if (!open.includes(true)) found.push(decode(text).trim())
      continue
    }
    if (close) {
      open.pop()
      continue
    }
    const untranslated = NOT_TRANSLATED.test(attributes!)
    if (!open.includes(true) && !untranslated) found.push(...wordsOfAttributes(attributes!))
    if (holdsMore(tag!, attributes!)) open.push(tag === 'textarea' || untranslated)
  }
  return found.filter((words) => /[A-Za-z]{2}/.test(words))
}
const russian = (html: string): string => wordsOf(html).map((text) => translateText(text, 'ru')).join('\n')

// The words are drawn in a page of Electron; the drawing itself is a script, run here with a pen that notes where it draws.
vi.mock('electron', () => ({ WebContentsView: class {} }))

describe('every state of the page', () => {
  it.each(Object.keys(STATES))('%s is drawn, and no word of it stays in English', (name) => {
    const html = page(name)
    expect(html).toContain('data-testid="reel"')
    expect(html).not.toMatch(/undefined|NaN|\[object/)
    expect(html).not.toContain('target="_blank"')
    // The time of a visit is written by the language of the interface, not by a dictionary.
    expect(english(wordsOf(html).filter((words) => !saidByCore(reelOf(name)).includes(words) && !/^[A-Z][a-z]{2} \d{1,2}, \d{4}/.test(words)))).toEqual([])
  })

  it.each([
    ['ask', 'Write the script', 'Написать сценарий'],
    ['ask-post', 'Opened from a new post.', 'Открыто из нового поста.'],
    ['site-ask', 'Visit the site…', 'Зайти на сайт…'],
    ['site-visit', 'What the AI sees', 'Шаг 3 из 4'],
    ['site-login', 'I have signed in, go on', 'Сайт просит войти в аккаунт.'],
    ['site-action', 'The AI waits for your decision: step 4, sending a form.', 'Разрешить отправку'],
    ['site-refused', 'Go on with what was captured', 'Шаг 4 не выполнен: вы не дали разрешения.'],
    ['site-partial', 'Try step 4 again', 'Повторить шаг 4'],
    ['site-done', 'The AI did all 4 steps on', 'ИИ выполнил все 4 шага на'],
    ['script-busy', 'The AI is writing the script…', 'ИИ пишет сценарий…'],
    ['script-error', 'The engine did not answer in time.', 'Не удалось написать сценарий.'],
    ['script', 'Scene 5 is the screen recording itself.', 'Сцена 5 — сама запись экрана.'],
    ['script-partial', 'The script is written from 2 of 4 steps.', 'Сценарий написан по 2 выполненным шагам из 4.'],
    ['script-long', 'The script is 2 s longer than 30 seconds.', 'Сценарий длиннее 30 секунд на 2 с.'],
    ['plan-person', 'Confirm the consent of the person in', 'Подтвердите согласие человека на'],
    ['visuals', 'Approved 4 of 7.', 'Одобрено 4 из 7.'],
    ['visuals-removed', 'Other material is needed for scene 4.', 'Для сцены 4 нужна замена.'],
    ['noservice', 'It is needed for scenes 1, 2, 3 and 6:', 'Он нужен для сцен 1, 2, 3 и 6: их надо оживить.'],
    ['approved', 'You approved the script and all visuals.', 'Сценарий и все визуалы согласованы вами.'],
    ['approved-site', 'Nothing has been sent to the voice service yet.', 'Видеосервис для этого ролика не нужен.'],
    ['making', '2 of 6 scenes are ready', 'Готово 2 из 6 сцен'],
    ['failed', 'Make scenes 3 and 6 again…', 'Повторить сцены 3 и 6…'],
    ['refused', 'Google Gemini Omni refused to make scene 1.', 'Google Gemini Omni отказался создавать сцену 1.'],
    ['speech-refused', 'Google Gemini Speech refused to voice scene 6.', 'Google Gemini Speech отказался озвучивать сцену 6.'],
    ['speech-failed', 'so no scene was paid for.', 'ни одна сцена не оплачена.'],
    ['done', 'Make a post with the video', 'Видео готово и сохранено в библиотеке продукта.'],
    ['done-post', 'Put into the post', 'Вставить в пост'],
    ['redo-compare', 'The new version of scene 3 is ready.', 'Новая версия сцены 3 готова.']
  ])('%s says its words in both languages', (name, inEnglish, inRussian) => {
    expect(wordsOf(page(name)).join('\n') + decode(page(name))).toContain(inEnglish)
    expect(russian(page(name))).toContain(inRussian)
  })
})

describe('what stands in the way', () => {
  const button = (html: string, words: string): string => [...html.matchAll(/<button((?:"[^"]*"|[^>"])*)>(.*?)<\/button>/g)].find((m) => m[2].includes(words))?.[1] ?? 'no such button'
  it('does not start a visit without a shape or an address', () => {
    expect(button(page('site-ask'), 'Visit the site…')).not.toMatch(/ disabled=/)
    expect(button(page('site-noshape'), 'Visit the site…')).toMatch(/ disabled=/)
    expect(button(page('site-bad'), 'Visit the site…')).toMatch(/ disabled=/)
  })
  it('does not accept a script that is too long, nor prepare a photo without the consent', () => {
    expect(button(page('script'), 'Accept the script')).not.toMatch(/ disabled=/)
    expect(button(page('script-long'), 'Accept the script')).toMatch(/ disabled=/)
    expect(button(page('plan'), 'Prepare the visuals')).not.toMatch(/ disabled=/)
    expect(button(page('plan-person'), 'Prepare the visuals')).toMatch(/ disabled=/)
  })
  it('makes nothing before the approval, nor without a service and its key', () => {
    expect(button(page('blocked'), 'Approve the script and the visuals')).toMatch(/ disabled=/)
    expect(button(page('approved'), 'Make the video…')).not.toMatch(/ disabled=/)
    for (const name of ['noservice', 'nokey', 'novoice', 'novoicekey', 'novoice-site']) expect(button(page(name), 'Make the video…'), name).toMatch(/ disabled=/)
  })
  it('offers no way on with material when nothing was captured', () => {
    const html = page('site-error')
    expect(html).not.toContain('Go on with what was captured')
    for (const words of ['Try step 1 again', 'Change the address or the plan', 'Write the script without the site']) expect(html).toContain(words)
    expect(nothingCaptured(reelOf('site-error').visit!)).toBe(true)
  })
  it('needs no video service for a video of the site alone', () => {
    const reel = reelOf('approve-site')
    expect(siteOnly(reel)).toBe(true)
    expect(lackOf(reel, lacking('video', 'service'))).toBeNull()
    expect(lackOf(reelOf('approve'), lacking('video', 'service'))).toBe('video_service')
    expect(lackOf(reel, lacking('voice', 'key'))).toBe('voice_key')
  })
})

describe('the sheets that ask first', () => {
  const SCOPES: Record<string, [state: string, scope: ReelScope]> = {
    confirm: ['approved', { kind: 'video' }], 'confirm-unknown': ['approved', { kind: 'video' }], 'confirm-unknown-voice': ['approved', { kind: 'video' }], 'confirm-site': ['approved-site', { kind: 'video' }],
    retry: ['failed', { kind: 'video' }], 'speech-retry': ['speech-failed-late', { kind: 'video' }], 'redo-confirm': ['done', { kind: 'scene', sceneId: 's3', remark: 'Three children' }], 'all-kept': ['assembly-failed', { kind: 'video' }]
  }
  const sheet = (name: string): string => inDesk(SCOPES[name][0], createElement(ConfirmMakeView, { scope: SCOPES[name][1], estimate: ESTIMATES[name], onClose: nothing, onConfirm: nothing }))
  it.each(Object.keys(SCOPES))('%s: who gets what, for how much', (name) => {
    expect(english(wordsOf(sheet(name)))).toEqual([])
  })
  it('names a price as about, and each service apart', () => {
    const text = russian(sheet('confirm'))
    for (const words of ['около 3,60\u00a0$', 'около 0,10\u00a0$', 'около 3,70\u00a0$', '5 одобренных изображений и текст сценария', '1, 2, 3 и 6', 'Оплатить и создать']) expect(text).toContain(words)
    expect(decode(sheet('confirm'))).toContain('anna.jpg')
    expect(russian(sheet('confirm-unknown'))).toContain('0,10\u00a0$ и цена видео')
    expect(russian(sheet('confirm-site'))).toContain('Оплатить озвучку и создать')
    expect(russian(sheet('retry'))).toContain('Повторить 2 сцены?')
  })
  it.each<[string, string, ReactElement]>([
    ['the consent to a visit', 'site-ask', createElement(ConsentSheet, { shape: '9:16', onClose: nothing })],
    ['another shape', 'script', createElement(ShapeChangeSheet, { shape: '16:9', onClose: nothing })],
    ['a screenshot in use', 'visuals', createElement(DeleteShotSheet, { step: VISITED.steps[1], onClose: nothing })],
    ['a screenshot not in use', 'visuals', createElement(DeleteShotSheet, { step: VISITED.steps[0], onClose: nothing })],
    ['the recording', 'visuals', createElement(DeleteRecordingSheet, { onClose: nothing, onCut: nothing })],
    ['a cut of the recording', 'visuals', createElement(WholeRecording, { mode: 'cut', onMode: nothing, onReplace: nothing })],
    ['a scene again', 'done', createElement(RedoBox, { scene: SCENES[2], number: 3, onClose: nothing })],
    ['a screenshot scene again', 'done', createElement(RedoBox, { scene: SCENES[3], number: 4, onClose: nothing })],
    ['a recording scene again', 'done', createElement(RedoBox, { scene: SCENES[4], number: 5, onClose: nothing })]
  ])('%s is asked in both languages', (_, state, element) => {
    const html = inDesk(state, element)
    expect(wordsOf(html).length).toBeGreaterThan(3)
    expect(english(wordsOf(html))).toEqual([])
  })
})

describe('the Studio, the post and the Settings', () => {
  it('lists the videos with what each waits for', () => {
    const html = renderToStaticMarkup(createElement(VideosListView, { items: LIST, onRemove: nothing }))
    expect(english(wordsOf(html))).toEqual([])
    for (const words of ['Этап «Визуалы» · одобрено 4 из 7', '24 с · в библиотеке продукта', 'Не закончено', 'Продолжить', 'Открыть']) expect(russian(html)).toContain(words)
    expect(html).toContain(`href="${reelHref('r1')}"`)
    expect(renderToStaticMarkup(createElement(VideosListView, { items: [], onRemove: nothing }))).toBe('')
  })
  it('keeps the address of a video and of the way back to a post', () => {
    expect(studioVideoOf(reelHref('r 1'))).toBe('r 1')
    expect(postsVideoOf(postsVideoHref({ formKey: 'k1', mediaId: 'm1' }))).toEqual({ formKey: 'k1', mediaId: 'm1' })
    expect(postsVideoOf('#/posts')).toBeNull()
  })
  it('offers a video on an idea and in the form of a new post', () => {
    const idea: StudioIdea = { id: 'i1', productId: 'p1', title: 'A party', detail: '', source: 'owner', sourceNote: '', parents: [], scores: null, platforms: [], status: 'new', posts: [], results: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' }
    const card = (onMakeVideo?: () => void): string => renderToStaticMarkup(createElement(IdeaCard, { idea, selected: false, selectable: true, knownPlatforms: [], makeHref: '#/posts', onMakeVideo, postHrefOf: () => '#/posts', onSelect: nothing, onStar: nothing, onReject: nothing, onRestore: nothing, onRemove: nothing, onSave: async () => true }))
    expect(card(nothing)).toContain('Make a video')
    expect(card()).not.toContain('Make a video')
    const actions = { pick: { run: nothing, busy: false }, reveal: null, library: null, remove: null }
    expect(renderToStaticMarkup(createElement(VideoActions, { ...actions, create: nothing }))).toContain('Create a video with AI')
    expect(renderToStaticMarkup(createElement(VideoActions, actions))).not.toContain('Create a video with AI')
    for (const words of ['Make a video', 'Create a video with AI']) expect(translateText(words, 'ru')).toMatch(/^С[а-я]+ видео/)
  })
  it('keeps a post left for its video until it is saved or given up', () => {
    const post = (key: string, caption: string): KeptPost => ({ key, productId: 'p1', channelId: 'c1', plannedAt: null, origin: null as PostOrigin | null, form: emptyForm(true), quick: { ...emptyQuickForm(), caption }, picked: ['c1'], lastKind: 'quick', given: { article: null, quick: null }, suggestion: null })
    keepPost(post('a', 'First'))
    keepPost(post('b', 'Second'))
    keepPost(post('a', 'First, changed'))
    expect(keptPost('p1')?.quick.caption).toBe('First, changed')
    expect(keptPost('p1', 'b')?.quick.caption).toBe('Second')
    expect(keptPost('p2', 'b')).toBeNull()
    dropPost('a')
    expect(keptPost('p1')?.key).toBe('b')
    dropPost('b')
    expect(keptPost('p1')).toBeNull()
  })
  const row = (service: ReelServicesView['video'][number], startAt: KeyStep = 'look', error: string | null = null, checking = false): string =>
    renderToStaticMarkup(createElement(ServiceRow, { service, startAt, error, checking, busy: checking, onChoose: nothing, onSave: async () => true, onCheck: nothing, onRemove: nothing }))
  it.each(['video', 'voice'] as const)('asks for the key of the %s service and never shows it', (role) => {
    const ready = SERVICES[role][0], none = lacking(role, 'key')[role][0], unused = lacking(role, 'service')[role][0]
    const refused = { ...ready, key: 'refused' as const, problem: null }
    const drawn = [row(unused), row(none), row(none, 'look', null, true), row(refused), row(ready), row(ready, 'replace'), row(ready, 'remove')]
    for (const html of drawn) expect(english(wordsOf(html))).toEqual([])
    expect(drawn[0]).toContain('Choose this service')
    expect(drawn[1]).toContain('type="password"')
    expect(drawn[4]).not.toContain('<input')
    expect(russian(drawn[4])).toContain('Сохранён в Связке ключей')
    expect(russian(drawn[6])).toContain('Удалить ключ Google?')
  })
})

describe('what the owner is told before a visit, a crop and a payment', () => {
  const textOf = (html: string): string => wordsOf(html).join(' ')
  /** The bright parts of a page: left, top, width and height in percent. */
  const kept = (html: string): number[][] => [...html.matchAll(/class="reel-keep" style="left:([\d.]+)%;top:([\d.]+)%;width:([\d.]+)%;height:([\d.]+)%"/g)].map((m) => m.slice(1).map(Number))
  const RESHAPED = { ...reelOf('visuals'), shape: '16:9' as const, visuals: reelOf('visuals').visuals.map((v) => (v.id === 'v6' ? { ...v, focus: { x: 0.5, y: 0.1 } } : v)) }
  const drawn = (reel: Reel, element: ReactElement, services = SERVICES): string => renderToStaticMarkup(createElement(DeskContext.Provider, { value: deskOf(reel, services) }, element))

  it('names the engine that reads the site, what it sees after the sign-in, and that this cannot be taken back', () => {
    const html = inDesk('site-ask', createElement(ConsentSheet, { shape: '9:16', onClose: nothing }))
    for (const words of ['Codex will read the pages of the site', 'including what is seen after signing in', 'What the engine has read cannot be taken back.', 'not what Codex has already read', 'The consent is for one visit. After you sign in, the application does not ask again.']) expect(textOf(html)).toContain(words)
  })

  it('shows what stays of the screenshots and the recording in another shape, and offers to keep it or to capture again', () => {
    const html = drawn({ ...RESHAPED, shape: '9:16' }, createElement(ShapeChangeSheet, { shape: '16:9', onClose: nothing }))
    // Four screenshots and the recording: the one that is used is cut around the place its scene shows, the others in the middle.
    expect(kept(html)).toEqual([[0, 34.2, 100, 31.6], [0, 0, 100, 31.6], [0, 34.2, 100, 31.6], [0, 34.2, 100, 31.6], [0, 34.2, 100, 31.6]])
    for (const words of ['only the bright part stays', 'Capture again…', 'Keep it, cropped', 'your consent is needed again', 'the sign-in and the permission']) expect(textOf(html)).toContain(words)
  })

  it('marks what stays on every card before the approval, as the scene will show it', () => {
    const html = drawn(RESHAPED, createElement(ReelView, { desk: deskOf(RESHAPED) }))
    expect(html).toContain('data-testid="reel-approve-visual"')
    expect(textOf(html)).toContain('The edges of the frame will be cropped.')
    expect(textOf(html).match(/in 16:9 the bright part stays/g)).toHaveLength(2)
    const step = RESHAPED.visit!.steps[1]
    const card = (move: 'in' | 'down'): number[] => {
      const visual = { ...RESHAPED.visuals[5], move }
      return kept(drawn({ ...RESHAPED, visuals: [visual] }, createElement(VisualLook, { visual, height: 200 })))[0]
    }
    expect(step.shot).toEqual({ width: 1080, height: 1920 })
    expect(card('in')).toEqual([0, 0, 100, 31.6])
    // A frame that goes down shows more of the screenshot than one that comes closer: that is said too.
    expect(card('down')[3]).toBeGreaterThan(31.6)
    expect(kept(drawn(RESHAPED, createElement(VisualLook, { visual: RESHAPED.visuals[6], height: 200 })))).toEqual([[0, 34.2, 100, 31.6]])
  })

  it('offers the languages and the voices of the chosen voice service, and no other', () => {
    const optionsOf = (html: string, name: string): string[] => [...(html.split(`data-testid="${name}"`)[1]?.split('</select>')[0] ?? '').matchAll(/<option value="([^"]*)"/g)].map((m) => m[1])
    const html = page('script')
    expect(optionsOf(html, 'reel-language')).toEqual(SERVICES.voice[0].languages)
    expect(optionsOf(html, 'reel-voice')).toEqual(SERVICES.voice[0].voices.map((voice) => voice.id))
    const other = { ...SERVICES, voice: [{ ...SERVICES.voice[0], languages: ['en', 'de'], voices: [{ id: 'Puck', name: 'Puck', gender: 'male' as const, tone: 'Upbeat' }] }] }
    const another = drawn({ ...reelOf('script'), voice: 'Puck' }, createElement(ReelView, { desk: deskOf(reelOf('script'), other) }), other)
    expect(optionsOf(another, 'reel-voice')).toEqual(['Puck'])
    expect(optionsOf(another, 'reel-language')).toEqual(['en', 'de'])
  })

  it('offers no music anywhere', () => {
    for (const name of Object.keys(STATES)) expect(textOf(page(name)).replace(/and no background music|Music None/g, ''), name).not.toMatch(/music/i)
    expect(textOf(page('ask'))).toContain('no background music')
  })

  it('plays the recording beside its approval, and opens a cut before anything is decided', () => {
    for (const name of ['visuals', 'blocked']) expect(page(name), name).toContain('data-testid="reel-play"')
    const whole = page('visuals').split('data-testid="reel-recording"')[1]
    for (const part of ['data-testid="reel-play"', 'data-testid="reel-recording-approve"', 'data-testid="reel-cut"']) expect(whole).toContain(part)
  })

  it('shows for a video of the site alone the price and the receiver of the voice-over, and no video service', () => {
    const sheet = (name: string, state: string): string => textOf(inDesk(state, createElement(ConfirmMakeView, { scope: { kind: 'video' }, estimate: ESTIMATES[name], onClose: nothing, onConfirm: nothing })))
    const decoded = decode(inDesk('approved-site', createElement(ConfirmMakeView, { scope: { kind: 'video' }, estimate: ESTIMATES['confirm-site'], onClose: nothing, onConfirm: nothing })))
    expect(decoded).toContain('Google Gemini Speech')
    expect(decoded).not.toContain('Google Gemini Omni')
    expect(decoded.match(/class="reel-bill"/g)).toHaveLength(1)
    for (const words of ['Voice-over', 'less than $0.01', 'Who gets it', 'The text of the script']) expect(sheet('confirm-site', 'approved-site')).toContain(words)
    const unknown = { ...ESTIMATES['confirm-site'], voice: { ...ESTIMATES['confirm-site'].voice!, usd: null } }
    expect(textOf(inDesk('approved-site', createElement(ConfirmMakeView, { scope: { kind: 'video' }, estimate: unknown, onClose: nothing, onConfirm: nothing })))).toContain('Cannot be estimated')
    // With animated scenes too, the screenshots are named among what is not sent, never among what is.
    const mixed = sheet('confirm', 'approved')
    expect(mixed).toContain('5 approved pictures and the text of the script')
    expect(mixed).toMatch(/Not sent Screenshots of the site \(scene 4\)\. The screen recording \(scene 5\)\. They are added on this Mac\./)
  })

  it('says nothing of a missing video service when a video needs none', () => {
    for (const how of ['service', 'key'] as const) {
      const html = drawn(reelOf('approved-site'), createElement(ReelView, { desk: deskOf(reelOf('approved-site'), lacking('video', how)) }), lacking('video', how))
      expect(html).not.toContain('data-testid="reel-lack"')
      expect(html).toContain('You approved the script and all visuals.')
    }
    expect(page('noservice')).toContain('data-testid="reel-lack"')
  })

  it('tells beside each key field how to get that key', () => {
    for (const role of ['video', 'voice'] as const) {
      const none = lacking(role, 'key')[role][0]
      const html = renderToStaticMarkup(createElement(ServiceRow, { service: none, startAt: 'look', error: null, checking: false, busy: false, onChoose: nothing, onSave: async () => true, onCheck: nothing, onRemove: nothing }))
      const [, pair] = html.split('class="reel-key-pair"')
      expect(pair).toContain('type="password"')
      expect(pair).toMatch(/<details class="reel-how" open="">.*<ol>(<li>.*?<\/li>){4}<\/ol>/)
      for (const words of ['Create API key', 'Set up billing', 'paste it into the field beside']) expect(pair).toContain(words)
      expect(html).toContain(`data-testid="reel-key-open-${role}"`)
    }
  })

  it('lists every scene of a finished video, of every kind, to watch it and to make it again', () => {
    const rows = page('done').split('data-testid="reel-done-scene"').slice(1)
    expect(rows).toHaveLength(6)
    rows.forEach((row, i) => {
      expect(row).toContain('Watch')
      expect(row).toContain(`data-testid="reel-redo-${i + 1}"`)
    })
    expect(rows[3]).toContain('screenshot')
    expect(rows[4]).toContain('screen recording')
  })

  it('puts the finished video into the post it was begun from, and nothing the owner wrote or chose is lost', () => {
    const file = { id: 'mv', name: 'party.mp4', path: '/m/party.mp4', mime: 'video/mp4', sha256: 'x' } as MediaItem
    const quick = { ...emptyQuickForm(), caption: 'Our party', altText: 'A room', picture: { name: 'a.png', path: '/m/a.png', mime: 'image/png', sha256: 'y', mediaId: 'ma' }, source: 'picture' as const }
    const put = chooseVideo(quick, toAttachment(file))
    expect(put).toEqual({ ...quick, source: 'video', video: { name: 'party.mp4', path: '/m/party.mp4', mime: 'video/mp4', sha256: 'x', mediaId: 'mv' } })
    expect(quickInput(put)).toMatchObject({ text: 'Our party', attachments: [{ mediaId: 'mv' }] })
    // One press: the button of the finished video leads back to that very post.
    expect(page('done-post')).toMatch(/href="[^"]*"[^>]*data-testid="reel-to-post">Put into the post/)
    expect(postsVideoOf(decode(/href="([^"]*)" data-testid="reel-to-post"/.exec(page('done-post'))?.[1] ?? ''))).toEqual({ formKey: 'k1', mediaId: 'mv' })
  })

  it('opens the same page of a video from a post: the one begun before, or a new one', async () => {
    const asked: [string, unknown][] = []
    let begun: unknown = null
    const invoke = window.ppd!.invoke
    window.ppd!.invoke = (async (method: string, args: unknown) => {
      asked.push([method, args])
      return { ok: true, result: method === 'reels.of' ? begun : { id: 'new' } }
    }) as never
    const origin = { kind: 'post' as const, originId: 'k1', title: 'Our party' }
    try {
      await openReel('p1', origin)
      expect(asked).toEqual([['reels.of', { kind: 'post', originId: 'k1' }], ['reels.create', { productId: 'p1', origin }]])
      expect(studioVideoOf(window.location.hash)).toBe('new')
      begun = { id: 'old', video: null }
      await openReel('p1', origin)
      expect(studioVideoOf(window.location.hash)).toBe('old')
      expect(asked).toHaveLength(3)
    } finally {
      window.ppd!.invoke = invoke
      window.location.hash = '#/studio'
    }
  })

  it.each([[1080, 1920], [1920, 1080], [1080, 1080], [1080, 1350]])('draws the subtitles whole inside a frame of %d by %d', (width, height) => {
    const said = 'Tomorrow is the birthday, and nothing is ready at home, so a team comes in the morning and prepares everything for the guests.'
    const plates: number[][] = []
    const lines: [string, number, number][] = []
    let font = 0
    const pen = { set font(value: string) { font = Number(/(\d+)px/.exec(value)?.[1]) }, measureText: (text: string) => ({ width: text.length * font * 0.55 }), beginPath: nothing, fill: nothing, roundRect: (...box: number[]) => plates.push(box), fillText: (...line: [string, number, number]) => lines.push(line) }
    const canvas = { width: 0, height: 0, getContext: () => pen, toDataURL: () => 'data:image/png;base64,' }
    new Function('document', `return ${drawScript(said, { width, height })}`)({ createElement: () => canvas })
    expect([canvas.width, canvas.height]).toEqual([width, height])
    expect(lines.map(([text]) => text).join(' ')).toBe(said)
    expect(lines.length).toBeLessThanOrEqual(3)
    expect(font).toBeGreaterThanOrEqual(Math.min(width, height) * 0.03)
    for (const [x, y, w, h] of plates) {
      expect(x).toBeGreaterThanOrEqual(width * 0.03)
      expect(x + w).toBeLessThanOrEqual(width * 0.97)
      expect(y).toBeGreaterThan(height * 0.5)
      expect(y + h).toBeLessThanOrEqual(height * 0.94)
    }
  })
})

describe('the small rules', () => {
  it('lists scenes, reads times and finds the part that stays', () => {
    expect([sceneList([4]), sceneList([1, 2]), sceneList([1, 2, 6])]).toEqual(['scene 4', 'scenes 1 and 2', 'scenes 1, 2 and 6'])
    expect([readClock('0:28'), readClock('1:05')]).toEqual([28, 65])
    expect(keptPart({ width: 1080, height: 1920 }, '9:16')).toBeNull()
    expect(keptPart({ width: 1080, height: 1920 }, '1:1')).toMatchObject({ width: 1 })
    expect(scriptBlock(SCENES)).toBeNull()
  })
})
