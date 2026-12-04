// "Translate" on the cards of the Studio, rendered to markup (the renderer has no test runner of its own; this file is compiled with the
// renderer): the button with the Feed's own list of languages, the translation under the original, hiding it, what the Russian window shows, and
// the small store that keeps the translations while the window is open. The components import the application's transport, which wants a window
// with the bridge of the preload script: it is stubbed before they load.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { inRussian } from '../shared/i18n/markup-fixture'
import { READING_LANGUAGES } from '../shared/reading-language'
import type { StudioAngle, StudioIdea, StudioSessionDetail, StudioTurn } from '../shared/studio'
import { angleTexts, ideaTexts, textsSignature, type StudioTranslation, type TextField } from '../shared/studio-translate'
import type { AngleCard as AngleCardComponent } from '../renderer/src/pages/studio/AngleCard'
import type { IdeaCard as IdeaCardComponent } from '../renderer/src/pages/studio/IdeaCard'
import type { TranslationView as TranslationViewComponent } from '../renderer/src/pages/studio/StudioTranslate'
import type { WorkbenchView as WorkbenchViewComponent } from '../renderer/src/pages/studio/Workbench'
import { createTranslationStore, currentTranslation, translateLabel, translatePress, translationKey, translationLines, type KeptTranslation } from '../renderer/src/pages/studio/translation-view'

const html = (element: ReactElement): string => renderToStaticMarkup(element)
const from = (markup: string, testId: string): string => markup.slice(markup.indexOf(`data-testid="${testId}"`))
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''

const KNOWN = [{ platform: 'instagram', label: 'Instagram' }]
const SCORES = {
  appeal: { value: 8, reason: 'People stop for a sunset.' },
  clickbait: { value: 2, reason: 'The title says what the post shows.' },
  honesty: { value: 9, reason: 'Every fact is approved.' },
  effort: { value: 6, reason: 'Needs one evening of filming.' }
}
const IDEA = { id: 'i1', productId: 'p1', title: 'A proposal on a yacht', detail: 'Show the route, the sunset and the moment.', source: 'ai', sourceNote: 'romantic trips', parents: [], scores: SCORES, platforms: [], status: 'new', posts: [], results: null, createdAt: '', updatedAt: '' } as unknown as StudioIdea
const ANGLE: StudioAngle = {
  id: 'a1',
  sessionId: 's1',
  turnId: 't2',
  title: 'The route',
  hook: 'You said yes at sunset',
  sketch: 'Open on the ring, then the route.',
  audience: 'Couples planning a proposal',
  format: 'video',
  platforms: ['instagram'],
  scores: SCORES,
  fit: [
    { platform: 'instagram', value: 9, reason: 'Reels reward a first second like this.' },
    { platform: 'mastodon', value: 4, reason: 'Too visual for it.' }
  ],
  risks: '',
  needs: 'Fifteen seconds of footage.',
  parents: [],
  uses: [
    { materialId: 'm1', title: 'yacht.mp4', atMs: 3000, why: 'she says yes' },
    { materialId: 'm2', title: 'a note', atMs: null, why: 'the route is in it' }
  ],
  status: 'new',
  createdAt: ''
}
/** A translation as the core gives it: every text of the card, marked. */
const translated = (kind: StudioTranslation['kind'], id: string, fields: readonly TextField[], language = 'Spanish'): StudioTranslation => ({ kind, id, language, fields: fields.map((field) => ({ key: field.key, text: `ES ${field.text}` })) })
const keptOf = (translation: StudioTranslation, fields: readonly TextField[], shown = true): KeptTranslation => ({ translation, source: textsSignature(fields), shown })

let TranslationView: typeof TranslationViewComponent
let IdeaCard: typeof IdeaCardComponent
let AngleCard: typeof AngleCardComponent
let WorkbenchView: typeof WorkbenchViewComponent

beforeAll(async () => {
  vi.stubGlobal('window', {
    ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} },
    location: { search: '', hash: '' }
  })
  ;({ TranslationView } = await import('../renderer/src/pages/studio/StudioTranslate'))
  ;({ IdeaCard } = await import('../renderer/src/pages/studio/IdeaCard'))
  ;({ AngleCard } = await import('../renderer/src/pages/studio/AngleCard'))
  ;({ WorkbenchView } = await import('../renderer/src/pages/studio/Workbench'))
})

const view = (over: Partial<Parameters<typeof TranslationViewComponent>[0]> = {}): string =>
  html(createElement(TranslationView, { testId: 'idea-i1', current: null, language: 'Spanish', busy: false, error: null, onLanguage: () => undefined, onPress: () => undefined, ...over }))

describe('Translate on a card', () => {
  it('is a button with the list of languages the Feed translates into beside it, and no translation until one is made', () => {
    const markup = view()
    expect(from(markup, 'translate-run-idea-i1')).toMatch(/^data-testid="translate-run-idea-i1"[^>]*>(<[^>]+>)*Translate</)
    const picker = markup.slice(markup.indexOf('<select'), markup.indexOf('</select>'))
    expect(tagOf(markup, 'post-language')).toContain('aria-label="Language to read in"')
    expect([...picker.matchAll(/<option value="([^"]+)"( selected="")?>/g)].map((m) => [m[1], m[2] !== undefined])).toEqual(READING_LANGUAGES.map((language) => [language, language === 'Spanish']))
    expect(markup).not.toContain('data-testid="translation-idea-i1"')
  })

  it('waits while the AI translates: the button says so and neither it nor the list can be pressed', () => {
    const markup = view({ busy: true })
    expect(tagOf(markup, 'translate-run-idea-i1')).toContain('disabled')
    expect(from(markup, 'translate-run-idea-i1')).toContain('Translating…')
    expect(tagOf(markup, 'post-language')).toContain('disabled')
  })

  it('shows every translated text under its label, says what it is, and the button then hides it', () => {
    const fields = ideaTexts(IDEA)
    const markup = view({ current: keptOf(translated('idea', 'i1', fields), fields) })
    expect(from(markup, 'translate-run-idea-i1')).toContain('Hide translation')
    expect(tagOf(markup, 'translate-run-idea-i1')).toContain('aria-expanded="true"')
    const shown = from(markup, 'translation-idea-i1')
    expect(shown).toContain('Translated into Spanish by the AI.')
    expect(tagOf(shown, 'translation-title-idea-i1')).toContain('class="studio-translation-title"')
    expect(from(shown, 'translation-title-idea-i1')).toContain('<span data-no-i18n="true">ES A proposal on a yacht</span>')
    expect(from(shown, 'translation-detail-idea-i1')).toContain('<span data-no-i18n="true">ES Show the route, the sunset and the moment.</span>')
    expect(from(shown, 'translation-sourceNote-idea-i1')).toContain('<span class="muted small">Where it came from</span> <span data-no-i18n="true">ES romantic trips</span>')
    expect(from(shown, 'translation-score.clickbait-idea-i1')).toContain('<span class="muted small">Clickbait</span> <span data-no-i18n="true">ES The title says what the post shows.</span>')
  })

  it('hidden, the translation is not drawn and the button brings it back; another language in the list asks the AI anew', () => {
    const fields = ideaTexts(IDEA)
    const hidden = keptOf(translated('idea', 'i1', fields), fields, false)
    const markup = view({ current: hidden })
    expect(markup).not.toContain('data-testid="translation-idea-i1"')
    expect(from(markup, 'translate-run-idea-i1')).toContain('Show translation')
    expect(tagOf(markup, 'translate-run-idea-i1')).toContain('aria-expanded="false"')
    // The Spanish one stays open under the card while the owner picks German; the button offers the new translation.
    const other = view({ current: keptOf(translated('idea', 'i1', fields), fields), language: 'German' })
    expect(from(other, 'translate-run-idea-i1')).toMatch(/^[^>]*>(<[^>]+>)*Translate</)
    expect(other).toContain('Translated into Spanish by the AI.')
  })

  it('says why a translation failed', () => {
    expect(view({ error: 'The AI answered in a form that could not be used.' })).toContain('The AI answered in a form that could not be used.')
  })
})

describe('the cards that offer it', () => {
  const ideaCard = (over: Partial<Parameters<typeof IdeaCardComponent>[0]> = {}): string =>
    html(createElement(IdeaCard, { idea: IDEA, selected: false, selectable: true, knownPlatforms: KNOWN, makeHref: '#make', postHrefOf: () => '#post', onSelect: () => {}, onStar: () => {}, onReject: () => {}, onRestore: () => {}, onRemove: () => {}, onSave: async () => true, ...over }))
  const angleCard = (angle = ANGLE): string => html(createElement(AngleCard, { angle, chosen: false, selected: false, selectable: true, knownPlatforms: KNOWN, onStatus: () => {}, onSelect: () => {}, onChoose: () => {} }))

  it('an idea card has Translate under its words and above its actions, also when the idea is rejected, and not while it is edited', () => {
    const markup = ideaCard()
    expect(markup.indexOf('data-testid="translate-idea-i1"')).toBeGreaterThan(markup.indexOf('A proposal on a yacht'))
    expect(markup.indexOf('data-testid="translate-idea-i1"')).toBeLessThan(markup.indexOf('data-testid="idea-make-i1"'))
    expect(ideaCard({ idea: { ...IDEA, status: 'rejected' } })).toContain('data-testid="translate-run-idea-i1"')
    expect(ideaCard({ startEditing: true })).not.toContain('data-testid="translate-idea-i1"')
    // The original is on the card as it was written.
    expect(markup).toContain('Show the route, the sunset and the moment.')
  })

  it('an angle card has it above its actions, and a reply of the AI under what it said; the owner’s own turn has none', () => {
    const markup = angleCard()
    expect(markup.indexOf('data-testid="translate-angle-a1"')).toBeLessThan(markup.indexOf('data-testid="angle-keep-a1"'))
    expect(markup.indexOf('data-testid="translate-angle-a1"')).toBeGreaterThan(markup.indexOf('data-testid="angle-needs-a1"'))

    const turn = (id: string, role: StudioTurn['role'], text: string): StudioTurn => ({ id, role, text, ask: 'free', angles: [], createdAt: '' })
    const session: StudioSessionDetail = { id: 's1', productId: 'p1', ideaId: 'i1', title: IDEA.title, chosenAngleId: null, createdAt: '', updatedAt: '', idea: IDEA, turns: [turn('t1', 'owner', 'Give me a way in.'), turn('t2', 'ai', 'One way in; it is strong.')], angles: [] }
    const bench = html(
      createElement(WorkbenchView, {
        session,
        view: 'thread',
        text: '',
        selected: [],
        busy: false,
        blocked: null,
        error: null,
        knownPlatforms: KNOWN,
        backHref: '#back',
        makeHref: '#make',
        onView: () => {},
        onText: () => {},
        onSay: () => {},
        onCross: () => {},
        onClearSelection: () => {},
        onSelect: () => {},
        onStatus: () => {},
        onChoose: () => {}
      })
    )
    expect(from(bench, 'turn-t2')).toContain('data-testid="translate-run-turn-t2"')
    expect(bench).not.toContain('data-testid="translate-turn-t1"')
  })
})

describe('the labels of a translated angle', () => {
  it('follow the card: the hook quoted, each line under the card’s own label, a fit by its platform and a use by its material', () => {
    const fields = angleTexts(ANGLE)
    const lines = translationLines(translated('angle', 'a1', fields).fields, { knownPlatforms: KNOWN, uses: ANGLE.uses.map((use) => use.title) })
    expect(lines.map((line) => [line.key, line.look, line.label, line.name, line.nameIsData])).toEqual([
      ['title', 'title', null, null, false],
      ['hook', 'hook', null, null, false],
      ['sketch', 'text', null, null, false],
      ['audience', 'line', 'For whom', null, false],
      ['needs', 'line', 'You need', null, false],
      ['score.appeal', 'line', 'Appeal', null, false],
      ['score.clickbait', 'line', 'Clickbait', null, false],
      ['score.honesty', 'line', 'Honesty', null, false],
      ['score.effort', 'line', 'Effort', null, false],
      ['fit.instagram', 'line', 'Fits', 'Instagram', false],
      ['fit.mastodon', 'line', 'Fits', 'mastodon', true],
      ['use.0', 'line', 'Uses:', 'yacht.mp4', true],
      ['use.1', 'line', 'Uses:', 'a note', false]
    ])
    const markup = html(createElement(TranslationView, { testId: 'angle-a1', current: keptOf(translated('angle', 'a1', fields), fields), language: 'Spanish', busy: false, error: null, names: { knownPlatforms: KNOWN, uses: ANGLE.uses.map((use) => use.title) }, onLanguage: () => undefined, onPress: () => undefined }))
    expect(from(markup, 'translation-hook-angle-a1')).toContain('<span data-no-i18n="true">“ES You said yes at sunset”</span>')
    expect(from(markup, 'translation-fit.mastodon-angle-a1')).toContain('<span class="muted small" data-no-i18n="true">mastodon</span>')
    expect(from(markup, 'translation-use.0-angle-a1')).toContain('<span class="muted small" data-no-i18n="true">yacht.mp4</span>')
  })
})

describe('in the Russian window', () => {
  it('the application’s own words are Russian and every translated text stays as the AI gave it', () => {
    // Words that read like the application's own, which the Russian window would rewrite were they not marked.
    const fields: TextField[] = [
      { key: 'title', text: 'Settings' },
      { key: 'detail', text: 'Facebook takes it as written.' },
      { key: 'sourceNote', text: 'Search' },
      { key: 'score.appeal', text: 'Cancel' }
    ]
    const translation: StudioTranslation = { kind: 'idea', id: 'i1', language: 'English', fields }
    const shown = inRussian(view({ current: keptOf(translation, fields), language: 'English' })).split('\n')
    for (const kept of ['Settings', 'Facebook takes it as written.', 'Search', 'Cancel']) expect(shown, kept).toContain(kept)
    for (const own of ['Скрыть перевод', 'Переведено ИИ (English).', 'Откуда идея', 'Привлекательность']) expect(shown, own).toContain(own)
    expect(inRussian(view())).toContain('Перевести')
    expect(inRussian(view({ busy: true }))).toContain('Перевод…')
    expect(inRussian(view({ current: keptOf(translation, fields, false), language: 'English' }))).toContain('Показать перевод')
  })
})

describe('the translations the window keeps', () => {
  it('one per card, open when it is made, hidden and shown again without the AI, and told to whoever draws the card', () => {
    const store = createTranslationStore()
    const key = translationKey('idea', 'i1')
    const fields = ideaTexts(IDEA)
    let told = 0
    const stop = store.subscribe(() => (told += 1))
    expect(store.get(key)).toBeNull()
    store.keep(key, translated('idea', 'i1', fields), textsSignature(fields))
    expect(store.get(key)).toMatchObject({ shown: true, translation: { language: 'Spanish' } })
    // The same object until something changes, so a card is not drawn again for nothing.
    expect(store.get(key)).toBe(store.get(key))
    store.show(key, true)
    expect(told).toBe(1)
    store.show(key, false)
    expect(store.get(key)?.shown).toBe(false)
    store.show(key, true)
    expect(told).toBe(3)
    // Another language replaces it; another card has its own.
    store.keep(key, translated('idea', 'i1', fields, 'German'), textsSignature(fields))
    expect(store.get(key)?.translation.language).toBe('German')
    expect(store.get(translationKey('angle', 'i1'))).toBeNull()
    store.show(translationKey('angle', 'i1'), true)
    stop()
    store.show(key, false)
    expect(told).toBe(4)
  })

  it('a translation of words that were edited since is not shown as theirs', () => {
    const fields = ideaTexts(IDEA)
    const kept = keptOf(translated('idea', 'i1', fields), fields)
    expect(currentTranslation(kept, fields)).toBe(kept)
    expect(currentTranslation(kept, ideaTexts({ ...IDEA, detail: 'Another plan.' }))).toBeNull()
    expect(currentTranslation(null, fields)).toBeNull()
  })

  it('a press translates, shows or hides, by what is there for the language chosen', () => {
    const fields = ideaTexts(IDEA)
    const open = keptOf(translated('idea', 'i1', fields), fields)
    expect(translatePress(null, 'Spanish')).toBe('translate')
    expect(translatePress(open, 'Spanish')).toBe('hide')
    expect(translatePress({ ...open, shown: false }, 'Spanish')).toBe('show')
    expect(translatePress(open, 'German')).toBe('translate')
    expect([translateLabel('translate', false), translateLabel('show', false), translateLabel('hide', false), translateLabel('hide', true)]).toEqual(['Translate', 'Show translation', 'Hide translation', 'Translating…'])
  })
})
