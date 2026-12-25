// The workbench of the Studio: opening a session, what a turn's prompt carries and what a turn stores, crossing, keeping, dropping and choosing.
// The posts made in a session are in sessions-posts.test.ts, the prompt and the reading of an answer by themselves in sessions-prompt.test.ts.

import { afterEach, describe, expect, it } from 'vitest'
import type { StudioSessionDetail } from '../../shared/studio'
import { titleOf } from '../ai-activity'
import { closeWorld, makeClaim, makeWorld, type World } from '../pipeline/test-fixture'
import { SCORES, angle, answer, block, sessionDesk, titlesOf } from './sessions-fixture'

let world: World
afterEach(async () => closeWorld(world))

const { pid, call, summaryOf, opened } = sessionDesk(() => world)

describe('opening a session', () => {
  it('makes the session of an idea once and returns it afterwards; a topic always starts a new one', async () => {
    world = makeWorld()
    const first = await opened()
    expect(first).toMatchObject({
      title: 'A proposal on a yacht',
      turns: [],
      angles: [],
      chosenAngleId: null,
      idea: { title: 'A proposal on a yacht' }
    })
    const again = await call('studio.sessions.open', {
      productId: pid(),
      ideaId: first.ideaId!
    })
    expect(again.id).toBe(first.id)

    const topic = await call('studio.sessions.open', {
      productId: pid(),
      topic: '  Why people   sail at dusk '
    })
    expect(topic).toMatchObject({
      title: 'Why people sail at dusk',
      ideaId: null,
      idea: null
    })
    expect(
      (
        await call('studio.sessions.open', {
          productId: pid(),
          topic: 'Why people sail at dusk'
        })
      ).id
    ).not.toBe(topic.id)
    expect((await call('studio.sessions.list', { productId: pid() })).map((s) => s.title)).toHaveLength(3)
    expect(world.engine.calls).toEqual([])
  })

  it('refuses nothing to develop, an idea of another product, and a session that is gone', async () => {
    world = makeWorld()
    await expect(call('studio.sessions.open', { productId: pid() })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(
      call('studio.sessions.open', {
        productId: pid(),
        topic: 'x'.repeat(301)
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    const other = world.addProduct()
    const foreign = await call('studio.ideas.add', {
      productId: other.id,
      title: 'Theirs'
    })
    await expect(call('studio.sessions.open', { productId: pid(), ideaId: foreign.id })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.sessions.get', { id: 'nope' })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('a session outlives its idea: it is then a session on its title', async () => {
    world = makeWorld()
    const session = await opened()
    await call('studio.ideas.remove', { id: session.ideaId! })
    expect(await call('studio.sessions.get', { id: session.id })).toMatchObject({ title: 'A proposal on a yacht', ideaId: null, idea: null })
  })
})

describe('a turn', () => {
  it('is one call of the engine; both turns, the angle cards tied to the answer and the new summary are kept', async () => {
    world = makeWorld()
    const session = await opened()
    world.engine.on('studio.talk', answer('Two ways in; the first is the stronger.', [angle('The route'), angle('The moment', { format: 'VIDEO ', fit: 'nonsense' })], 'The owner wants angles for the yacht post.'))
    const after = await call('studio.sessions.say', {
      id: session.id,
      ask: 'angles'
    })

    expect(world.engine.calls.map((c) => c.label)).toEqual(['studio.talk'])
    expect(after.turns.map((t) => [t.role, t.ask, t.text])).toEqual([
      ['owner', 'angles', ''],
      ['ai', 'free', 'Two ways in; the first is the stronger.']
    ])
    expect(after.turns[1]!.angles.map((a) => a.title)).toEqual(['The route', 'The moment'])
    expect(after.turns[0]!.angles).toEqual([])
    expect(after.angles.every((a) => a.turnId === after.turns[1]!.id && a.status === 'new')).toBe(true)
    const route = after.angles.find((a) => a.title === 'The route')!
    // Only the platforms of the product's channels are platforms of an angle, and only those have a fit.
    expect(route).toMatchObject({
      hook: 'The hook of The route',
      format: 'picture',
      platforms: ['fake'],
      scores: SCORES,
      fit: [{ platform: 'fake', value: 8, reason: 'Short and visual.' }],
      risks: 'A reader may expect a forecast.',
      needs: 'One screenshot of a chart.',
      parents: []
    })
    expect(after.angles.find((a) => a.title === 'The moment')).toMatchObject({
      format: 'video',
      fit: []
    })
    expect(summaryOf(session.id)).toBe('The owner wants angles for the yacht post.')
    expect(titleOf('studio.talk')).toBe('Developing the idea')
    expect(titleOf('studio.cross')).toBe('Crossing angles')
    expect((await call('studio.sessions.list', { productId: pid() }))[0]).toMatchObject({ id: session.id, turns: 2, kept: 0, chosen: null })
  })

  it("gives the AI the knowledge, the idea, the summary, the last turns and the owner's taste; the progress is the session's", async () => {
    world = makeWorld()
    const session = await opened()
    world.engine.on('studio.talk', answer('First answer.', [angle('Keep me'), angle('Drop me'), angle('Leave me')], 'They asked for angles.'))
    let now = await call('studio.sessions.say', {
      id: session.id,
      ask: 'angles'
    })
    now = await call('studio.angles.update', {
      id: now.angles.find((a) => a.title === 'Keep me')!.id,
      status: 'kept'
    })
    now = await call('studio.angles.update', {
      id: now.angles.find((a) => a.title === 'Drop me')!.id,
      status: 'dropped'
    })
    await call('studio.sessions.choose', {
      id: session.id,
      angleId: now.angles.find((a) => a.title === 'Keep me')!.id
    })

    world.engine.on('studio.talk', answer('Second answer.', [], 'They kept one and dropped one.'))
    await call('studio.sessions.say', {
      id: session.id,
      text: '  What about   families? '
    })
    const task = world.engine.calls.at(-1)!
    expect(task.subject).toBe(`studio-session:${session.id}`)
    expect(task.prompt).toContain('<studio_knowledge>')
    expect(task.prompt).toContain('- offer: Natal Mystic builds a natal chart from your birth date, time and place.')
    expect(block(task.prompt, 'idea')).toBe('A proposal on a yacht\nShow the route and the sunset.')
    expect(block(task.prompt, 'summary')).toBe('They asked for angles.')
    expect(block(task.prompt, 'conversation')).toBe('OWNER: Give me angles.\nAI: First answer. [angles given: Keep me; Drop me; Leave me]')
    const kept = block(task.prompt, 'kept_angles')
    expect(kept).toContain('1. Keep me (picture; appeal 8, clickbait 2, honesty 9, effort 4)')
    expect(kept).toContain('hook: The hook of Keep me')
    expect(kept).toContain('sketch: How Keep me would go, beat by beat.')
    expect(kept).not.toContain('Leave me')
    expect(block(task.prompt, 'dropped_angles')).toBe('- Drop me')
    expect(task.prompt).not.toContain('The hook of Drop me')
    expect(block(task.prompt, 'chosen_angle')).toBe('Keep me')
    expect(block(task.prompt, 'owner_words')).toBe('What about families?')
    expect(task.prompt).toContain('Answer the owner.')
    expect(summaryOf(session.id)).toBe('They kept one and dropped one.')
  })

  it('each quick ask sends its fixed instruction with what is typed; a free turn needs words and a comparison two kept angles', async () => {
    world = makeWorld()
    const session = await opened()
    const instruction: Record<string, string> = {
      angles: 'Give me angles:',
      sharper: 'Make it sharper:',
      safer: 'Make it safer:',
      another_side: 'Look at it from another side:'
    }
    for (const [ask, words] of Object.entries(instruction)) {
      world.engine.on('studio.talk', answer(`Answer to ${ask}.`, [angle(`For ${ask}`)]))
      await call('studio.sessions.say', {
        id: session.id,
        ask: ask as 'angles',
        text: ask === 'safer' ? 'no promises' : undefined
      })
      expect(world.engine.calls.at(-1)!.prompt, ask).toContain(words)
    }
    expect((await call('studio.sessions.get', { id: session.id })).turns.find((t) => t.ask === 'safer')?.text).toBe('no promises')

    await expect(call('studio.sessions.say', { id: session.id })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.sessions.say', { id: session.id, ask: 'cross' as never })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.sessions.say', { id: session.id, text: 'x'.repeat(2001) })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.sessions.say', { id: session.id, ask: 'compare' })).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'Keep at least two angles to compare them.'
    })

    const before = await call('studio.sessions.get', { id: session.id })
    for (const one of before.angles.slice(0, 2)) await call('studio.angles.update', { id: one.id, status: 'kept' })
    const calls = world.engine.calls.length
    // A comparison brings no cards, even when the AI gives some.
    world.engine.on('studio.talk', answer('The first is the stronger: its hook is honest.', [angle('Uninvited')]))
    const now = await call('studio.sessions.say', { id: session.id, ask: 'compare' })
    expect(world.engine.calls.length).toBe(calls + 1)
    expect(world.engine.calls.at(-1)!.prompt).toContain('Compare the kept angles:')
    expect(now.turns.at(-1)).toMatchObject({
      role: 'ai',
      text: 'The first is the stronger: its hook is honest.',
      angles: []
    })
    expect(titlesOf(now)).not.toContain('Uninvited')
  })

  it('is given the web search only when the owner typed something, by the rule of the ideas', async () => {
    world = makeWorld()
    const session = await opened()
    world.engine.on('studio.talk', answer('One.', [angle('One')]))
    await call('studio.sessions.say', { id: session.id, ask: 'angles' })
    let task = world.engine.calls.at(-1)!
    expect(task.search).toBeUndefined()
    expect(task.system).toContain('You have no tools')
    expect(task.system).not.toContain('Searching:')
    expect(task.prompt).toContain('The owner typed nothing with this turn.')

    world.engine.on('studio.talk', answer('Two.', []))
    await call('studio.sessions.say', {
      id: session.id,
      text: 'what is talked about this week?'
    })
    task = world.engine.calls.at(-1)!
    expect(task.search).toBe(true)
    expect(task.system).toContain("search the web ONLY when the owner's new words ask for something current")
  })

  it("hands a wrong answer back once; when the second is no better nothing is kept, not even the owner's turn", async () => {
    world = makeWorld()
    const session = await opened()
    world.engine.on('studio.talk', answer('Here.', [angle('No format', { format: 'poem' })]))
    world.engine.on('studio.talk.repair', answer('Here, repaired.', [angle('Repaired')]))
    const after = await call('studio.sessions.say', {
      id: session.id,
      ask: 'angles'
    })
    expect(titlesOf(after)).toEqual(['Repaired'])
    expect(world.engine.calls.map((c) => c.label)).toEqual(['studio.talk', 'studio.talk.repair'])
    expect(world.engine.calls.at(-1)!.prompt).toContain('"format" must be one of text, picture, carousel, video, story, question')

    world.engine.on('studio.talk', 'not json')
    world.engine.on('studio.talk.repair', 'still not json')
    await expect(call('studio.sessions.say', { id: session.id, text: 'And another?' })).rejects.toMatchObject({ code: 'proposal_failed' })
    const kept = await call('studio.sessions.get', { id: session.id })
    expect(kept.turns).toHaveLength(2)
    expect(summaryOf(session.id)).toBe('Summary after: Here, repaired.')
  })

  it('refuses an angle or a reply built on a prohibited statement', async () => {
    world = makeWorld()
    world.knowledge.prohibited = [
      makeClaim('p1', 'Natal Mystic predicts your future with certainty', {
        status: 'rejected'
      })
    ]
    const session = await opened()
    const bad = answer('Here.', [
      angle('The sure thing', {
        sketch: 'Say that Natal Mystic predicts your future with certainty.'
      })
    ])
    world.engine.on('studio.talk', bad)
    world.engine.on('studio.talk.repair', bad)
    await expect(call('studio.sessions.say', { id: session.id, ask: 'angles' })).rejects.toMatchObject({
      code: 'proposal_failed',
      message: expect.stringContaining('prohibited statement')
    })
    expect((await call('studio.sessions.get', { id: session.id })).turns).toEqual([])
  })

  it('stands on approved product knowledge: without any the AI is not asked', async () => {
    world = makeWorld({ claims: [] })
    const session = await opened()
    await expect(call('studio.sessions.say', { id: session.id, ask: 'angles' })).rejects.toMatchObject({ code: 'no_knowledge' })
    expect(world.engine.calls).toEqual([])
  })
})

describe('crossing, keeping, dropping and choosing', () => {
  async function withAngles(): Promise<StudioSessionDetail> {
    world = makeWorld()
    const session = await opened()
    world.engine.on('studio.talk', answer('Three ways.', [angle('One'), angle('Two'), angle('Three')]))
    return call('studio.sessions.say', { id: session.id, ask: 'angles' })
  }
  const idOf = (session: StudioSessionDetail, title: string): string => session.angles.find((a) => a.title === title)!.id

  it("a turn and a cross name the language the application is set to when they are asked", async () => {
    const session = await withAngles()
    expect(world.engine.calls.at(-1)!.system).toContain('Write everything you say in English,')
    world.core.settings.updateApp({ language: 'ru' })
    world.engine.on('studio.talk', answer('Ответ.', [angle('Четыре')]))
    await call('studio.sessions.say', { id: session.id, text: 'one more, please' })
    expect(world.engine.calls.at(-1)!.system).toContain('Write everything you say in Russian,')
    world.engine.on('studio.cross', answer('Скрещено.', [angle('Один и два')]))
    await call('studio.angles.cross', { sessionId: session.id, angleIds: [idOf(session, 'One'), idOf(session, 'Two')] })
    expect(world.engine.calls.at(-1)!.label).toBe('studio.cross')
    expect(world.engine.calls.at(-1)!.system).toContain('Write everything you say in Russian,')
    // The fixed words of a quick ask are instructions to the AI, not what the owner reads: they stay as they are.
    world.engine.on('studio.talk', answer('Острее.', [angle('Пять')]))
    await call('studio.sessions.say', { id: session.id, ask: 'sharper' })
    expect(world.engine.calls.at(-1)!.prompt).toContain('Make it sharper: a stronger hook')
  })

  it('a cross joins two or three angles into one new angle that names what it was made of; the crossed ones stay', async () => {
    const session = await withAngles()
    world.engine.on('studio.cross', answer('I took the route from One and the ending from Two.', [angle('One and Two'), angle('A second one, not asked for')], 'They crossed One and Two.'))
    const after = await call('studio.angles.cross', {
      sessionId: session.id,
      angleIds: [idOf(session, 'One'), idOf(session, 'Two')],
      wish: 'keep it short'
    })
    const task = world.engine.calls.at(-1)!
    expect(task.label).toBe('studio.cross')
    expect(block(task.prompt, 'angles_to_cross')).toContain('1. One (picture;')
    expect(block(task.prompt, 'angles_to_cross')).toContain('2. Two (picture;')
    expect(block(task.prompt, 'owner_words')).toBe('keep it short')
    expect(task.prompt).toContain('Cross the angles below into ONE new angle')
    expect(titlesOf(after)).toEqual(['One and Two', 'One', 'Two', 'Three'])
    expect(after.angles[0]!.parents.map((p) => p.title)).toEqual(['One', 'Two'])
    expect(after.turns.slice(-2).map((t) => [t.role, t.ask, t.text])).toEqual([
      ['owner', 'cross', 'keep it short'],
      ['ai', 'free', 'I took the route from One and the ending from Two.']
    ])
    expect(summaryOf(session.id)).toBe('They crossed One and Two.')
  })

  it('a cross needs two or three angles of this session, and an answer with the crossed angle', async () => {
    const session = await withAngles()
    const ids = session.angles.map((a) => a.id)
    await expect(
      call('studio.angles.cross', {
        sessionId: session.id,
        angleIds: [ids[0]!]
      })
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'Choose 2 or 3 angles to cross.'
    })
    await expect(
      call('studio.angles.cross', {
        sessionId: session.id,
        angleIds: [ids[0]!, ids[0]!]
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(
      call('studio.angles.cross', {
        sessionId: session.id,
        angleIds: [ids[0]!, 'not-here']
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    world.engine.on('studio.cross', answer('Nothing came of it.', []))
    world.engine.on('studio.cross.repair', answer('Still nothing.', []))
    await expect(call('studio.angles.cross', { sessionId: session.id, angleIds: ids })).rejects.toMatchObject({ code: 'proposal_failed' })
    expect((await call('studio.sessions.get', { id: session.id })).angles).toHaveLength(3)
  })

  it('keeps and drops an angle and takes either back; one angle at a time is chosen, choosing keeps it and dropping it clears the choice', async () => {
    let session = await withAngles()
    session = await call('studio.angles.update', {
      id: idOf(session, 'One'),
      status: 'kept'
    })
    session = await call('studio.angles.update', {
      id: idOf(session, 'Two'),
      status: 'dropped'
    })
    expect(titlesOf(session, 'kept')).toEqual(['One'])
    expect(titlesOf(session, 'dropped')).toEqual(['Two'])
    session = await call('studio.angles.update', {
      id: idOf(session, 'Two'),
      status: 'new'
    })
    expect(titlesOf(session, 'dropped')).toEqual([])

    session = await call('studio.sessions.choose', {
      id: session.id,
      angleId: idOf(session, 'Three')
    })
    expect(session.chosenAngleId).toBe(idOf(session, 'Three'))
    expect(titlesOf(session, 'kept').sort()).toEqual(['One', 'Three'])
    session = await call('studio.sessions.choose', {
      id: session.id,
      angleId: idOf(session, 'One')
    })
    expect(session.chosenAngleId).toBe(idOf(session, 'One'))
    expect((await call('studio.sessions.list', { productId: pid() }))[0]).toMatchObject({ kept: 2, chosen: 'One' })
    session = await call('studio.angles.update', {
      id: idOf(session, 'One'),
      status: 'dropped'
    })
    expect(session.chosenAngleId).toBeNull()
    session = await call('studio.sessions.choose', {
      id: session.id,
      angleId: idOf(session, 'Three')
    })
    session = await call('studio.sessions.choose', {
      id: session.id,
      angleId: null
    })
    expect(session.chosenAngleId).toBeNull()

    await expect(
      call('studio.angles.update', {
        id: idOf(session, 'One'),
        status: 'liked' as never
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.angles.update', { id: 'nope', status: 'kept' })).rejects.toMatchObject({ code: 'not_found' })
    const other = await call('studio.sessions.open', {
      productId: pid(),
      topic: 'Another topic'
    })
    await expect(
      call('studio.sessions.choose', {
        id: other.id,
        angleId: idOf(session, 'One')
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
  })
})
