// What a post made in a session of the Studio remembers: its idea, the session and the angle chosen then.

import { afterEach, describe, expect, it } from 'vitest'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { angle, answer, sessionDesk } from './sessions-fixture'

let world: World
afterEach(async () => closeWorld(world))

const { pid, call, opened } = sessionDesk(() => world)

describe('a post made in a session', () => {
  const links = (): Record<string, unknown>[] => world.core.db.prepare('SELECT idea_id, session_id, angle_id FROM studio_idea_posts ORDER BY rowid').all() as Record<string, unknown>[]

  it('remembers its idea, the session and the angle chosen then; every version of a post for several channels does', async () => {
    world = makeWorld()
    let session = await opened()
    world.engine.on('studio.talk', answer('One way.', [angle('The route')]))
    session = await call('studio.sessions.say', {
      id: session.id,
      ask: 'angles'
    })
    const chosen = session.angles[0]!.id
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'On the water', text: 'A post.' },
      ideaId: session.ideaId!,
      sessionId: session.id,
      angleId: chosen
    })
    const second = world.addChannel({ target: 'r/second' })
    // The session alone names its idea.
    await call('postGroups.create', {
      productId: pid(),
      channelIds: [world.channel.id, second.id],
      draft: { title: 'For two', text: 'Twice.' },
      sessionId: session.id
    })
    expect(links()).toEqual([
      { idea_id: session.ideaId, session_id: session.id, angle_id: chosen },
      { idea_id: session.ideaId, session_id: session.id, angle_id: null },
      { idea_id: session.ideaId, session_id: session.id, angle_id: null }
    ])
    expect((await call('studio.ideas.get', { id: session.ideaId! })).posts.map((p) => p.title)).toEqual(['On the water', 'For two'])
  })

  it("a session on a topic keeps the topic as the owner's idea when a post is made from it, or joins the idea they keep under that name", async () => {
    world = makeWorld()
    const topic = await call('studio.sessions.open', {
      productId: pid(),
      topic: 'Why people sail at dusk'
    })
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'Dusk', text: 'A post.' },
      sessionId: topic.id
    })
    const after = await call('studio.sessions.get', { id: topic.id })
    expect(after.idea).toMatchObject({
      title: 'Why people sail at dusk',
      source: 'owner',
      posts: [{ title: 'Dusk' }]
    })
    expect(links()).toEqual([{ idea_id: after.ideaId, session_id: topic.id, angle_id: null }])

    const kept = await call('studio.ideas.add', {
      productId: pid(),
      title: 'Night sailing'
    })
    const same = await call('studio.sessions.open', {
      productId: pid(),
      topic: 'night  SAILING!'
    })
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'Night', text: 'A post.' },
      sessionId: same.id
    })
    expect((await call('studio.sessions.get', { id: same.id })).ideaId).toBe(kept.id)
    expect((await call('studio.ideas.page', { productId: pid() })).counts.all).toBe(2)
  })

  it('refuses a session of another product, forgets an angle of another session, and saves the post when the session is gone', async () => {
    world = makeWorld()
    const other = world.addProduct()
    const foreign = await call('studio.sessions.open', {
      productId: other.id,
      topic: 'Theirs'
    })
    await expect(
      call('publications.create', {
        channelId: world.channel.id,
        draft: { title: 'A', text: 'B' },
        sessionId: foreign.id
      })
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'This session belongs to another product.'
    })
    await expect(
      call('publications.create', {
        channelId: world.channel.id,
        draft: { title: 'A', text: 'B' },
        sessionId: 7 as never
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })

    const mine = await opened()
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'A', text: 'B' },
      sessionId: mine.id,
      angleId: 'an-angle-of-nobody'
    })
    expect(links()).toEqual([{ idea_id: mine.ideaId, session_id: mine.id, angle_id: null }])
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'C', text: 'D' },
      sessionId: 'removed-meanwhile'
    })
    expect(links()).toHaveLength(1)
  })
})
