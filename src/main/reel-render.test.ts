// The screens of an AI video (feature ai-video-reel-creation-from-script-to-finished): every stage in the states its owner meets, in English and in
// Russian, the sheets that ask first, the blocks of the Settings and the buttons that open a video. The words as they stand in the
// source are checked in reel-words.test.ts, so that a state no test draws cannot stay in English either.
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import type { Reel, ReelScope, ReelServicesView } from '../shared/reel'
import type { PostOrigin, StudioIdea } from '../shared/studio'
import { postsVideoHref, postsVideoOf, reelHref, studioVideoOf } from '../renderer/src/route'
import { ServiceRow, type KeyStep } from '../renderer/src/pages/ReelServicesCard'
import { dropPost, keepPost, keptPost, type KeptPost } from '../renderer/src/pages/review/kept-post'
import { emptyForm } from '../renderer/src/pages/review/DraftEditor'
import { emptyQuickForm } from '../renderer/src/pages/review/quick/quick-form'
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
import { VideosListView } from '../renderer/src/pages/studio/reel/VideosList'
import { keptPart, lackOf, nothingCaptured, readClock, sceneList, scriptBlock, siteOnly } from '../renderer/src/pages/studio/reel/reel-view'
import { ESTIMATES, LIST, SCENES, SERVICES, STATES, VISITED, english, lacking, reelOf } from './reel-fixtures'

vi.hoisted(() => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '#/studio' }, addEventListener: () => undefined, removeEventListener: () => undefined })
})
vi.mock('../renderer/src/use-hash', () => ({ useHash: () => window.location.hash }))

const nothing = (): void => undefined
const deskOf = (reel: Reel, services: ReelServicesView | undefined = SERVICES): ReelDesk => ({ reel, services, engine: 'Codex', busy: false, act: async () => true, save: async () => true, go: nothing, askVisit: nothing })
/** What the core says itself (why a step or a scene failed): its words and their Russian are the core's. */
const saidByCore = (reel: Reel): (string | null | undefined)[] => [reel.scriptProblem, reel.redo?.problem, reel.visit?.stop?.reason, reel.making?.voice.problem, reel.making?.assembly.problem, ...(reel.making?.scenes ?? []).map((s) => s.problem), ...reel.visuals.map((v) => v.problem)]
const page = (name: string): string => renderToStaticMarkup(createElement(ReelView, { desk: deskOf(reelOf(name), STATES[name].services) }))
const inDesk = (name: string, element: ReactElement): string => renderToStaticMarkup(createElement(DeskContext.Provider, { value: deskOf(reelOf(name), STATES[name].services) }, element))

const decode = (text: string): string => text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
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
    const own = tag === 'textarea' || /translate="no"|data-no-i18n/.test(attributes!)
    if (!open.includes(true) && !/translate="no"|data-no-i18n/.test(attributes!)) for (const [, value] of attributes!.matchAll(/ (?:placeholder|title|aria-label)="([^"]*)"/g)) found.push(decode(value))
    if (!/^(input|br|img|path|circle|rect|line|hr|polyline|polygon|ellipse)$/i.test(tag!) && !attributes!.endsWith('/')) open.push(own)
  }
  return found.filter((words) => /[A-Za-z]{2}/.test(words))
}
const russian = (html: string): string => wordsOf(html).map((text) => translateText(text, 'ru')).join('\n')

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

describe('the small rules', () => {
  it('lists scenes, reads times and finds the part that stays', () => {
    expect([sceneList([4]), sceneList([1, 2]), sceneList([1, 2, 6])]).toEqual(['scene 4', 'scenes 1 and 2', 'scenes 1, 2 and 6'])
    expect([readClock('0:28'), readClock('1:05')]).toEqual([28, 65])
    expect(keptPart({ width: 1080, height: 1920 }, '9:16')).toBeNull()
    expect(keptPart({ width: 1080, height: 1920 }, '1:1')).toMatchObject({ width: 1 })
    expect(scriptBlock(SCENES)).toBeNull()
  })
})
