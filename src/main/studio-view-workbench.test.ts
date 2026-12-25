// The rules of the Studio's workbench without components (the board is in studio-view.test.ts): its address, what a quick ask and a cross need,
// what a post takes from it, and the Russian of every sentence it can show.

import { describe, expect, it } from 'vitest'
import {
  MAX_ANGLE_HOOK,
  MAX_ANGLE_SKETCH,
  MAX_ANGLE_TITLE,
  MAX_IDEA_DETAIL,
  MAX_IDEA_TITLE,
  MAX_POST_ABOUT,
  originIds,
  originOfIdea,
  originOfSession,
  postAbout,
  type StudioAngle,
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
import { savePlan } from '../renderer/src/pages/review/quick/save-plan'
import { postFromSessionHref, postsSessionOf, resolveRoute, studioHref, studioPlaceOf } from '../renderer/src/route'
import { ru, SCORES } from './studio-view-fixture'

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
