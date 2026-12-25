// The rules of the Studio's Ideas board without components (the renderer has no test runner of its own): what the controls ask the core for, the
// chips, the score meters and their tones, the sentences of a card, the mix, the pages of the list, the links between the Studio and Posts, and
// the Russian of every sentence the board can show.

import { describe, expect, it } from 'vitest'
import {
  IDEAS_COUNT_DEFAULT,
  IDEA_FILTERS,
  ideaAbout,
  originIds,
  type IdeaCounts,
  type IdeaSourceItem,
  type IdeasPage,
  type StudioIdea
} from '../shared/studio'
import {
  COUNT_CHOICES,
  EMPTY_LIST,
  IDEAS_STEP,
  SORTS,
  START_FILTERS,
  canSelect,
  chipModel,
  emptyListLine,
  mergePage,
  metersOf,
  mixBar,
  moreIdeasLabel,
  nothingKept,
  originOf,
  pageQuery,
  platformName,
  postsMadeLine,
  repeatedNote,
  scoreTone,
  sourceGroups,
  sourceParts,
  toggleSelected
} from '../renderer/src/pages/studio/studio-view'
import { savePlan } from '../renderer/src/pages/review/quick/save-plan'
import { PAGE_IDS, postFromIdeaHref, postHref, postsIdeaOf, postsPostOf, resolveRoute } from '../renderer/src/route'
import { ru, SCORES } from './studio-view-fixture'

const COUNTS: IdeaCounts = { new: 3, starred: 1, used: 0, rejected: 2, all: 4 }
const idea = (id: string, over: Partial<StudioIdea> = {}): StudioIdea => ({
  id,
  productId: 'p1',
  title: `Idea ${id}`,
  detail: '',
  source: 'ai',
  sourceNote: '',
  parents: [],
  scores: null,
  platforms: [],
  status: 'new',
  posts: [],
  results: null,
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  ...over
})
const page = (ids: string[], total: number): IdeasPage => ({ total, ideas: ids.map((id) => idea(id)), counts: COUNTS })

describe('what the board asks the core for', () => {
  it('starts with every idea that is not rejected, the newest first', () => {
    expect(pageQuery('p1', START_FILTERS)).toEqual({ productId: 'p1', status: 'all', sort: 'newest', offset: 0, limit: IDEAS_STEP })
  })

  it('names the search only when something is typed, trimmed', () => {
    expect(pageQuery('p1', { status: 'starred', search: '  yacht ', sort: 'appeal' }, 30)).toEqual({ productId: 'p1', status: 'starred', sort: 'appeal', offset: 30, limit: IDEAS_STEP, query: 'yacht' })
    expect(pageQuery('p1', { ...START_FILTERS, search: '   ' })).not.toHaveProperty('query')
  })

  it('offers even counts from 4 to 12, the default among them', () => {
    expect(COUNT_CHOICES).toEqual([4, 6, 8, 10, 12])
    expect(COUNT_CHOICES).toContain(IDEAS_COUNT_DEFAULT)
  })
})

describe('the chips', () => {
  it('are New, Starred, Used, Rejected, All with their counts; the chosen one is on; an empty one is quiet', () => {
    const chips = chipModel(COUNTS, 'starred')
    expect(chips.map((chip) => chip.id)).toEqual([...IDEA_FILTERS])
    expect(chips.map((chip) => `${chip.label} ${chip.count}`)).toEqual(['New 3', 'Starred 1', 'Used 0', 'Rejected 2', 'All 4'])
    expect(chips.filter((chip) => chip.on).map((chip) => chip.id)).toEqual(['starred'])
    expect(chips.filter((chip) => chip.quiet).map((chip) => chip.id)).toEqual(['used'])
  })

  it('show no number before the first answer, and the chosen empty chip is not quiet', () => {
    expect(chipModel(null, 'all').every((chip) => chip.count === null && !chip.quiet)).toBe(true)
    expect(chipModel(COUNTS, 'used').find((chip) => chip.id === 'used')?.quiet).toBe(false)
  })
})

describe('an empty board and an empty list', () => {
  it('explains itself only when nothing at all is kept and nothing is searched', () => {
    const none: IdeaCounts = { new: 0, starred: 0, used: 0, rejected: 0, all: 0 }
    expect(nothingKept(none, START_FILTERS)).toBe(true)
    expect(nothingKept(null, START_FILTERS)).toBe(false)
    expect(nothingKept({ ...none, rejected: 1 }, START_FILTERS)).toBe(false)
    expect(nothingKept(none, { ...START_FILTERS, search: 'x' })).toBe(false)
  })

  it('says why the list is empty, for the search first and then for each chip', () => {
    const lines = [emptyListLine({ ...START_FILTERS, search: 'x', status: 'new' }), ...IDEA_FILTERS.map((status) => emptyListLine({ ...START_FILTERS, status }))]
    expect(lines[0]).toBe('No idea matches the search.')
    expect(new Set(lines).size).toBe(lines.length)
    for (const line of lines) expect(ru(line), line).not.toBe(line)
  })
})

describe('the pages of the list', () => {
  it('a first page replaces the list, a further page adds each idea once', () => {
    const first = mergePage(EMPTY_LIST, { ticket: 1, offset: 0, page: page(['a', 'b'], 4) }, 1)
    expect(first.ideas.map((i) => i.id)).toEqual(['a', 'b'])
    const second = mergePage(first, { ticket: 1, offset: 2, page: page(['b', 'c'], 4) }, 1)
    expect(second.ideas.map((i) => i.id)).toEqual(['a', 'b', 'c'])
    expect(second.total).toBe(4)
    expect(second.counts).toEqual(COUNTS)
  })

  it('drops an answer to an older question, and a further page whose first page is not here', () => {
    const first = mergePage(EMPTY_LIST, { ticket: 1, offset: 0, page: page(['a'], 1) }, 1)
    expect(mergePage(first, { ticket: 1, offset: 0, page: page(['z'], 1) }, 2)).toBe(first)
    expect(mergePage(first, { ticket: 2, offset: 30, page: page(['z'], 40) }, 2)).toBe(first)
  })

  it('offers more in the words of every long list, and nothing when all is shown', () => {
    expect(moreIdeasLabel(30, 75)).toBe('Show 30 more (45 left)')
    expect(moreIdeasLabel(60, 75)).toBe('Show 15 more (15 left)')
    expect(moreIdeasLabel(75, 75)).toBeNull()
    expect(ru('Show 15 more (15 left)')).toBe('Показать ещё 15 (осталось 15)')
  })
})

describe('the score meters', () => {
  it('are four, in order, each with its number, its share of the bar and its reason', () => {
    const meters = metersOf(SCORES)
    expect(meters.map((m) => `${m.label} ${m.value} ${m.percent}`)).toEqual(['Appeal 8 80', 'Clickbait 2 20', 'Honesty 9 90', 'Effort 6 60'])
    expect(meters[3].reason).toBe('Needs one evening of filming.')
    expect(metersOf(null)).toEqual([])
  })

  it('clickbait is never good: plain when low, a warning from 4, bad and said in words from 7', () => {
    for (let value = 1; value <= 10; value++) expect(scoreTone('clickbait', value)).not.toBe('good')
    expect([1, 3, 4, 6, 7, 10].map((value) => scoreTone('clickbait', value))).toEqual(['neutral', 'neutral', 'warn', 'warn', 'bad', 'bad'])
    const high = metersOf({ ...SCORES, clickbait: { value: 8, reason: 'The hook is bigger than the story.' } })[1]
    expect(high.warning).toBe('Promises more than the post gives')
    expect(metersOf(SCORES)[1].warning).toBeNull()
  })

  it('appeal and honesty are good when high; effort is never judged', () => {
    expect([2, 5, 8].map((value) => scoreTone('appeal', value))).toEqual(['warn', 'neutral', 'good'])
    expect([2, 5, 8].map((value) => scoreTone('honesty', value))).toEqual(['bad', 'warn', 'good'])
    for (let value = 1; value <= 10; value++) expect(scoreTone('effort', value)).toBe('neutral')
  })

  it('keeps a number that is out of range inside the bar', () => {
    const odd = metersOf({ ...SCORES, appeal: { value: 14, reason: '' }, effort: { value: 0, reason: '' } })
    expect([odd[0].value, odd[0].percent, odd[3].value, odd[3].percent]).toEqual([10, 100, 1, 10])
  })
})

describe('the sentences of a card', () => {
  it('says where the idea came from; a mix names the ideas it was made of', () => {
    expect(originOf(idea('a', { source: 'feed', sourceNote: 'Sunset trips' }))).toEqual({ label: 'From the Feed', note: 'Sunset trips', parents: null })
    expect(originOf(idea('m', { source: 'mix', parents: [{ id: 'a', title: 'Sunset' }, { id: 'b', title: 'Proposal' }] })).parents).toBe('Sunset + Proposal')
    expect(originOf(idea('m', { source: 'mix' })).parents).toBeNull()
    for (const source of ['ai', 'owner', 'mix', 'feed', 'words', 'dates'] as const) {
      const { label } = originOf(idea('x', { source }))
      expect(ru(label), label).not.toBe(label)
    }
  })

  it('counts the posts made, and names a platform as the owner knows it', () => {
    expect(postsMadeLine(1)).toBe('1 post made')
    expect(postsMadeLine(3)).toBe('3 posts made')
    expect(ru('1 post made')).toBe('Сделан 1 пост')
    expect(ru('3 posts made')).toBe('Сделано 3 поста')
    expect(ru('5 posts made')).toBe('Сделано 5 постов')
    expect(platformName('instagram', [{ platform: 'instagram', label: 'Instagram' }])).toBe('Instagram')
    expect(platformName('mastodon', [])).toBe('mastodon')
  })
})

describe('mixing', () => {
  it('ticks and unticks; a sixth idea is not taken', () => {
    expect(toggleSelected(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleSelected(['a', 'b'], 'a')).toEqual(['b'])
    const five = ['a', 'b', 'c', 'd', 'e']
    expect(toggleSelected(five, 'f')).toEqual(five)
    expect(canSelect(five, 'f')).toBe(false)
    expect(canSelect(five, 'a')).toBe(true)
    expect(canSelect(['a'], 'b')).toBe(true)
  })

  it('the bar appears with the first tick and mixes from two to five', () => {
    expect(mixBar(0)).toBeNull()
    expect(mixBar(1)).toEqual({ label: 'Mix selected (1)', canMix: false, hint: 'Select one more idea to mix.' })
    expect(mixBar(2)).toEqual({ label: 'Mix selected (2)', canMix: true, hint: null })
    expect(mixBar(5)).toEqual({ label: 'Mix selected (5)', canMix: true, hint: 'Five ideas at most go into one mix.' })
    expect(ru('Mix selected (3)')).toBe('Смешать выбранные (3)')
  })
})

describe('what the AI gave and what the application already knows', () => {
  it('says how many proposed ideas were left out, or nothing', () => {
    expect(repeatedNote({ repeated: 0 })).toBeNull()
    expect(repeatedNote({ repeated: 1 })).toBe('1 idea the AI proposed was left out: you already keep it.')
    expect(repeatedNote({ repeated: 3 })).toBe('3 ideas the AI proposed were left out: you already keep them.')
    expect(ru(repeatedNote({ repeated: 3 }) ?? '')).toBe('3 идеи, предложенных ИИ, не добавлено: они у вас уже есть.')
  })

  it('names in the quiet line only the kinds that have something', () => {
    expect(sourceParts({ feed: 3, words: 12, dates: 2, notes: 1 }).map((part) => part.text)).toEqual(['3 Feed themes', '12 audience questions', '2 dates ahead', '1 note'])
    expect(sourceParts({ feed: 1, words: 0, dates: 1, notes: 0 }).map((part) => part.text)).toEqual(['1 Feed theme', '1 date ahead'])
    expect(sourceParts({ feed: 0, words: 0, dates: 0, notes: 0 })).toEqual([])
    expect(sourceParts(undefined)).toEqual([])
    expect(['3 Feed themes', '12 audience questions', '2 dates ahead', '1 note', '1 Feed theme', '21 audience questions'].map(ru)).toEqual(['3 темы ленты', '12 вопросов аудитории', '2 ближайшие даты', '1 заметка', '1 тема ленты', '21 вопрос аудитории'])
  })

  it('puts the offered items under their headings, in the order of the line', () => {
    const item = (kind: IdeaSourceItem['kind'], key: string): IdeaSourceItem => ({ kind, key, title: key, detail: '', sourceNote: '' })
    const groups = sourceGroups([item('notes', 'n1'), item('feed', 'f1'), item('feed', 'f2')])
    expect(groups.map((group) => `${group.heading}: ${group.items.map((i) => i.key).join(',')}`)).toEqual(['Feed themes: f1,f2', 'Your notes: n1'])
  })
})

describe('the way from an idea to a post and back', () => {
  it('the Studio stands before Posts in the sidebar', () => {
    expect(PAGE_IDS.indexOf('studio')).toBe(PAGE_IDS.indexOf('posts') - 1)
    expect(resolveRoute('#/studio')).toMatchObject({ page: 'studio', productId: null })
  })

  it('"Make a post" names the idea and its product; Posts reads the idea after the product was taken from the address', () => {
    const href = postFromIdeaHref('i 1', 'p1')
    const route = resolveRoute(href)
    expect(route).toMatchObject({ page: 'posts', productId: 'p1' })
    expect(postsIdeaOf(href)).toBe('i 1')
    expect(postsIdeaOf(route.hash)).toBe('i 1')
    expect(postsIdeaOf('#/posts')).toBeNull()
    expect(postsIdeaOf('#/feed?idea=i1')).toBeNull()
  })

  it('a made post is linked by one of its versions', () => {
    expect(postsPostOf(postHref('o1'))).toBe('o1')
    expect(postsPostOf('#/posts?view=calendar')).toBeNull()
  })

  it('the form is told the title and the detail, and the save carries the idea for one channel and for several', () => {
    expect(ideaAbout({ title: 'A proposal on a yacht', detail: 'Show the route and the sunset.' })).toBe('A proposal on a yacht. Show the route and the sunset.')
    expect(ideaAbout({ title: 'Why sail at dusk?', detail: 'Three reasons.' })).toBe('Why sail at dusk? Three reasons.')
    expect(ideaAbout({ title: ' Only a title ', detail: ' ' })).toBe('Only a title')
    const draft = { title: '', text: 'Hello', url: '' } as Parameters<typeof savePlan>[2]
    expect(savePlan({ kind: 'single', channelId: 'c1' }, 'p1', draft, { ideaId: 'i1' })).toEqual({ method: 'publications.create', args: { channelId: 'c1', draft, ideaId: 'i1' } })
    expect(savePlan({ kind: 'group', channelIds: ['c1', 'c2'] }, 'p1', draft, { ideaId: 'i1' })).toEqual({ method: 'postGroups.create', args: { productId: 'p1', channelIds: ['c1', 'c2'], draft, ideaId: 'i1' } })
    expect(savePlan({ kind: 'single', channelId: 'c1' }, 'p1', draft, originIds(null))?.args).not.toHaveProperty('ideaId')
  })
})

describe('Russian for every sentence of the Studio', () => {
  it('translates the fixed words of the screen, of the post form and of the AI activity', () => {
    const words = [
      'Studio',
      'Ideas for posts: ask, keep, mix, make a post',
      'Loading the ideas',
      'What should the ideas be about?',
      'Leave empty and the AI looks at what it knows.',
      'How many',
      'Ask the AI for ideas',
      'Thinking…',
      'Add my own idea',
      'Your idea',
      'A short name: for example, a proposal on a yacht',
      'What the post would say (optional)',
      'What the post would say',
      'Keep the idea',
      'Cancel',
      'Save',
      'Edit',
      'Delete',
      'Title',
      'Can also come from:',
      'Add as an idea',
      'Feed themes',
      'Audience questions',
      'Dates ahead',
      'Your notes',
      'Show',
      'New',
      'Starred',
      'Used',
      'Rejected',
      'All',
      'Search ideas',
      'Sort',
      ...SORTS.map((sort) => sort.label),
      'No ideas yet',
      'Ideas for posts are kept here: ask the AI, add your own, or take one from what the app already knows. Star the good ones, mix them, and make a post from any of them; nothing is posted from here.',
      'Select for mixing',
      'Star',
      'Remove the star',
      'Not for me',
      'Bring back',
      'Make a post',
      'Delete this idea for good?',
      'from:',
      'your wish',
      'Scores',
      'Suits',
      ...metersOf(SCORES).map((meter) => meter.label),
      'Promises more than the post gives',
      'Untitled post',
      'Mix ideas',
      'Optional: what the mix should be like',
      'What the mix should be like',
      'Mixing…',
      'Clear selection',
      'Select one more idea to mix.',
      'Five ideas at most go into one mix.',
      'Showing 30 of 75',
      'From your idea',
      'Proposing post ideas',
      'Mixing ideas'
    ]
    for (const text of words) expect(ru(text), text).not.toBe(text)
  })

  it('translates what the core refuses and what it writes to the log', () => {
    const lines = [
      'That idea is not kept any more.',
      'Give the idea a title.',
      'The title of an idea is at most 120 characters. Put the rest into what the post would say.',
      'What the post would say must be text.',
      'What the post would say is at most 800 characters. Shorten it.',
      "An idea you add is your own, or comes from the Feed, the audience's words or a date ahead.",
      'You already keep an idea with this title.',
      'An idea is new, starred or rejected.',
      'The idea of a post is named by its id.',
      'This idea belongs to another product.',
      'Choose 2 to 5 ideas to mix.',
      'The ideas to mix must belong to this product.',
      '8 idea(s) for posts were proposed',
      '3 idea(s) for posts were proposed from a mix'
    ]
    for (const text of lines) expect(ru(text), text).not.toBe(text)
    expect(ru('3 idea(s) for posts were proposed from a mix')).toBe('Предложено идей для постов: 3 (из смеси)')
  })

  it('leaves the words of an idea alone: they are the owner\'s data', () => {
    expect(ru('A proposal on a yacht at sunset')).toBe('A proposal on a yacht at sunset')
  })
})
