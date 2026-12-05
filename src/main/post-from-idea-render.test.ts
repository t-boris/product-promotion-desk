// A post made from an idea of the Studio arrives written, and changing the channels never loses a word (the owner's two reports of 2026-12-04).
// The renderer has no test runner of its own, and effects do not run in a static render, so the rules live in pure functions tested here
// (`switch-kind.ts`, `studio-write.ts`, `answerCardRequest`), and the screens are rendered to markup in each state a writer can be in.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import { inRussian } from '../shared/i18n/markup-fixture'
import { originOfIdea, suggestionLabel, type MediaSuggestion } from '../shared/studio'
import type { SeriesPost, StudioSeries } from '../shared/studio-series'
import type { Attachment } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type * as Ui from '../renderer/src/ui'
import type { PostDrafter as PostDrafterComponent } from '../renderer/src/pages/review/PostDrafter'
import type { PublicationForm as PublicationFormComponent } from '../renderer/src/pages/review/PublicationForm'
import type { answerCardRequest as AnswerCardRequest } from '../renderer/src/pages/review/quick/store-card'
import type { QuickCaptionAi as QuickCaptionAiComponent } from '../renderer/src/pages/review/quick/ai/QuickCaptionAi'
import type { SeriesList as SeriesListComponent } from '../renderer/src/pages/studio/SeriesList'
import type { PostSuggestion as PostSuggestionComponent, SuggestionLine as SuggestionLineComponent } from '../renderer/src/pages/studio/SuggestionLine'
import { emptyForm } from '../renderer/src/pages/review/DraftEditor'
import { captionArgs } from '../renderer/src/pages/review/quick/ai/caption-logic'
import { kindOfChannels } from '../renderer/src/pages/review/quick/kinds'
import { chooseFile, drawnCard, emptyQuickForm, isCardPicture, withCaption, withHeadline } from '../renderer/src/pages/review/quick/quick-form'
import { channelOnPlatform } from '../renderer/src/pages/review/quick/kinds'
import { WRITING_FROM_IDEA, startsByItself, writtenAgain } from '../renderer/src/pages/review/quick/studio-write'
import { NOTHING_GIVEN, afterTicks, carried, kindAfter, type FormPair } from '../renderer/src/pages/review/quick/switch-kind'
import { postHref } from '../renderer/src/route'

/**
 * What the core answers, the state every action of the screen is in, the presses of the buttons drawn and the calls sent. The modules under test
 * import the application's transport, which wants a window with the bridge of the preload script: it is stubbed before anything is imported.
 */
const { answers, action, presses, invoked } = vi.hoisted(() => {
  const invoked: { method: string; args: unknown }[] = []
  vi.stubGlobal('window', {
    ppd: {
      invoke: (method: string, args: unknown) => {
        invoked.push({ method, args })
        return Promise.resolve({ ok: true, result: { taken: true } })
      },
      onEvent: () => () => {}
    },
    location: { search: '', hash: '' }
  })
  return { answers: new Map<string, unknown>(), action: { busy: false, error: null as string | null }, presses: new Map<string, () => void>(), invoked }
})
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  return {
    ...real,
    useQuery: (method: string) => ({ data: answers.get(method), error: null, loading: false, reload: () => undefined }),
    useAction: (fn: (...args: unknown[]) => Promise<unknown>) => [fn, { ...action }]
  }
})
vi.mock('../renderer/src/ui', async (importOriginal) => {
  const real = await importOriginal<typeof Ui>()
  const Button = (props: Parameters<typeof real.Button>[0]) => {
    const id = (props as Record<string, unknown>)['data-testid']
    if (typeof id === 'string' && props.onClick) presses.set(id, props.onClick as () => void)
    return real.Button(props)
  }
  return { ...real, Button }
})

let PublicationForm: typeof PublicationFormComponent
let QuickCaptionAi: typeof QuickCaptionAiComponent
let PostDrafter: typeof PostDrafterComponent
let SeriesList: typeof SeriesListComponent
let SuggestionLine: typeof SuggestionLineComponent
let PostSuggestion: typeof PostSuggestionComponent
let answerCardRequest: typeof AnswerCardRequest
beforeAll(async () => {
  ;({ PublicationForm } = await import('../renderer/src/pages/review/PublicationForm'))
  ;({ QuickCaptionAi } = await import('../renderer/src/pages/review/quick/ai/QuickCaptionAi'))
  ;({ PostDrafter } = await import('../renderer/src/pages/review/PostDrafter'))
  ;({ SeriesList } = await import('../renderer/src/pages/studio/SeriesList'))
  ;({ SuggestionLine, PostSuggestion } = await import('../renderer/src/pages/studio/SuggestionLine'))
  ;({ answerCardRequest } = await import('../renderer/src/pages/review/quick/store-card'))
})
beforeEach(() => {
  answers.clear()
  presses.clear()
  invoked.length = 0
  action.busy = false
  action.error = null
})

const html = (element: ReactElement): string => renderToStaticMarkup(element)
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''
const PICTURE: Attachment = { name: 'ring.png', path: '/m/ring.png', mime: 'image/png', sha256: 'a', mediaId: 'm1' }
const VIDEO: Attachment = { name: 'yacht.mp4', path: '/m/yacht.mp4', mime: 'video/mp4', sha256: 'b', mediaId: 'm2' }
const CAPTION = 'Tu fecha, hora y lugar de nacimiento bastan para leer tu carta.'
const pair = (over: Partial<FormPair> = {}): FormPair => ({ form: emptyForm(true), quick: emptyQuickForm(), given: NOTHING_GIVEN, ...over })

describe('changing the channels of a new post never loses its words', () => {
  it('what erased the text: with the last channel unticked the kind fell back to the article, whose fields were empty; now the form keeps its kind', () => {
    // The rule the form used before: no ticked channel made an article, so a picture post's caption was swapped for the empty article fields.
    expect(kindOfChannels([])).toBe('article')
    expect(kindAfter([], 'quick')).toBe('quick')
    expect(kindAfter([], 'article')).toBe('article')
    expect(kindAfter(['instagram'], 'article')).toBe('quick')
    expect(kindAfter(['reddit'], 'quick')).toBe('article')

    // Typed text, then Facebook unticked and Instagram ticked: the same fields, word for word.
    const typed = pair({ quick: withHeadline(withCaption(emptyQuickForm(), CAPTION), 'Tu carta natal') })
    let state = afterTicks([], 'quick', typed)
    expect(state).toEqual({ kind: 'quick', pair: typed })
    state = afterTicks(['instagram'], state.kind, state.pair)
    expect(state.pair).toBe(typed)
    state = afterTicks(['instagram', 'facebook'], state.kind, state.pair)
    expect(state.pair.quick.caption).toBe(CAPTION)
    expect(state.pair).toBe(typed)
  })

  it('a tick that changes the kind takes the words, the headline and the picture or video along', () => {
    const typed = pair({ quick: chooseFile(withHeadline(withCaption(emptyQuickForm(), CAPTION), 'Tu carta natal'), VIDEO) })
    const article = afterTicks(['reddit'], 'quick', typed)
    expect(article.kind).toBe('article')
    expect([article.pair.form.text, article.pair.form.attachments]).toEqual([CAPTION, [VIDEO]])
    // The picture post's own fields are kept as they were, for the way back.
    expect(article.pair.quick).toBe(typed.quick)

    // The card's own headline is the article's title; a headline that only follows the caption is not one.
    const withCard = carried('article', pair({ quick: withHeadline(withCaption(emptyQuickForm(), CAPTION), 'Tu carta natal') }))
    expect([withCard.form.title, withCard.form.text, withCard.form.attachments]).toEqual(['Tu carta natal', CAPTION, []])
    expect(carried('article', pair({ quick: withCaption(emptyQuickForm(), CAPTION) })).form.title).toBe('')

    // The other way: an article's text, title and picture become the caption, the card's headline and the post's picture.
    const written = pair({ form: { ...emptyForm(true), title: 'Three facts are enough', text: 'A long text.', attachments: [PICTURE] } })
    const quick = afterTicks(['instagram'], 'article', written).pair.quick
    expect([quick.caption, quick.card.headline, quick.card.headlineEdited, quick.picture, quick.source]).toEqual(['A long text.', 'Three facts are enough', true, PICTURE, 'picture'])
    const bare = afterTicks(['instagram'], 'article', pair({ form: { ...emptyForm(true), text: 'Only a text.' } })).pair.quick
    expect([bare.caption, isCardPicture(bare), drawnCard(bare).headline]).toEqual(['Only a text.', true, 'Only a text.'])
  })

  it('the latest words follow the owner across kinds, and words changed in one kind are never written over by the other', () => {
    let state = afterTicks(['reddit'], 'quick', pair({ quick: withCaption(emptyQuickForm(), 'First words.') }))
    expect(state.pair.form.text).toBe('First words.')
    // Back to the picture post, the caption changed there, and to the article again: the article was not touched, so it follows.
    state = afterTicks(['instagram'], state.kind, state.pair)
    expect(state.pair.quick.caption).toBe('First words.')
    state = { kind: state.kind, pair: { ...state.pair, quick: withCaption(state.pair.quick, 'Second words.') } }
    state = afterTicks(['reddit'], state.kind, state.pair)
    expect(state.pair.form.text).toBe('Second words.')
    // The article edited by the owner: it stays their version; the caption they then change does not replace it.
    state = { kind: state.kind, pair: { ...state.pair, form: { ...state.pair.form, text: 'The article, rewritten by hand.', title: 'My title' } } }
    state = afterTicks(['instagram'], state.kind, state.pair)
    expect(state.pair.quick.caption).toBe('Second words.')
    state = { kind: state.kind, pair: { ...state.pair, quick: withCaption(state.pair.quick, 'Third words.') } }
    state = afterTicks(['reddit'], state.kind, state.pair)
    expect([state.pair.form.text, state.pair.form.title]).toEqual(['The article, rewritten by hand.', 'My title'])
    // Nothing typed anywhere: nothing is invented.
    const empty = pair()
    expect(afterTicks(['reddit'], 'quick', empty).pair).toBe(empty)
    expect(afterTicks(['instagram'], 'article', empty).pair).toBe(empty)
  })

  it('a form that arrived written from an idea keeps the AI’s caption, its headline and the session’s video through every change of channel', () => {
    // As the writer and the session leave the form: the caption, the headline on the card, and the session's video in the post.
    const arrived = pair({ quick: chooseFile(withHeadline(withCaption(emptyQuickForm(), CAPTION), 'Tu carta natal'), VIDEO) })
    let state = { kind: 'quick' as ReturnType<typeof kindAfter>, pair: arrived }
    for (const ticks of [['instagram', 'facebook'], ['facebook'], [], ['threads'], ['threads', 'instagram']]) state = afterTicks(ticks, state.kind, state.pair)
    expect(state).toEqual({ kind: 'quick', pair: arrived })
    const article = afterTicks(['reddit'], state.kind, state.pair)
    expect([article.pair.form.text, article.pair.form.attachments]).toEqual([CAPTION, [VIDEO]])
    const back = afterTicks(['instagram'], article.kind, article.pair)
    expect([back.pair.quick.caption, back.pair.quick.card.headline, back.pair.quick.video]).toEqual([CAPTION, 'Tu carta natal', VIDEO])
  })
})

describe('the writer of a form opened from the Studio starts by itself, once', () => {
  it('only while the form has just arrived, the help is not stopped and the field is empty', () => {
    expect(startsByItself({ auto: true, off: false, empty: true })).toBe(true)
    // Started already (the form turns `auto` off at the start), no engine or a channel that has no caption help, or the owner's own words.
    expect(startsByItself({ auto: false, off: false, empty: true })).toBe(false)
    expect(startsByItself({ auto: true, off: true, empty: true })).toBe(false)
    expect(startsByItself({ auto: true, off: false, empty: false })).toBe(false)
  })

  it('the call asks for the whole post only when the form came from the Studio and nothing is written yet', () => {
    const post = { productId: 'p1', channelId: 'c1', platform: 'instagram', caption: '', angle: '', idea: 'A proposal on a yacht.', sessionId: 's1', headline: '', video: false }
    expect(captionArgs({ ...post, propose: true }, '')).toMatchObject({ propose: true, idea: 'A proposal on a yacht.', sessionId: 's1' })
    expect(captionArgs(post, '')).not.toHaveProperty('propose')
    expect(captionArgs({ ...post, caption: 'Mine.', propose: true }, 'shorter')).not.toHaveProperty('propose')
  })
})

describe('the post form opened from an idea', () => {
  const IDEA = { id: 'i1', productId: 'p1', title: 'A proposal on a yacht', detail: 'Show the route and the sunset.' }
  const studio = { auto: false, onStarted: () => undefined, onDropped: () => undefined, onEnded: () => undefined, onSuggestion: () => undefined }
  const captionAi = (over: Partial<Parameters<typeof QuickCaptionAiComponent>[0]> = {}): string =>
    html(createElement(QuickCaptionAi, { productId: 'p1', channelId: 'c1', platform: 'instagram', caption: '', angle: '', headline: '', video: false, disabled: false, onCaption: () => undefined, studio, ...over } as Parameters<typeof QuickCaptionAiComponent>[0]))
  const drafter = (over: Partial<Parameters<typeof PostDrafterComponent>[0]> = {}): string =>
    html(createElement(PostDrafter, { productId: 'p1', channelId: 'c1', form: emptyForm(true), onChange: () => undefined, studio, ...over } as Parameters<typeof PostDrafterComponent>[0]))

  /** A product with approved statements and an engine that answers: nothing stops the help. */
  beforeEach(() => {
    answers.set('app.settings.get', { engineId: 'claude' })
    answers.set('engines.list', [{ id: 'claude', label: 'Claude', installed: true, ready: true }])
    answers.set('products.list', [{ id: 'p1', name: 'Vivaa', activePassportVersionId: 'v1' }])
  })

  it('says the AI writes the post from the idea, and nothing about saving or sending is promised', () => {
    const markup = html(
      createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform: 'instagram', author: { name: 'Vivaa', target: '@vivaa' }, origin: originOfIdea(IDEA), onCreated: () => undefined, onCancel: () => undefined })
    )
    expect(markup).toContain('A proposal on a yacht')
    expect(markup).toContain('The AI writes the post from it: read it and change it before you save.')
    // No suggestion before the writer answered: the line is the AI's own, never a placeholder.
    expect(markup).not.toContain('data-testid="post-suggestion"')
  })

  it('a picture post: while the AI writes it says so; a failure shows the error with "Try again", which asks again', () => {
    action.busy = true
    let markup = captionAi()
    expect(tagOf(markup, 'quick-caption-ai-writing')).toContain('role="status"')
    expect(markup).toContain(WRITING_FROM_IDEA)
    expect(markup).not.toContain('quick-caption-ai-retry')

    action.busy = false
    action.error = 'The engine stopped answering.'
    markup = captionAi()
    expect(markup).toContain('The engine stopped answering.')
    expect(tagOf(markup, 'quick-caption-ai-retry')).not.toContain('disabled')
    expect(markup).not.toContain('quick-caption-ai-writing')
    presses.get('quick-caption-ai-retry')!()
    expect(invoked.map((sent) => [sent.method, (sent.args as { propose?: boolean }).propose])).toEqual([['quick.caption', true]])

    // Outside the Studio the help is what it was: no line, no "Try again".
    action.busy = true
    expect(captionAi({ studio: null })).not.toContain('quick-caption-ai-writing')
    action.busy = false
    expect(captionAi({ studio: null })).not.toContain('quick-caption-ai-retry')
  })

  it('an article: the same line while the AI writes, and the same "Try again" after a failure', () => {
    action.busy = true
    let markup = drafter()
    expect(tagOf(markup, 'post-drafter-writing')).toContain('role="status"')
    expect(markup).toContain(WRITING_FROM_IDEA)

    action.busy = false
    action.error = 'The AI did not say which picture or video would suit the post.'
    markup = drafter({ sessionId: 's1' })
    expect(markup).toContain('The AI did not say which picture or video would suit the post.')
    presses.get('post-drafter-retry')!()
    expect(invoked.at(-1)).toMatchObject({ method: 'drafts.refine', args: { field: 'post', sessionId: 's1', propose: true } })
    expect(drafter({ studio: null })).not.toContain('post-drafter-retry')
  })
})

describe('the AI’s line about the picture or the video', () => {
  const SUGGESTION: MediaSuggestion = { id: 'g1', kind: 'video', text: 'Короткое видео: яхта выходит из гавани.' }

  it('names its kind, shows the AI’s words as they are, and offers Translate', () => {
    const markup = html(createElement(SuggestionLine, { suggestion: SUGGESTION }))
    expect(tagOf(markup, 'post-suggestion')).toContain('data-kind="video"')
    expect(markup).toContain('Suggested video:')
    expect(markup).toContain('<span data-no-i18n="true">Короткое видео: яхта выходит из гавани.</span>')
    expect(markup).toContain('Translate')
    expect(html(createElement(SuggestionLine, { suggestion: { ...SUGGESTION, kind: 'picture' } }))).toContain('Suggested picture:')
    // The Russian window: the label is the application's, the AI's words stay the AI's.
    const russian = inRussian(markup)
    expect(russian).toContain('Предлагаемое видео:')
    expect(russian).toContain('Короткое видео: яхта выходит из гавани.')
    for (const kind of ['picture', 'video'] as const) expect(translateText(suggestionLabel(kind), 'ru')).not.toBe(suggestionLabel(kind))
    expect(translateText(WRITING_FROM_IDEA, 'ru')).toBe('ИИ пишет пост по вашей идее…')
  })

  it('a saved post shows the line it was made with, and a post made without one shows nothing', () => {
    expect(html(createElement(PostSuggestion, { opportunityId: 'o1' }))).toBe('')
    answers.set('studio.suggestions.ofPost', SUGGESTION)
    expect(html(createElement(PostSuggestion, { opportunityId: 'o1' }))).toContain('Короткое видео: яхта выходит из гавани.')
  })
})

describe('a post of a series that was not made', () => {
  const made = (id: string, over: Partial<SeriesPost> = {}): SeriesPost =>
    ({ id, angleId: 'a1', angleTitle: 'The route', channelId: 'c1', channel: '@vivaa', platform: 'instagram', format: 'picture', plannedAt: '2026-12-05T09:30:00.000Z', state: 'done', error: null, opportunityId: `o-${id}`, standing: { state: 'draft', scheduledAt: '2026-12-05T09:30:00.000Z', sentAt: null }, ...over }) as SeriesPost
  const series = (posts: SeriesPost[]): StudioSeries => ({ id: 'r1', sessionId: 's1', rhythm: 'daily', firstDay: '2026-12-05', createdAt: '2026-12-04T10:00:00.000Z', running: false, posts }) as StudioSeries

  it('says why and offers "Try again" on that post alone; the made ones keep their link', () => {
    const retried: string[] = []
    const failed = made('p2', { state: 'failed', error: 'The card could not be drawn: this window has no canvas.', opportunityId: null, standing: null })
    const markup = html(createElement(SeriesList, { series: [series([made('p1'), failed])], postHrefOf: postHref, onStop: () => undefined, onRetry: (id: string) => retried.push(id) }))
    expect(markup).toContain('The card could not be drawn: this window has no canvas.')
    expect(markup).toContain('data-testid="series-post-retry-p2"')
    expect(markup).not.toContain('series-post-retry-p1')
    presses.get('series-post-retry-p2')!()
    expect(retried).toEqual(['p2'])
    expect(markup).toContain(postHref('o-p1'))
  })
})

describe('the card of a post the core makes', () => {
  it('is drawn by the window and answered with the stored picture; a window that cannot draw answers with why', async () => {
    const card = { style: 'bold', colour: 'indigo', shape: 'square', headline: 'Tu carta natal', headlineEdited: true } as const
    await answerCardRequest({ requestId: 'q1', productId: 'p1', card }, async () => PICTURE)
    expect(invoked).toEqual([{ method: 'studio.cards.drawn', args: { requestId: 'q1', mediaId: 'm1' } }])
    await answerCardRequest({ requestId: 'q2', productId: 'p1', card }, async () => {
      throw new Error('The card could not be drawn: this window has no canvas.')
    })
    expect(invoked.at(-1)).toEqual({ method: 'studio.cards.drawn', args: { requestId: 'q2', error: 'The card could not be drawn: this window has no canvas.' } })
  })
})

describe('a post being written from an idea while the owner changes the channels', () => {
  it('is written again for the fields shown now when its answer has nowhere to go, and never over the owner\'s own typing', () => {
    // Reddit unticked, Facebook and Instagram ticked while the AI wrote: the form armed the start again at that tick, so the answer that comes
    // back to the fields that are gone asks for nothing more.
    expect(writtenAgain({ byItself: true, shown: false, fate: null })).toBe(false)
    // The fields are still shown, but the channel the post was written for changed.
    expect(writtenAgain({ byItself: true, shown: true, fate: 'channel' })).toBe(true)
    expect(writtenAgain({ byItself: true, shown: true, fate: 'draft_changed' })).toBe(true)
    expect(writtenAgain({ byItself: true, shown: true, fate: 'typed' })).toBe(false)
    expect(writtenAgain({ byItself: true, shown: true, fate: 'apply' })).toBe(false)
    // A post the owner asked for by a press is not asked for again by itself.
    expect(writtenAgain({ byItself: false, shown: false, fate: null })).toBe(false)
  })
})

describe('the channel the form\'s AI help is asked about', () => {
  const rows = [
    { channelId: 'fb', platform: 'facebook' },
    { channelId: 'ig', platform: 'instagram' }
  ]
  it('is a ticked channel of the platform the help writes for, not the first one ticked', () => {
    // Facebook was ticked first and the help writes for Instagram (the tightest limit): asked about the Facebook channel, the core refused.
    expect(channelOnPlatform(rows, ['fb', 'ig'], 'instagram')).toBe('ig')
    expect(channelOnPlatform(rows, ['fb', 'ig'], 'facebook')).toBe('fb')
    expect(channelOnPlatform(rows, ['fb'], 'instagram')).toBeNull()
    expect(channelOnPlatform(undefined, ['own'], 'threads', { channelId: 'own', platform: 'threads' })).toBe('own')
    expect(channelOnPlatform(rows, ['fb'], null)).toBeNull()
  })
})
