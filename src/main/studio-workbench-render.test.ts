// The Studio's workbench rendered to markup (the renderer has no test runner of its own; this file is compiled with the renderer): the thread
// with the AI's angle cards inline, an angle card in each of its states, the kept angles side by side, the pinned chosen angle, the quick asks,
// the bar of a cross, the narrow list of ideas beside the workbench, and the post form opened from a
// session. The components import the application's transport, which wants a window with the bridge of the preload script: it is stubbed first.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { inRussian } from '../shared/i18n/markup-fixture'
import { originOfSession, type StudioAngle, type StudioIdea, type StudioSessionDetail, type StudioSessionListItem, type StudioTurn } from '../shared/studio'
import type { Product } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { PublicationForm as PublicationFormComponent } from '../renderer/src/pages/review/PublicationForm'
import type { IdeaCard as IdeaCardComponent } from '../renderer/src/pages/studio/IdeaCard'
import type { IdeaCompact as IdeaCompactComponent } from '../renderer/src/pages/studio/IdeaCompact'
import type { StudioSessions as StudioSessionsComponent } from '../renderer/src/pages/studio/StudioSessions'
import type { WorkbenchView as WorkbenchViewComponent } from '../renderer/src/pages/studio/Workbench'
import { postFromSessionHref, studioHref } from '../renderer/src/route'

const PRODUCT = { id: 'p1', name: 'Vivaa' } as Product
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  const answer = (method: string): unknown => (method === 'products.list' ? [PRODUCT] : method === 'products.get' ? PRODUCT : undefined)
  return { ...real, useQuery: (method: string) => ({ data: answer(method), error: null, loading: false, reload: () => undefined }) }
})

const html = (element: ReactElement): string => renderToStaticMarkup(element)
/** The opening tag of the one element with this test id, to read its attributes. */
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''
/** The element with this test id, from its opening tag to the next element with a test id of the same kind (enough to read what is inside). */
const from = (markup: string, testId: string): string => markup.slice(markup.indexOf(`data-testid="${testId}"`))

const KNOWN = [{ platform: 'instagram', label: 'Instagram' }]
const SCORES = {
  appeal: { value: 8, reason: 'People stop for a sunset.' },
  clickbait: { value: 8, reason: 'The hook promises a secret.' },
  honesty: { value: 9, reason: 'Every fact is approved.' },
  effort: { value: 6, reason: 'Needs one evening of filming.' }
}
const angle = (id: string, over: Partial<StudioAngle> = {}): StudioAngle => ({
  id,
  sessionId: 's1',
  turnId: 't2',
  title: `Angle ${id}`,
  hook: 'You said yes at sunset',
  sketch: 'Open on the ring, then the route, then the answer.',
  audience: 'Couples planning a proposal',
  format: 'video',
  platforms: ['instagram', 'mastodon'],
  scores: SCORES,
  fit: [{ platform: 'instagram', value: 9, reason: 'Reels reward a first second like this.' }],
  risks: 'Reads as staged if the couple is not real.',
  needs: 'Fifteen seconds of footage from a real evening.',
  parents: [],
  uses: [],
  status: 'new',
  createdAt: '2026-12-01T10:00:00Z',
  ...over
})
const turn = (id: string, role: StudioTurn['role'], text: string, over: Partial<StudioTurn> = {}): StudioTurn => ({ id, role, text, ask: 'free', angles: [], createdAt: '2026-12-01T10:00:00Z', ...over })
const IDEA = { id: 'i1', productId: 'p1', title: 'A proposal on a yacht', detail: 'Show the route, the sunset and the moment.', status: 'new', scores: SCORES, platforms: [], parents: [], posts: [], results: null, source: 'owner', sourceNote: '' } as unknown as StudioIdea
const session = (over: Partial<StudioSessionDetail> = {}): StudioSessionDetail => ({ id: 's1', productId: 'p1', ideaId: 'i1', title: IDEA.title, chosenAngleId: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', idea: IDEA, turns: [], angles: [], ...over })
/** A session after one exchange: the owner asked for angles and the AI gave two. */
function talked(over: Partial<StudioSessionDetail> = {}, angles: StudioAngle[] = [angle('a1'), angle('a2')]): StudioSessionDetail {
  return session({ turns: [turn('t1', 'owner', '', { ask: 'angles' }), turn('t2', 'ai', 'Two ways in; the first is the stronger.', { angles })], angles, ...over })
}

let WorkbenchView: typeof WorkbenchViewComponent
let IdeaCompact: typeof IdeaCompactComponent
let IdeaCard: typeof IdeaCardComponent
let StudioSessions: typeof StudioSessionsComponent
let PublicationForm: typeof PublicationFormComponent

beforeAll(async () => {
  vi.stubGlobal('window', {
    ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} },
    location: { search: '', hash: '' }
  })
  ;({ WorkbenchView } = await import('../renderer/src/pages/studio/Workbench'))
  ;({ IdeaCompact } = await import('../renderer/src/pages/studio/IdeaCompact'))
  ;({ IdeaCard } = await import('../renderer/src/pages/studio/IdeaCard'))
  ;({ StudioSessions } = await import('../renderer/src/pages/studio/StudioSessions'))
  ;({ PublicationForm } = await import('../renderer/src/pages/review/PublicationForm'))
})

const bench = (s: StudioSessionDetail, over: Partial<Parameters<typeof WorkbenchViewComponent>[0]> = {}): string =>
  html(
    createElement(WorkbenchView, {
      session: s,
      view: 'thread',
      text: '',
      selected: [],
      busy: false,
      blocked: null,
      error: null,
      knownPlatforms: KNOWN,
      backHref: studioHref(),
      makeHref: postFromSessionHref(s.id, s.productId),
      onView: () => undefined,
      onText: () => undefined,
      onSay: () => undefined,
      onCross: () => undefined,
      onClearSelection: () => undefined,
      onSelect: () => undefined,
      onStatus: () => undefined,
      onChoose: () => undefined,
      ...over
    })
  )

describe('the header of the workbench', () => {
  it('names the idea, leads back to the ideas, and "Make the post" is always there', () => {
    const markup = bench(session())
    expect(markup).toContain('Developing the idea')
    expect(markup).toContain('A proposal on a yacht')
    expect(markup).toContain('Show the route, the sunset and the moment.')
    expect(tagOf(markup, 'workbench-back')).toContain('href="#/studio"')
    expect(tagOf(markup, 'workbench-make')).toContain('href="#/posts?session=s1&amp;product=p1"')
    expect(tagOf(markup, 'workbench-make')).not.toContain('disabled')
    expect(from(markup, 'workbench-no-choice')).toContain('No angle is chosen')
    expect(markup).not.toContain('data-testid="workbench-chosen"')
  })

  it('a session on a topic says so', () => {
    const markup = bench(session({ ideaId: null, idea: null, title: 'Why people sail at dusk' }))
    expect(markup).toContain('Developing the topic')
    expect(markup).toContain('Why people sail at dusk')
  })

  it('pins the chosen angle with a way to clear it', () => {
    const markup = bench(talked({ chosenAngleId: 'a2' }, [angle('a1'), angle('a2', { title: 'The answer first', status: 'kept' })]))
    const strip = from(markup, 'workbench-chosen')
    expect(strip).toContain('Chosen:')
    expect(strip).toContain('The answer first')
    expect(markup).toContain('data-testid="workbench-chosen-clear"')
    expect(markup).not.toContain('data-testid="workbench-no-choice"')
    expect(tagOf(markup, 'angle-use-a2')).toContain('aria-pressed="true"')
    expect(from(markup, 'angle-use-a2')).toContain('Stop using it')
    expect(tagOf(markup, 'angle-use-a1')).toContain('aria-pressed="false"')
  })
})

describe('the thread', () => {
  it('says what to do while nothing was said', () => {
    const markup = bench(session())
    expect(from(markup, 'workbench-empty')).toContain('Nothing was said yet.')
  })

  it('shows each turn in order, what was asked with it, and the AI\'s angle cards under its words', () => {
    const s = talked()
    s.turns.push(turn('t3', 'owner', 'And for families?'))
    const markup = bench(s)
    expect(markup.indexOf('data-testid="turn-t1"')).toBeLessThan(markup.indexOf('data-testid="turn-t2"'))
    expect(markup.indexOf('data-testid="turn-t2"')).toBeLessThan(markup.indexOf('data-testid="turn-t3"'))
    expect(tagOf(markup, 'turn-t1')).toContain('data-role="owner"')
    expect(from(markup, 'turn-t1').slice(0, 400)).toContain('Give me angles')
    expect(tagOf(markup, 'turn-t2')).toContain('data-role="ai"')
    expect(markup).toContain('Two ways in; the first is the stronger.')
    // The cards stand inside the AI's turn, before the owner's next one.
    expect(markup.indexOf('data-testid="angle-a1"')).toBeGreaterThan(markup.indexOf('data-testid="turn-t2"'))
    expect(markup.indexOf('data-testid="angle-a2"')).toBeLessThan(markup.indexOf('data-testid="turn-t3"'))
    expect(markup).toContain('And for families?')
  })
})

describe('an angle card', () => {
  it('shows the title, the quoted hook, the sketch, for whom, the format, the platforms, the scores with reasons, the fit, the risks and the needs', () => {
    const markup = bench(talked())
    const card = markup.slice(markup.indexOf('data-testid="angle-a1"'), markup.indexOf('data-testid="angle-a2"'))
    expect(card).toContain('Angle a1')
    expect(from(card, 'angle-hook-a1')).toContain('“You said yes at sunset”')
    expect(card).toContain('Open on the ring, then the route, then the answer.')
    expect(from(card, 'angle-audience-a1')).toContain('Couples planning a proposal')
    expect(card).toContain('Video')
    expect(card).toContain('Instagram')
    expect(card).toContain('mastodon')
    for (const key of ['appeal', 'clickbait', 'honesty', 'effort']) expect(card).toContain(`data-testid="angle-score-${key}-a1"`)
    expect(card).toContain('People stop for a sunset.')
    // High clickbait is a warning, never good.
    expect(tagOf(card, 'angle-score-clickbait-a1')).toContain('tone-bad')
    expect(card).toContain('Promises more than the post gives')
    expect(from(card, 'angle-fit-a1')).toContain('Reels reward a first second like this.')
    expect(from(card, 'angle-risks-a1')).toContain('Reads as staged if the couple is not real.')
    expect(from(card, 'angle-needs-a1')).toContain('Fifteen seconds of footage from a real evening.')
    expect(tagOf(card, 'angle-keep-a1')).toContain('aria-pressed="false"')
    expect(card).toContain('Use this angle')
    expect(tagOf(card, 'angle-select-a1')).not.toContain('disabled')
  })

  it('a kept angle and a dropped one say so on their toggles; a dropped one cannot be crossed or used', () => {
    const markup = bench(talked({}, [angle('a1', { status: 'kept' }), angle('a2', { status: 'dropped' })]))
    expect(tagOf(markup, 'angle-keep-a1')).toContain('aria-pressed="true"')
    expect(from(markup, 'angle-keep-a1').slice(0, 200)).toContain('Kept')
    expect(tagOf(markup, 'angle-drop-a2')).toContain('aria-pressed="true"')
    expect(from(markup, 'angle-drop-a2').slice(0, 200)).toContain('Dropped')
    expect(tagOf(markup, 'angle-a2')).toContain('data-status="dropped"')
    expect(markup).not.toContain('data-testid="angle-select-a2"')
    expect(markup).not.toContain('data-testid="angle-use-a2"')
  })

  it('an angle made by a cross names what it was made of, and one with no optional lines leaves them out', () => {
    const markup = bench(talked({}, [angle('a3', { parents: [{ id: 'a1', title: 'The route' }, { id: 'a2', title: 'The moment' }], audience: '', risks: '', needs: '', fit: [] })]))
    expect(markup).toContain('The route + The moment')
    for (const part of ['angle-audience-a3', 'angle-risks-a3', 'angle-needs-a3', 'angle-fit-a3']) expect(markup).not.toContain(`data-testid="${part}"`)
  })
})

describe('the kept angles', () => {
  it('the switch names how many are kept, and the view lays the kept cards in one row with every section present', () => {
    const s = talked({}, [angle('a1', { status: 'kept', risks: '' }), angle('a2', { status: 'kept' }), angle('a3')])
    expect(bench(s)).toContain('Kept angles (2)')
    const markup = bench(s, { view: 'kept' })
    expect(markup).not.toContain('data-testid="workbench-thread"')
    const row = from(markup, 'workbench-kept')
    expect(row).toContain('class="studio-kept-row"')
    expect(row).toContain('data-testid="angle-a1"')
    expect(row).toContain('data-testid="angle-a2"')
    expect(row).not.toContain('data-testid="angle-a3"')
    expect(tagOf(row, 'angle-a1')).toContain('aligned')
    // A card with no risks still has the line, so the "You need" lines of the neighbours stand level.
    expect(row).toContain('data-testid="angle-risks-a1"')
  })

  it('says what the view is for while nothing is kept', () => {
    expect(from(bench(talked(), { view: 'kept' }), 'workbench-no-kept')).toContain('No angle is kept yet.')
  })

  it('an aligned card has exactly the nine sections the rows of the shared grid are for (studio-css.test.ts)', () => {
    const markup = bench(talked({}, [angle('a1', { status: 'kept' })]), { view: 'kept' })
    const card = markup.slice(markup.indexOf('<article'), markup.indexOf('</article>'))
    const depth = (text: string): number => (text.match(/<(?!\/)(?!input|br)[a-z0-9]+[^>]*[^/]>|<(?!\/)[a-z0-9]+>/g) ?? []).length - (text.match(/<\/[a-z0-9]+>/g) ?? []).length
    let sections = 0
    let rest = card.slice(card.indexOf('>') + 1)
    while (rest.length > 0) {
      const end = [...rest.matchAll(/<\/[a-z0-9]+>/g)].find((m) => depth(rest.slice(0, m.index + m[0].length)) === 0)
      if (!end) break
      sections += 1
      rest = rest.slice(end.index + end[0].length)
    }
    expect(sections).toBe(9)
  })
})

describe('what the owner says', () => {
  it('offers the five quick asks; sharper, safer and the comparison wait for something to work on', () => {
    const empty = bench(session())
    for (const ask of ['angles', 'sharper', 'safer', 'another_side', 'compare']) expect(empty).toContain(`data-testid="workbench-ask-${ask}"`)
    expect(tagOf(empty, 'workbench-ask-angles')).not.toContain('disabled')
    expect(tagOf(empty, 'workbench-ask-another_side')).not.toContain('disabled')
    expect(tagOf(empty, 'workbench-ask-sharper')).toContain('disabled=""')
    expect(tagOf(empty, 'workbench-ask-sharper')).toContain('Ask for angles first')
    expect(tagOf(empty, 'workbench-ask-compare')).toContain('Keep at least two angles to compare them.')
    const two = bench(talked({}, [angle('a1', { status: 'kept' }), angle('a2', { status: 'kept' })]))
    expect(tagOf(two, 'workbench-ask-sharper')).not.toContain('disabled')
    expect(tagOf(two, 'workbench-ask-compare')).not.toContain('disabled')
  })

  it('Send waits for words, and says how to send from the keys', () => {
    expect(tagOf(bench(session()), 'workbench-send')).toContain('disabled=""')
    const typed = bench(session(), { text: 'What about families?' })
    expect(tagOf(typed, 'workbench-send')).not.toContain('disabled')
    expect(typed).toContain('What about families?')
    expect(typed).toContain('Cmd+Enter or Ctrl+Enter sends.')
    expect(tagOf(typed, 'workbench-text')).toContain('maxLength="2000"')
  })

  it('while the AI answers everything waits and the progress is shown; while it cannot help the reason is said', () => {
    const busy = bench(talked(), { busy: true, text: 'x', progress: createElement('div', { 'data-testid': 'the-progress' }, 'Developing the idea') })
    expect(busy).toContain('data-testid="the-progress"')
    expect(from(busy, 'workbench-send')).toContain('Thinking…')
    for (const id of ['workbench-send', 'workbench-ask-angles', 'workbench-text', 'angle-keep-a1', 'angle-select-a1', 'angle-use-a1']) expect(tagOf(busy, id), id).toContain('disabled=""')
    const blocked = bench(talked(), { text: 'x', blocked: { text: 'Choose an AI engine first.', fix: { href: '#/settings', label: 'Open Settings' } } as never })
    expect(from(blocked, 'workbench-blocked')).toContain('Choose an AI engine first.')
    expect(tagOf(blocked, 'workbench-send')).toContain('disabled=""')
    expect(tagOf(blocked, 'workbench-ask-angles')).toContain('disabled=""')
    // Keeping and dropping need no AI.
    expect(tagOf(blocked, 'angle-keep-a1')).not.toContain('disabled')
    expect(bench(session(), { error: 'The AI answered in a form that cannot be read.' })).toContain('The AI answered in a form that cannot be read.')
  })

  it('the bar of a cross appears with the first tick and can run with two or three', () => {
    expect(bench(talked())).not.toContain('data-testid="workbench-cross"')
    const one = bench(talked(), { selected: ['a1'] })
    expect(from(one, 'workbench-cross-run')).toContain('Cross selected (1)')
    expect(tagOf(one, 'workbench-cross-run')).toContain('disabled=""')
    expect(from(one, 'workbench-cross-hint')).toContain('Select one more angle to cross.')
    expect(tagOf(one, 'angle-select-a1')).toContain('checked=""')
    const two = bench(talked(), { selected: ['a1', 'a2'] })
    expect(tagOf(two, 'workbench-cross-run')).not.toContain('disabled')
    expect(from(two, 'workbench-cross-hint')).toContain('What you type below goes with it as your wish.')
    const three = bench(talked({}, [angle('a1'), angle('a2'), angle('a3'), angle('a4')]), { selected: ['a1', 'a2', 'a3'] })
    expect(tagOf(three, 'angle-select-a4')).toContain('disabled=""')
    expect(tagOf(three, 'angle-select-a3')).not.toContain('disabled')
  })
})

describe('the ideas beside the workbench', () => {
  const compact = (over: Partial<Parameters<typeof IdeaCompactComponent>[0]> = {}): string => html(createElement(IdeaCompact, { idea: IDEA, open: false, href: studioHref({ ideaId: 'i1' }), onStar: () => undefined, onExpand: () => undefined, ...over }))

  it('a compact idea is its title (the way into its workbench), its scores as small numbers, the star and the way to the whole card', () => {
    const markup = compact()
    expect(tagOf(markup, 'idea-open-i1')).toContain('href="#/studio?idea=i1"')
    expect(markup).toContain('A proposal on a yacht')
    expect(markup).not.toContain('Show the route, the sunset and the moment.')
    for (const [label, value] of [['Appeal', 8], ['Clickbait', 8], ['Honesty', 9], ['Effort', 6]] as const) expect(markup).toMatch(new RegExp(`${label}</span> <span class="studio-compact-score-value">${value}<`))
    expect(markup).toContain('data-testid="idea-star-i1"')
    expect(tagOf(markup, 'idea-expand-i1')).toContain('title="Show the whole idea"')
    expect(tagOf(markup, 'idea-open-i1')).not.toContain('aria-current')
    expect(tagOf(compact({ open: true }), 'idea-open-i1')).toContain('aria-current="true"')
    expect(tagOf(compact({ open: true }), 'idea-compact-i1')).toContain('open')
  })

  it('the full card offers the workbench of its idea', () => {
    const markup = html(
      createElement(IdeaCard, {
        idea: { ...IDEA, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' },
        fresh: false,
        selected: false,
        selectable: true,
        knownPlatforms: KNOWN,
        makeHref: '#/posts?idea=i1&product=p1',
        developHref: studioHref({ ideaId: 'i1' }),
        postHrefOf: () => '#/posts',
        onSelect: () => undefined,
        onStar: () => undefined,
        onReject: () => undefined,
        onRestore: () => undefined,
        onRemove: () => undefined,
        onSave: async () => true
      })
    )
    expect(tagOf(markup, 'idea-develop-i1')).toContain('href="#/studio?idea=i1"')
    expect(from(markup, 'idea-develop-i1').slice(0, 120)).toContain('Develop')
  })

  it('the way back to the ideas is always in the workbench; the stylesheet shows it only in a narrow window (studio-css.test.ts)', () => {
    expect(bench(session())).toContain('class="btn studio-work-back"')
  })

  it('a topic starts a session without an idea, and the recent sessions lead back to their workbench', () => {
    const list: StudioSessionListItem[] = [
      { id: 's1', ideaId: 'i1', title: 'A proposal on a yacht', turns: 4, kept: 2, chosen: 'The answer first', updatedAt: '2026-12-01T10:00:00Z' },
      { id: 's2', ideaId: null, title: 'Why people sail at dusk', turns: 0, kept: 0, chosen: null, updatedAt: '2026-12-01T09:00:00Z' }
    ]
    const sessions = (over: Partial<Parameters<typeof StudioSessionsComponent>[0]> = {}): string =>
      html(createElement(StudioSessions, { sessions: list, open: true, topic: '', busy: false, error: null, hrefOf: (s) => studioHref(s.ideaId ? { ideaId: s.ideaId } : { sessionId: s.id }), onToggle: () => undefined, onTopic: () => undefined, onStart: () => undefined, ...over }))
    const markup = sessions()
    expect(markup).toContain('Workbench: 2 recent sessions')
    expect(tagOf(markup, 'studio-topic-start')).toContain('disabled=""')
    expect(tagOf(sessions({ topic: 'Sailing at dusk' }), 'studio-topic-start')).not.toContain('disabled')
    expect(from(markup, 'studio-session-s1')).toContain('href="#/studio?idea=i1"')
    expect(from(markup, 'studio-session-s1')).toContain('2 exchanges · 2 kept')
    expect(from(markup, 'studio-session-s1')).toContain('The answer first')
    expect(from(markup, 'studio-session-s2')).toContain('href="#/studio?session=s2"')
    expect(from(markup, 'studio-session-s2')).toContain('Nothing said yet')
    const closed = sessions({ open: false, sessions: [] })
    expect(closed).toContain('Develop a topic in the workbench')
    expect(closed).not.toContain('data-testid="studio-topic"')
  })
})

describe('the post form opened from a session', () => {
  const form = (s: StudioSessionDetail): string =>
    html(createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform: 'instagram', author: { name: 'Vivaa', target: '@vivaa' }, origin: originOfSession(s), onCreated: () => undefined, onCancel: () => undefined }))

  it('shows the idea and the chosen angle: its hook, how the post goes and the format', () => {
    const markup = form(talked({ chosenAngleId: 'a1' }, [angle('a1', { title: 'The answer first' })]))
    const note = from(markup, 'post-from-idea')
    expect(note).toContain('From your idea')
    expect(note).toContain('A proposal on a yacht')
    const chosen = from(markup, 'post-from-angle')
    expect(chosen).toContain('Chosen angle')
    expect(chosen).toContain('The answer first')
    expect(chosen).toContain('You said yes at sunset')
    expect(chosen).toContain('Open on the ring, then the route, then the answer.')
    expect(chosen).toContain('Video')
    expect(markup).toContain('The AI writes the post from it: read it and change it before you save. The post you save is remembered on the idea in the Studio.')
  })

  it('shows the idea alone while no angle is chosen', () => {
    const markup = form(talked())
    expect(markup).toContain('data-testid="post-from-idea"')
    expect(markup).not.toContain('data-testid="post-from-angle"')
  })
})

describe('the Russian window leaves the words of the owner and of the AI as they are', () => {
  // Each reads like a sentence of the application, which the Russian window would rewrite.
  const LIKE_UI = 'Facebook takes it as written.'

  it('the idea, the turns and every text of an angle stay; the words of the application are Russian', () => {
    const a = angle('a1', { title: 'Settings', hook: LIKE_UI, sketch: 'Make a post', audience: 'Posts', risks: 'Save', needs: 'Cancel', fit: [{ platform: 'mastodon', value: 4, reason: 'Delete' }], parents: [{ id: 'x', title: 'Studio' }], status: 'kept' })
    const s = talked({ chosenAngleId: 'a1', idea: { ...IDEA, title: 'Feed', detail: LIKE_UI } }, [a])
    s.turns[1] = { ...s.turns[1]!, text: 'Send' }
    s.turns.push(turn('t3', 'owner', 'Clear'))
    const lines = inRussian(bench(s)).split('\n')
    expect(lines).toEqual(expect.arrayContaining(['Feed', LIKE_UI, 'Settings', `“${LIKE_UI}”`, 'Make a post', 'Posts', 'Save', 'Cancel', 'Delete', 'Studio', 'Send', 'Clear', 'mastodon']))
    expect(lines).toEqual(expect.arrayContaining(['Развитие идеи', 'Сделать пост', 'Назад к идеям', 'Выбрано:', 'Разговор', 'Оставленные углы подачи (1)', 'Вы', 'ИИ', 'Дай углы подачи', 'Для кого', 'Риски', 'Вам понадобится', 'Оставлен', 'Отбросить', 'Больше не брать', 'Отправить']))
  })

  it('the compact idea, the recent sessions and the angle in the post form', () => {
    const compact = inRussian(html(createElement(IdeaCompact, { idea: { ...IDEA, title: 'Settings' }, open: true, href: '#/studio?idea=i1', onStar: () => undefined, onExpand: () => undefined }))).split('\n')
    expect(compact).toEqual(expect.arrayContaining(['Settings', 'Привлекательность']))
    const sessions = inRussian(
      html(createElement(StudioSessions, { sessions: [{ id: 's1', ideaId: null, title: 'Settings', turns: 2, kept: 1, chosen: 'Save', updatedAt: '' }], open: true, topic: '', busy: false, error: null, hrefOf: () => '#/studio?session=s1', onToggle: () => undefined, onTopic: () => undefined, onStart: () => undefined }))
    ).split('\n')
    expect(sessions).toEqual(expect.arrayContaining(['Settings', 'Save', 'Мастерская: 1 недавняя сессия', 'Развить тему', 'Выбрано:']))
    const form = inRussian(
      html(
        createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform: 'instagram', author: { name: 'Vivaa', target: '@vivaa' }, origin: originOfSession(talked({ chosenAngleId: 'a1' }, [angle('a1', { title: 'Settings', hook: LIKE_UI, sketch: 'Save' })])), onCreated: () => undefined, onCancel: () => undefined })
      )
    ).split('\n')
    expect(form).toEqual(expect.arrayContaining(['Settings', LIKE_UI, 'Save', 'Выбранный угол подачи', 'Из вашей идеи']))
  })
})
