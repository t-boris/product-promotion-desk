// The rules of the Studio's Ideas board without components (the renderer has no test runner of its own): what the controls ask the core for, the
// chips, the score meters and their tones, the sentences of a card, the mix, the pages of the list, the links between the Studio and Posts, and
// the Russian of every sentence the board can show.

import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'
import {
  IDEAS_COUNT_DEFAULT,
  IDEA_FILTERS,
  MAX_ANGLE_HOOK,
  MAX_ANGLE_SKETCH,
  MAX_ANGLE_TITLE,
  MAX_IDEA_DETAIL,
  MAX_IDEA_TITLE,
  MAX_POST_ABOUT,
  ideaAbout,
  originIds,
  originOfIdea,
  originOfSession,
  postAbout,
  type IdeaCounts,
  type IdeaScores,
  type IdeaSourceItem,
  type IdeasPage,
  type StudioAngle,
  type StudioIdea,
  type StudioSessionDetail
} from '../shared/studio'
import {
  ANGLE_FORMAT_LABEL,
  EMPTY_THREAD,
  NO_KEPT,
  QUICK_ASKS,
  angleToggles,
  askOffReason,
  canSend,
  canTickCross,
  chosenOf,
  crossBar,
  crossedFrom,
  isSendKey,
  liveSelection,
  sessionLine,
  sessionsLine,
  threadOf,
  toggleCross,
  viewOptions
} from '../renderer/src/pages/studio/workbench-view'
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
import { PAGE_IDS, postFromIdeaHref, postFromSessionHref, postHref, postsIdeaOf, postsPostOf, postsSessionOf, resolveRoute, studioHref, studioPlaceOf } from '../renderer/src/route'

const ru = (text: string): string => translateText(text, 'ru')
const COUNTS: IdeaCounts = { new: 3, starred: 1, used: 0, rejected: 2, all: 4 }
const SCORES: IdeaScores = {
  appeal: { value: 8, reason: 'People stop for a sunset.' },
  clickbait: { value: 2, reason: 'The title says what the post shows.' },
  honesty: { value: 9, reason: 'Every fact is approved.' },
  effort: { value: 6, reason: 'Needs one evening of filming.' }
}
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

describe('the workbench: its address, its rules and what a post takes from it', () => {
  const angle = (id: string, over: Partial<StudioAngle> = {}): StudioAngle => ({
    uses: [],
    id,
    sessionId: 's1',
    turnId: 't2',
    title: `Angle ${id}`,
    hook: 'You said yes at sunset',
    sketch: 'Open on the ring, then the route, then the answer',
    audience: '',
    format: 'video',
    platforms: [],
    scores: SCORES,
    fit: [],
    risks: '',
    needs: '',
    parents: [],
    status: 'new',
    createdAt: '2026-12-01T10:00:00Z',
    ...over
  })
  const session = (over: Partial<StudioSessionDetail> = {}): StudioSessionDetail => ({
    id: 's1',
    productId: 'p1',
    ideaId: 'i1',
    title: 'A proposal on a yacht',
    chosenAngleId: null,
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    idea: { id: 'i1', title: 'A proposal on a yacht', detail: 'Show the route and the sunset.' } as StudioSessionDetail['idea'],
    turns: [],
    angles: [],
    ...over
  })

  it('the address says which workbench is open, so a reload returns there; an idea wins over a session', () => {
    expect(studioHref()).toBe('#/studio')
    expect(studioHref({ ideaId: 'i 1' })).toBe('#/studio?idea=i+1')
    expect(studioHref({ sessionId: 's1' })).toBe('#/studio?session=s1')
    expect(studioPlaceOf(studioHref({ ideaId: 'i 1' }))).toEqual({ ideaId: 'i 1', sessionId: null })
    expect(studioPlaceOf(studioHref({ sessionId: 's1' }))).toEqual({ ideaId: null, sessionId: 's1' })
    expect(studioPlaceOf('#/studio?idea=i1&session=s1')).toEqual({ ideaId: 'i1', sessionId: null })
    expect(studioPlaceOf('#/studio')).toEqual({ ideaId: null, sessionId: null })
    expect(studioPlaceOf('#/posts?idea=i1')).toEqual({ ideaId: null, sessionId: null })
    expect(resolveRoute(studioHref({ ideaId: 'i1' }))).toMatchObject({ page: 'studio' })
  })

  it('"Make the post" names the session and its product, and Posts reads it', () => {
    const href = postFromSessionHref('s 1', 'p1')
    expect(resolveRoute(href)).toMatchObject({ page: 'posts', productId: 'p1' })
    expect(postsSessionOf(href)).toBe('s 1')
    expect(postsSessionOf(resolveRoute(href).hash)).toBe('s 1')
    expect(postsSessionOf('#/posts?idea=i1')).toBeNull()
    expect(postsSessionOf('#/studio?session=s1')).toBeNull()
  })

  it('the post form gets the idea and the chosen angle, both AI helps are told of them, and the save remembers all three', () => {
    const chosen = angle('a1', { title: 'The answer first' })
    const origin = originOfSession(session({ angles: [chosen, angle('a2')], chosenAngleId: 'a1' }))
    expect(origin).toEqual({ ideaId: 'i1', sessionId: 's1', title: 'A proposal on a yacht', detail: 'Show the route and the sunset.', angle: { id: 'a1', title: 'The answer first', hook: 'You said yes at sunset', sketch: 'Open on the ring, then the route, then the answer', format: 'video' } })
    expect(postAbout(origin)).toBe('A proposal on a yacht. Show the route and the sunset. Chosen angle: The answer first. Hook: "You said yes at sunset". How the post goes: Open on the ring, then the route, then the answer. Format: video.')
    expect(originIds(origin)).toEqual({ ideaId: 'i1', sessionId: 's1', angleId: 'a1' })

    const bare = originOfSession(session({ angles: [chosen] }))
    expect(bare.angle).toBeNull()
    expect(postAbout(bare)).toBe('A proposal on a yacht. Show the route and the sunset.')
    expect(originIds(bare)).toEqual({ ideaId: 'i1', sessionId: 's1' })
    // A session on a topic has no idea yet: the save names the session, and the core keeps the topic as an idea.
    const topic = originOfSession(session({ ideaId: null, idea: null, title: 'Why people sail at dusk' }))
    expect(topic).toMatchObject({ ideaId: null, title: 'Why people sail at dusk', detail: '' })
    expect(originIds(topic)).toEqual({ sessionId: 's1' })
    expect(originOfIdea({ id: 'i1', title: 'T', detail: 'D' })).toEqual({ ideaId: 'i1', sessionId: null, title: 'T', detail: 'D', angle: null })
    // The longest idea with the longest angle fits what the AI helps of the form accept.
    const longest = postAbout({ ideaId: 'i', sessionId: 's', title: 'x'.repeat(MAX_IDEA_TITLE), detail: 'y'.repeat(MAX_IDEA_DETAIL), angle: { id: 'a', title: 'z'.repeat(MAX_ANGLE_TITLE), hook: 'h'.repeat(MAX_ANGLE_HOOK), sketch: 's'.repeat(MAX_ANGLE_SKETCH), format: 'question' } })
    expect(longest.length).toBeLessThanOrEqual(MAX_POST_ABOUT)
    const draft = { title: '', text: 'Hello', url: '' } as Parameters<typeof savePlan>[2]
    expect(savePlan({ kind: 'single', channelId: 'c1' }, 'p1', draft, originIds(origin))).toEqual({ method: 'publications.create', args: { channelId: 'c1', draft, ideaId: 'i1', sessionId: 's1', angleId: 'a1' } })
  })

  it('a quick ask is off while it has nothing to work on, and Send needs words', () => {
    const none = session()
    expect(askOffReason('angles', none)).toBeNull()
    expect(askOffReason('another_side', none)).toBeNull()
    expect(askOffReason('sharper', none)).toBe('Ask for angles first: there is nothing to work on yet.')
    expect(askOffReason('safer', session({ angles: [angle('a1', { status: 'dropped' })] }))).not.toBeNull()
    expect(askOffReason('sharper', session({ angles: [angle('a1')] }))).toBeNull()
    expect(askOffReason('compare', session({ angles: [angle('a1', { status: 'kept' }), angle('a2')] }))).toBe('Keep at least two angles to compare them.')
    expect(askOffReason('compare', session({ angles: [angle('a1', { status: 'kept' }), angle('a2', { status: 'kept' })] }))).toBeNull()
    expect(QUICK_ASKS.map((q) => q.label)).toEqual(['Give me angles', 'Sharper', 'Safer', 'Another side', 'Compare the kept'])
    expect(canSend('  ')).toBe(false)
    expect(canSend(' a ')).toBe(true)
    expect(isSendKey({ key: 'Enter', metaKey: true, ctrlKey: false })).toBe(true)
    expect(isSendKey({ key: 'Enter', metaKey: false, ctrlKey: true })).toBe(true)
    expect(isSendKey({ key: 'Enter', metaKey: false, ctrlKey: false })).toBe(false)
  })

  it('Keep and Drop are toggles; two or three angles go into a cross, and a dropped one leaves it', () => {
    expect(angleToggles('new')).toEqual({ keep: { label: 'Keep', pressed: false, next: 'kept' }, drop: { label: 'Drop', pressed: false, next: 'dropped' } })
    expect(angleToggles('kept').keep).toEqual({ label: 'Kept', pressed: true, next: 'new' })
    expect(angleToggles('dropped').drop).toEqual({ label: 'Dropped', pressed: true, next: 'new' })
    expect(crossBar(0)).toBeNull()
    expect(crossBar(1)).toEqual({ label: 'Cross selected (1)', canCross: false, hint: 'Select one more angle to cross.' })
    expect(crossBar(2)).toEqual({ label: 'Cross selected (2)', canCross: true, hint: null })
    expect(crossBar(3)).toMatchObject({ canCross: true, hint: 'Three angles at most go into one cross.' })
    expect(toggleCross(['a', 'b'], 'c')).toEqual(['a', 'b', 'c'])
    expect(toggleCross(['a', 'b', 'c'], 'd')).toEqual(['a', 'b', 'c'])
    expect(toggleCross(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
    expect(canTickCross(['a', 'b', 'c'], 'd')).toBe(false)
    expect(canTickCross(['a', 'b', 'c'], 'a')).toBe(true)
    expect(liveSelection(['a1', 'a2', 'gone'], session({ angles: [angle('a1'), angle('a2', { status: 'dropped' })] }))).toEqual(['a1'])
    expect(crossedFrom(angle('a', { parents: [{ id: 'x', title: 'One' }, { id: 'y', title: 'Two' }] }))).toBe('One + Two')
    expect(crossedFrom(angle('a'))).toBeNull()
  })

  it('the views name how many angles are kept, the thread names what was asked, and a session says how much was said', () => {
    const s = session({ angles: [angle('a1', { status: 'kept' }), angle('a2')], chosenAngleId: 'a1' })
    expect(viewOptions(s)).toEqual([{ value: 'thread', label: 'Conversation' }, { value: 'kept', label: 'Kept angles (1)' }])
    expect(chosenOf(s)?.id).toBe('a1')
    expect(chosenOf(session())).toBeNull()
    const turns = [
      { id: 't1', role: 'owner', text: '', ask: 'angles', angles: [], createdAt: '' },
      { id: 't2', role: 'ai', text: 'Two ways.', ask: 'free', angles: [], createdAt: '' },
      { id: 't3', role: 'owner', text: 'And families?', ask: 'free', angles: [], createdAt: '' }
    ] as StudioSessionDetail['turns']
    expect(threadOf(turns).map((t) => [t.mine, t.askLabel])).toEqual([[true, 'Give me angles'], [false, null], [true, null]])
    expect(sessionLine({ turns: 0, kept: 0 })).toBe('Nothing said yet')
    expect(sessionLine({ turns: 2, kept: 0 })).toBe('1 exchange')
    expect(sessionLine({ turns: 6, kept: 2 })).toBe('3 exchanges · 2 kept')
    expect(sessionsLine(0)).toBe('Develop a topic in the workbench')
    expect(sessionsLine(1)).toBe('Workbench: 1 recent session')
    expect(sessionsLine(4)).toBe('Workbench: 4 recent sessions')
  })

  it('Russian for every sentence of the workbench', () => {
    const words = [
      'Develop', 'Show the whole idea', sessionsLine(0), sessionsLine(1), sessionsLine(5), 'A topic to develop with the AI, without an idea', 'A topic to develop', 'Develop the topic', 'Recent sessions',
      sessionLine({ turns: 0, kept: 0 }), sessionLine({ turns: 2, kept: 0 }), sessionLine({ turns: 8, kept: 3 }), 'Chosen:', 'Opening the workbench', 'Back to ideas', 'Developing the idea', 'Developing the topic', 'Make the post',
      'No angle is chosen: “Make the post” takes the idea alone. Press “Use this angle” on a card to give the post form the angle too.', 'Clear', 'Show', 'Conversation', 'Kept angles', 'Kept angles (2)', EMPTY_THREAD, NO_KEPT, 'You', 'AI',
      'Quick asks', ...QUICK_ASKS.map((q) => q.label), 'Cross the selected', 'Ask for angles first: there is nothing to work on yet.', 'Keep at least two angles to compare them.',
      'Write to the AI: what you think, what to change, what to look at', 'Write to the AI', 'Send', 'Thinking…', 'Cmd+Enter or Ctrl+Enter sends. A quick ask sends what is typed with it.',
      'Cross angles', 'Cross selected (2)', 'Clear selection', 'Select one more angle to cross.', 'Three angles at most go into one cross.', 'What you type below goes with it as your wish.',
      'Select for crossing', 'Chosen', 'For whom', 'Risks', 'You need', 'Fit per platform', 'Fits', 'Keep', 'Kept', 'Drop', 'Dropped', 'Use this angle', 'Stop using it', ...Object.values(ANGLE_FORMAT_LABEL),
      'Chosen angle', 'The AI writes the post from it: read it and change it before you save. The post you save is remembered on the idea in the Studio.', 'Crossing angles',
      'That session is not kept any more.', 'That angle is not kept any more.', 'Say what to develop: choose an idea or type a topic.', 'An angle is new, kept or dropped.', 'This angle belongs to another session.',
      'This session belongs to another product.', 'That is not something the workbench can ask.', 'Write something to the AI, or press one of the quick asks.', 'Choose 2 or 3 angles to cross.',
      'The angles to cross must be angles of this session.', 'The topic must be text.', 'What you write to the AI is longer than 2000 characters. Shorten it.', 'What the cross should be like is longer than 300 characters. Shorten it.',
      'The AI answered in a session of the workbench with 3 angle(s)', 'The AI answered in a session of the workbench with 1 angle(s) from a cross', 'AI: Developing the idea finished'
    ]
    for (const text of words) expect(ru(text), text).not.toBe(text)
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
