// The Studio's Ideas board rendered to markup (the renderer has no test runner of its own; this file is compiled with the renderer): an idea card
// in each of its states, the chips, the ask row, the line of what the application already knows, the bar of a mix, and the note of the post form.
// The components import the application's transport, which wants a window with the bridge of the preload script: it is stubbed before they load.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { inRussian } from '../shared/i18n/markup-fixture'
import { originOfIdea, type IdeaPost, type IdeaSourcesView, type StudioIdea } from '../shared/studio'
import type { IdeaPostVersion } from '../shared/studio-series'
import type { Product } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { PublicationForm as PublicationFormComponent } from '../renderer/src/pages/review/PublicationForm'
import type { IdeaAsk as IdeaAskComponent, OwnIdeaForm as OwnIdeaFormComponent } from '../renderer/src/pages/studio/IdeaAsk'
import type { IdeaCard as IdeaCardComponent } from '../renderer/src/pages/studio/IdeaCard'
import type { IdeaControls as IdeaControlsComponent } from '../renderer/src/pages/studio/IdeaControls'
import type { IdeaSources as IdeaSourcesComponent } from '../renderer/src/pages/studio/IdeaSources'
import type { MixBar as MixBarComponent } from '../renderer/src/pages/studio/MixBar'
import { START_FILTERS } from '../renderer/src/pages/studio/studio-view'
import { postFromIdeaHref, postHref } from '../renderer/src/route'

/** The post form asks the core about the product and the channels; here it gets the product and no channels. */
const PRODUCT = { id: 'p1', name: 'Vivaa' } as Product
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  const answer = (method: string): unknown => (method === 'products.list' ? [PRODUCT] : method === 'products.get' ? PRODUCT : undefined)
  return { ...real, useQuery: (method: string) => ({ data: answer(method), error: null, loading: false, reload: () => undefined }) }
})

const html = (element: ReactElement): string => renderToStaticMarkup(element)
/** The markup of the one element with this test id (its opening tag), to read its attributes. */
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''

const KNOWN = [{ platform: 'instagram', label: 'Instagram' }]
/** A post made from an idea, on one channel: a draft unless said otherwise. */
const madePost = (opportunityId: string, title: string, over: Partial<IdeaPostVersion> = {}): IdeaPost => ({
  opportunityId,
  title,
  versions: [{ opportunityId, channel: 'r/sailing', angle: null, state: 'draft', scheduledAt: null, sentAt: null, numbers: null, ...over }]
})
const idea = (over: Partial<StudioIdea> = {}): StudioIdea => ({
  id: 'i1',
  productId: 'p1',
  title: 'A proposal on a yacht',
  detail: 'Show the route, the sunset and the moment.',
  source: 'ai',
  sourceNote: 'romantic trips',
  parents: [],
  scores: {
    appeal: { value: 8, reason: 'People stop for a sunset.' },
    clickbait: { value: 2, reason: 'The title says what the post shows.' },
    honesty: { value: 9, reason: 'Every fact is approved.' },
    effort: { value: 6, reason: 'Needs one evening of filming.' }
  },
  platforms: ['instagram', 'mastodon'],
  status: 'new',
  posts: [],
  results: null,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  ...over
})

let IdeaCard: typeof IdeaCardComponent
let IdeaControls: typeof IdeaControlsComponent
let IdeaSources: typeof IdeaSourcesComponent
let MixBar: typeof MixBarComponent
let IdeaAsk: typeof IdeaAskComponent
let OwnIdeaForm: typeof OwnIdeaFormComponent
let PublicationForm: typeof PublicationFormComponent

beforeAll(async () => {
  vi.stubGlobal('window', {
    ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} },
    location: { search: '', hash: '' }
  })
  ;({ IdeaCard } = await import('../renderer/src/pages/studio/IdeaCard'))
  ;({ IdeaControls } = await import('../renderer/src/pages/studio/IdeaControls'))
  ;({ IdeaSources } = await import('../renderer/src/pages/studio/IdeaSources'))
  ;({ MixBar } = await import('../renderer/src/pages/studio/MixBar'))
  ;({ IdeaAsk, OwnIdeaForm } = await import('../renderer/src/pages/studio/IdeaAsk'))
  ;({ PublicationForm } = await import('../renderer/src/pages/review/PublicationForm'))
})

const card = (it: StudioIdea, over: Partial<Parameters<typeof IdeaCardComponent>[0]> = {}): string =>
  html(
    createElement(IdeaCard, {
      idea: it,
      selected: false,
      selectable: true,
      knownPlatforms: KNOWN,
      makeHref: postFromIdeaHref(it.id, it.productId),
      postHrefOf: postHref,
      onSelect: () => {},
      onStar: () => {},
      onReject: () => {},
      onRestore: () => {},
      onRemove: () => {},
      onSave: async () => true,
      ...over
    })
  )

describe('an idea card', () => {
  it('shows the title, the detail, where it came from, the platforms and its actions', () => {
    const markup = card(idea())
    expect(markup).toContain('A proposal on a yacht')
    expect(markup).toContain('Show the route, the sunset and the moment.')
    expect(markup).toContain('From the AI')
    expect(markup).toContain('romantic trips')
    expect(markup).toContain('>Instagram<')
    expect(markup).toContain('>mastodon<')
    expect(tagOf(markup, 'idea-make-i1')).toContain('href="#/posts?idea=i1&amp;product=p1"')
    for (const words of ['Make a post', 'Edit', 'Not for me']) expect(markup).toContain(words)
    expect(markup).not.toContain('Bring back')
    expect(markup).not.toContain('idea-posts-i1')
    expect(markup).not.toContain('>New<')
  })

  it('draws four labelled meters, each focusable with its reason tied to it', () => {
    const markup = card(idea())
    for (const key of ['appeal', 'clickbait', 'honesty', 'effort']) {
      const tag = tagOf(markup, `idea-score-${key}-i1`)
      expect(tag).toContain('tabindex="0"')
      expect(tag).toMatch(/aria-describedby="[^"]+"/)
    }
    expect(markup).toContain('role="tooltip"')
    expect(markup).toContain('Needs one evening of filming.')
    expect(markup).toContain('width:80%')
    expect(tagOf(markup, 'idea-score-appeal-i1')).toContain('tone-good')
    expect(tagOf(markup, 'idea-score-effort-i1')).toContain('tone-neutral')
  })

  it('a low clickbait is plain, never green; a high one is bad and says so in words', () => {
    expect(tagOf(card(idea()), 'idea-score-clickbait-i1')).toContain('tone-neutral')
    const high = card(idea({ scores: { ...idea().scores!, clickbait: { value: 9, reason: 'The hook is bigger than the story.' } } }))
    expect(tagOf(high, 'idea-score-clickbait-i1')).toContain('tone-bad')
    expect(high).toContain('Promises more than the post gives')
    expect(card(idea())).not.toContain('Promises more than the post gives')
  })

  it('has no meters for an idea nothing judged, and no detail line for a title only', () => {
    const markup = card(idea({ source: 'owner', sourceNote: '', scores: null, detail: '', platforms: [] }))
    expect(markup).toContain('Your own')
    expect(markup).not.toContain('idea-scores-i1')
    expect(markup).not.toContain('studio-idea-detail')
    expect(markup).not.toContain('aria-label="Suits"')
  })

  it('marks a new one, a starred one and a ticked one', () => {
    expect(card(idea(), { fresh: true })).toContain('>New<')
    const starred = card(idea({ status: 'starred' }))
    expect(tagOf(starred, 'idea-star-i1')).toContain('aria-pressed="true"')
    expect(starred).toContain('Remove the star')
    expect(tagOf(card(idea()), 'idea-star-i1')).toContain('aria-pressed="false"')
    const ticked = card(idea(), { selected: true })
    expect(tagOf(ticked, 'idea-select-i1')).toContain('checked=""')
    expect(tagOf(ticked, 'idea-select-i1')).toContain('aria-label="Select for mixing"')
    expect(tagOf(card(idea(), { selectable: false }), 'idea-select-i1')).toContain('disabled=""')
  })

  it('a mix names the ideas it was made of', () => {
    const markup = card(idea({ source: 'mix', sourceNote: '', parents: [{ id: 'a', title: 'Sunset' }, { id: 'b', title: 'Proposal' }] }))
    expect(markup).toContain('A mix')
    expect(markup).toContain('from:')
    expect(markup).toContain('Sunset + Proposal')
  })

  it('says how many posts were made and links each to Posts', () => {
    const markup = card(idea({ posts: [madePost('o1', 'Sunset on board'), madePost('o2', '')] }))
    expect(markup).toContain('2 posts made')
    expect(tagOf(markup, 'idea-post-o1')).toContain('href="#/posts?post=o1"')
    expect(markup).toContain('Sunset on board')
    expect(markup).toContain('Untitled post')
    expect(card(idea({ posts: [madePost('o1', 'One')] }))).toContain('1 post made')
  })

  it('a rejected one can only be brought back or deleted: no tick, no star, no post', () => {
    const markup = card(idea({ status: 'rejected' }))
    expect(markup).toContain('Bring back')
    expect(markup).toContain('Delete')
    for (const gone of ['idea-select-i1', 'idea-star-i1', 'idea-make-i1', 'idea-reject-i1', 'idea-edit-i1']) expect(markup).not.toContain(gone)
  })

  it('edits in place: the title and the detail in fields, the resting actions gone', () => {
    const markup = card(idea(), { startEditing: true })
    expect(tagOf(markup, 'idea-edit-title-i1')).toContain('value="A proposal on a yacht"')
    expect(markup).toContain('idea-edit-detail-i1')
    expect(markup).toContain('Save')
    expect(markup).not.toContain('idea-make-i1')
    expect(markup).not.toContain('studio-idea-detail')
  })

  it('nests no control inside another', () => {
    const markup = card(idea({ posts: [madePost('o1', 'One')] }), { fresh: true, selected: true })
    expect(markup).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<(?:button|a|input)\b/s)
    expect(markup).not.toMatch(/<a\b[^>]*>(?:(?!<\/a>).)*<(?:button|a|input)\b/s)
  })
})

describe('the chips, the search and the order', () => {
  const controls = (over: Partial<Parameters<typeof IdeaControlsComponent>[0]> = {}): string =>
    html(createElement(IdeaControls, { filters: START_FILTERS, search: '', counts: { new: 3, starred: 1, used: 0, rejected: 2, all: 4 }, onSearch: () => {}, onChange: () => {}, ...over }))

  it('shows five chips with counts as pressed buttons of one group', () => {
    const markup = controls()
    expect(tagOf(markup, 'studio-chips')).toContain('role="group"')
    expect(tagOf(markup, 'studio-chip-all')).toContain('aria-pressed="true"')
    expect(tagOf(markup, 'studio-chip-new')).toContain('aria-pressed="false"')
    expect(tagOf(markup, 'studio-chip-used')).toContain('quiet')
    for (const label of ['New', 'Starred', 'Used', 'Rejected', 'All']) expect(markup).toContain(`<span>${label}</span>`)
    expect(markup).toContain('<span class="studio-chip-count">3</span>')
  })

  it('names the search and offers the order as a choice among known values', () => {
    const markup = controls({ filters: { ...START_FILTERS, sort: 'honesty' }, search: 'yacht' })
    expect(tagOf(markup, 'studio-search')).toContain('aria-label="Search ideas"')
    expect(tagOf(markup, 'studio-search')).toContain('value="yacht"')
    expect(tagOf(markup, 'studio-sort')).toMatch(/^<select/)
    expect(markup).toContain('<option value="honesty" selected="">Most honest first</option>')
    expect(markup).toContain('Newest first')
    expect(markup).toContain('Most appealing first')
  })
})

describe('the ask row', () => {
  const ask = (over: Partial<Parameters<typeof IdeaAskComponent>[0]> = {}): string =>
    html(createElement(IdeaAsk, { wish: '', count: 8, busy: false, blocked: null, error: null, note: null, adding: false, onWish: () => {}, onCount: () => {}, onAsk: () => {}, onAddOwn: () => {}, ...over }))

  it('has the wish, the count as a choice, and the two ways to get an idea; the AI button is not the filled one', () => {
    const markup = ask()
    expect(markup).toContain('What should the ideas be about?')
    expect(tagOf(markup, 'studio-wish')).toContain('placeholder="Leave empty and the AI looks at what it knows."')
    expect(tagOf(markup, 'studio-count')).toMatch(/^<select/)
    expect(markup).toContain('<option value="8" selected="">8</option>')
    expect(markup).toContain('Ask the AI for ideas')
    expect(tagOf(markup, 'studio-ask-ai')).toContain('btn-secondary')
    expect(markup).toContain('Add my own idea')
  })

  it('waits while the AI works, and shows what it does', () => {
    const markup = ask({ busy: true, progress: createElement('p', null, 'Reading the product') })
    expect(tagOf(markup, 'studio-ask-ai')).toContain('disabled=""')
    expect(markup).toContain('Thinking…')
    expect(tagOf(markup, 'studio-wish')).toContain('disabled=""')
    expect(markup).toContain('Reading the product')
  })

  it('says why the AI cannot help, with the link that fixes it, and what was left out', () => {
    const markup = ask({ blocked: { text: 'Approve the product passport first so the suggestions fit it.', fix: { label: 'Open the Passport tab', href: '#/setup/passport?product=p1' } }, note: '2 ideas the AI proposed were left out: you already keep them.', error: 'The engine did not answer.' })
    expect(tagOf(markup, 'studio-ask-ai')).toContain('disabled=""')
    expect(markup).toContain('Approve the product passport first')
    expect(markup).toContain('Open the Passport tab')
    expect(markup).toContain('2 ideas the AI proposed were left out')
    expect(markup).toContain('role="alert"')
  })

  it('the form of an own idea keeps nothing without a title', () => {
    const form = (title: string): string => html(createElement(OwnIdeaForm, { title, detail: '', busy: false, error: null, saveVariant: 'primary', onTitle: () => {}, onDetail: () => {}, onSave: () => {}, onCancel: () => {} }))
    expect(tagOf(form(''), 'studio-own-save')).toContain('disabled=""')
    expect(tagOf(form('A night sail'), 'studio-own-save')).not.toContain('disabled')
    expect(form('')).toContain('Your idea')
    expect(form('')).toContain('What the post would say (optional)')
  })
})

describe('what the application already knows', () => {
  const VIEW: IdeaSourcesView = {
    counts: { feed: 3, words: 12, dates: 2, notes: 1 },
    items: [
      { kind: 'feed', key: 'feed:sunset', title: 'Sunset trips', detail: 'People ask where the light is best.', sourceNote: 'Sunset trips' },
      { kind: 'dates', key: 'dates:d1', title: 'Shop birthday, 2026-12-10', detail: '', sourceNote: 'Shop birthday, 2026-12-10' }
    ]
  }
  const sources = (over: Partial<Parameters<typeof IdeaSourcesComponent>[0]> = {}): string => html(createElement(IdeaSources, { view: VIEW, open: false, busy: false, error: null, onToggle: () => {}, onAdd: () => {}, ...over }))

  it('is one quiet line that says how much there is, closed at first', () => {
    const markup = sources()
    expect(markup).toContain('Can also come from:')
    for (const part of ['3 Feed themes', '12 audience questions', '2 dates ahead', '1 note']) expect(markup).toContain(`>${part}<`)
    expect(tagOf(markup, 'studio-sources-toggle')).toContain('aria-expanded="false"')
    expect(markup).not.toContain('Add as an idea')
  })

  it('opens into the items under their headings, each with "Add as an idea"', () => {
    const markup = sources({ open: true })
    expect(tagOf(markup, 'studio-sources-toggle')).toContain('aria-expanded="true"')
    expect(markup).toContain('Feed themes')
    expect(markup).toContain('Dates ahead')
    expect(markup).toContain('People ask where the light is best.')
    expect(markup.match(/Add as an idea/g)).toHaveLength(2)
    expect(markup).toContain('studio-source-add-feed:sunset')
  })

  it('is not there when there is nothing to offer', () => {
    expect(sources({ view: { counts: { feed: 0, words: 0, dates: 0, notes: 0 }, items: [] } })).toBe('')
    expect(sources({ view: undefined })).toBe('')
  })
})

describe('the bar of a mix', () => {
  const bar = (selected: number, over: Partial<Parameters<typeof MixBarComponent>[0]> = {}): string => html(createElement(MixBar, { selected, wish: '', busy: false, blocked: false, onWish: () => {}, onMix: () => {}, onClear: () => {}, ...over }))

  it('is not there until an idea is ticked', () => {
    expect(bar(0)).toBe('')
  })

  it('asks for one more idea with one ticked, and mixes from two', () => {
    const one = bar(1)
    expect(one).toContain('Mix selected (1)')
    expect(tagOf(one, 'studio-mix-run')).toContain('disabled=""')
    expect(one).toContain('Select one more idea to mix.')
    const three = bar(3)
    expect(three).toContain('Mix selected (3)')
    expect(tagOf(three, 'studio-mix-run')).not.toContain('disabled')
    expect(tagOf(three, 'studio-mix-wish')).toContain('aria-label="What the mix should be like"')
    expect(three).toContain('Clear selection')
    expect(bar(5)).toContain('Five ideas at most go into one mix.')
  })

  it('waits while the AI mixes or cannot help', () => {
    expect(bar(3, { busy: true })).toContain('Mixing…')
    expect(tagOf(bar(3, { busy: true }), 'studio-mix-run')).toContain('disabled=""')
    expect(tagOf(bar(3, { blocked: true }), 'studio-mix-run')).toContain('disabled=""')
  })
})

describe('the post form opened for an idea', () => {
  const form = (it: StudioIdea | null): string =>
    html(createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform: 'instagram', author: { name: 'Vivaa', target: '@vivaa' }, origin: it ? originOfIdea(it) : null, onCreated: () => undefined, onCancel: () => undefined }))

  it('says which idea the post is made from and that the post will be remembered on it', () => {
    const markup = form(idea())
    expect(markup).toContain('data-testid="post-from-idea"')
    expect(markup).toContain('From your idea')
    expect(markup).toContain('A proposal on a yacht')
    expect(markup).toContain('Show the route, the sunset and the moment.')
    expect(markup).toContain('The AI writes the post from it: read it and change it before you save. The post you save is remembered on the idea in the Studio.')
  })

  it('says nothing about ideas when it was opened without one', () => {
    expect(form(null)).not.toContain('post-from-idea')
  })
})

describe('the Russian window leaves the words of the owner and of the AI as they are', () => {
  // Each of these reads like a sentence of the application, which the Russian window would rewrite ("Facebook takes it as written." is a line of
  // "Where to post"; "Settings" is a screen).
  const LIKE_UI = 'Facebook takes it as written.'

  it('an idea: its title, detail, origin, reasons, a platform with no name and the titles of its posts', () => {
    const markup = card(
      idea({
        title: 'Settings',
        detail: LIKE_UI,
        sourceNote: 'Search',
        scores: { appeal: { value: 8, reason: LIKE_UI }, clickbait: { value: 2, reason: 'Cancel' }, honesty: { value: 9, reason: 'Save' }, effort: { value: 6, reason: 'Delete' } },
        platforms: ['instagram', 'Settings'],
        posts: [madePost('o1', 'All', { channel: 'Settings' }), madePost('o2', '')]
      }),
      { fresh: true }
    )
    const shown = inRussian(markup).split('\n')
    for (const kept of ['Settings', LIKE_UI, 'Search', 'Cancel', 'Save', 'Delete', 'All']) expect(shown, kept).toContain(kept)
    expect(shown.filter((line) => line === LIKE_UI)).toHaveLength(2)
    // The title, the platform with no name, and the channel of a post.
    expect(shown.filter((line) => line === 'Settings')).toHaveLength(3)
    // The application's own words around them are Russian.
    for (const own of ['Сделать пост', 'Не подходит', 'От ИИ', 'Привлекательность', 'Сделано 2 поста', 'Пост без заголовка', 'Выбрать для смешивания']) expect(shown, own).toContain(own)
    expect(shown).not.toContain('Make a post')
  })

  it('a mix: the titles of the ideas it was made of', () => {
    const shown = inRussian(card(idea({ source: 'mix', sourceNote: '', parents: [{ id: 'a', title: 'Settings' }, { id: 'b', title: 'Search' }] }))).split('\n')
    expect(shown).toContain('Settings + Search')
    expect(shown).toContain('из:')
  })

  it('what the application offers as ideas, and the idea in the post form', () => {
    const view: IdeaSourcesView = { counts: { feed: 1, words: 0, dates: 0, notes: 0 }, items: [{ kind: 'feed', key: 'feed:x', title: 'Settings', detail: LIKE_UI, sourceNote: 'Settings' }] }
    const offered = inRussian(html(createElement(IdeaSources, { view, open: true, busy: false, error: null, onToggle: () => {}, onAdd: () => {} }))).split('\n')
    expect(offered).toEqual(expect.arrayContaining(['Settings', LIKE_UI, 'Добавить как идею', '1 тема ленты']))
    const form = inRussian(
      html(createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform: 'instagram', author: { name: 'Vivaa', target: '@vivaa' }, origin: originOfIdea(idea({ title: 'Settings', detail: LIKE_UI })), onCreated: () => undefined, onCancel: () => undefined }))
    ).split('\n')
    expect(form).toEqual(expect.arrayContaining(['Settings', LIKE_UI, 'Из вашей идеи']))
  })

  it('the fixture does rewrite such words where nothing marks them', () => {
    expect(inRussian('<p>Facebook takes it as written.</p><p data-no-i18n="true">Facebook takes it as written.</p>')).toBe('Facebook примет пост как есть.\nFacebook takes it as written.')
  })
})
