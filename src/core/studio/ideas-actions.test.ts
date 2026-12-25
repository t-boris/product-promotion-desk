// The owner's own actions on ideas, the page of the list, and the link a post keeps to its idea.

import { afterEach, describe, expect, it } from 'vitest'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { SCORES, answer, idea, ideaCalls } from './ideas-fixture'

let world: World
afterEach(async () => closeWorld(world))
const { pid, call, titles } = ideaCalls(() => world)

describe("the owner's own actions on ideas", () => {
  it('adds, edits, stars, rejects, brings back and removes an idea', async () => {
    world = makeWorld()
    const events: string[] = []
    world.core.events.subscribe((event) => {
      if (event.type === 'changed') events.push(event.scope)
    })
    const added = await call('studio.ideas.add', {
      productId: pid(),
      title: '  NYE   for two ',
      detail: 'A table,\n\na view.'
    })
    expect(added).toMatchObject({
      title: 'NYE for two',
      detail: 'A table, a view.',
      source: 'owner',
      sourceNote: '',
      scores: null,
      platforms: [],
      status: 'new'
    })
    expect(events).toEqual(['studio'])

    await expect(call('studio.ideas.add', { productId: pid(), title: 'nye for TWO!' })).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'You already keep an idea with this title.'
    })
    await expect(call('studio.ideas.add', { productId: pid(), title: ' ' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.ideas.add', { productId: pid(), title: 'x'.repeat(121) })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(
      call('studio.ideas.add', {
        productId: pid(),
        title: 'Long',
        detail: 'x'.repeat(801)
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(
      call('studio.ideas.add', {
        productId: pid(),
        title: 'Not mine',
        source: 'ai' as never
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })

    let now = await call('studio.ideas.update', {
      id: added.id,
      status: 'starred'
    })
    expect(now.status).toBe('starred')
    now = await call('studio.ideas.update', {
      id: added.id,
      title: 'New Year for two',
      detail: ''
    })
    expect(now).toMatchObject({
      title: 'New Year for two',
      detail: '',
      status: 'starred'
    })
    const second = await call('studio.ideas.add', {
      productId: pid(),
      title: 'Second'
    })
    await expect(call('studio.ideas.update', { id: second.id, title: 'new year for two' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(call('studio.ideas.update', { id: second.id, status: 'used' as never })).rejects.toMatchObject({ code: 'invalid_input' })

    await call('studio.ideas.update', { id: second.id, status: 'rejected' })
    expect(await titles()).toEqual(['New Year for two'])
    expect(await titles('rejected')).toEqual(['Second'])
    // A rejected title is free again for the owner.
    await call('studio.ideas.add', { productId: pid(), title: 'Second' })
    // ...so the rejected one comes back only under another title.
    await expect(call('studio.ideas.update', { id: second.id, status: 'new' })).rejects.toMatchObject({ code: 'invalid_input' })
    await call('studio.ideas.update', {
      id: second.id,
      status: 'new',
      title: 'Second, again'
    })
    expect((await titles('new')).sort()).toEqual(['Second', 'Second, again'])

    expect(await call('studio.ideas.remove', { id: added.id })).toEqual({
      removed: true
    })
    await expect(call('studio.ideas.get', { id: added.id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(call('studio.ideas.remove', { id: added.id })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('lists a page at a time, searched in any script, narrowed by what the owner said, ordered by a score, each chip counted', async () => {
    world = makeWorld()
    const other = world.addProduct()
    await call('studio.ideas.add', {
      productId: other.id,
      title: 'Another product'
    })
    world.engine.on(
      'studio.ideas',
      answer(
        idea('Low appeal', {
          scores: {
            ...SCORES,
            appeal: { value: 3, reason: 'Few care.' },
            honesty: { value: 10, reason: 'All approved.' }
          }
        }),
        idea('High appeal', {
          scores: {
            ...SCORES,
            appeal: { value: 9, reason: 'Many care.' },
            honesty: { value: 5, reason: 'Half approved.' }
          }
        })
      )
    )
    await call('studio.ideas.suggest', { productId: pid() })
    world.clock.advance(1000)
    const mine = await call('studio.ideas.add', {
      productId: pid(),
      title: 'Предложение на яхте',
      detail: 'Вечер на воде',
      sourceNote: 'A note'
    })
    world.clock.advance(1000)
    const gone = await call('studio.ideas.add', {
      productId: pid(),
      title: 'Rejected one'
    })
    await call('studio.ideas.update', { id: gone.id, status: 'rejected' })
    await call('studio.ideas.update', { id: mine.id, status: 'starred' })

    expect(await titles()).toEqual(['Предложение на яхте', 'High appeal', 'Low appeal'])
    // An idea nothing scored stands after the scored ones.
    expect(await titles('all', 'appeal')).toEqual(['High appeal', 'Low appeal', 'Предложение на яхте'])
    expect(await titles('all', 'honesty')).toEqual(['Low appeal', 'High appeal', 'Предложение на яхте'])
    expect(await titles('starred')).toEqual(['Предложение на яхте'])
    expect(await titles('new')).toEqual(['High appeal', 'Low appeal'])

    let page = await call('studio.ideas.page', {
      productId: pid(),
      query: '  ЯХТЕ '
    })
    expect(page).toMatchObject({
      total: 1,
      counts: { new: 0, starred: 1, used: 0, rejected: 0, all: 1 }
    })
    expect((await call('studio.ideas.page', { productId: pid(), query: 'вечер' })).total).toBe(1)
    expect((await call('studio.ideas.page', { productId: pid(), query: 'a note' })).total).toBe(1)
    expect((await call('studio.ideas.page', { productId: pid(), query: '100%' })).total).toBe(0)

    page = await call('studio.ideas.page', {
      productId: pid(),
      offset: 1,
      limit: 1
    })
    expect(page.total).toBe(3)
    expect(page.ideas.map((i) => i.title)).toEqual(['High appeal'])
    expect(page.counts).toEqual({
      new: 2,
      starred: 1,
      used: 0,
      rejected: 1,
      all: 3
    })
    await expect(call('studio.ideas.page', { productId: 'nope' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('a post remembers its idea', () => {
  it('links the post saved from an idea, counts a post for several channels once, and forgets a deleted post', async () => {
    world = makeWorld()
    const second = world.addChannel({ target: 'r/second' })
    const one = await call('studio.ideas.add', {
      productId: pid(),
      title: 'Proposal on a yacht'
    })
    const { opportunity } = await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'An evening on the water', text: 'A post of my own.' },
      ideaId: one.id
    })
    const group = await call('postGroups.create', {
      productId: pid(),
      channelIds: [world.channel.id, second.id],
      draft: { title: 'For two channels', text: 'The same post, twice.' },
      ideaId: one.id
    })
    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'No idea', text: 'Just a post.' }
    })

    let kept = await call('studio.ideas.get', { id: one.id })
    expect(kept.posts).toMatchObject([
      { opportunityId: opportunity.id, title: 'An evening on the water', versions: [{ opportunityId: opportunity.id, channel: world.channel.target, state: 'draft', scheduledAt: null, sentAt: null, numbers: null, angle: null }] },
      {
        opportunityId: group.versions[0]!.card.opportunity.id,
        title: 'For two channels',
        // A post for several channels is one post of the idea, with a line for each channel.
        versions: [{ channel: world.channel.target }, { channel: second.target }]
      }
    ])
    expect(kept.posts).toHaveLength(2)
    expect(kept.results).toBeNull()
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM studio_idea_posts').get()).toEqual({ n: 3 })
    expect(await titles('used')).toEqual(['Proposal on a yacht'])
    expect((await call('studio.ideas.page', { productId: pid() })).counts.used).toBe(1)

    await call('opportunities.reject', {
      id: opportunity.id,
      reason: 'Deleted.'
    })
    await call('postGroups.remove', { id: group.group.id })
    kept = await call('studio.ideas.get', { id: one.id })
    expect(kept.posts).toEqual([])
    expect(await titles('used')).toEqual([])
  })

  it('refuses an idea of another product before anything is saved, and saves the post when its idea is gone', async () => {
    world = makeWorld()
    const other = world.addProduct()
    const foreign = await call('studio.ideas.add', {
      productId: other.id,
      title: 'Theirs'
    })
    const posts = (): number => (world.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get() as { n: number }).n
    await expect(
      call('publications.create', {
        channelId: world.channel.id,
        draft: { title: 'A', text: 'B' },
        ideaId: foreign.id
      })
    ).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'This idea belongs to another product.'
    })
    const second = world.addChannel({ target: 'r/second' })
    await expect(
      call('postGroups.create', {
        productId: pid(),
        channelIds: [world.channel.id, second.id],
        draft: { title: 'A', text: 'B' },
        ideaId: foreign.id
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(
      call('publications.create', {
        channelId: world.channel.id,
        draft: { title: 'A', text: 'B' },
        ideaId: 7 as never
      })
    ).rejects.toMatchObject({ code: 'invalid_input' })
    expect(posts()).toBe(0)

    await call('publications.create', {
      channelId: world.channel.id,
      draft: { title: 'A', text: 'B' },
      ideaId: 'removed-meanwhile'
    })
    expect(posts()).toBe(1)
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM studio_idea_posts').get()).toEqual({ n: 0 })
  })
})
