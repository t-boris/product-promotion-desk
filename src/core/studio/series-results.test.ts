// What an idea of the Studio shows of its posts: where each stands, the numbers of the sent ones, the order by results, and what the AI is told.

import { afterEach, describe, expect, it } from 'vitest'
import type { SendingService } from '../services'
import { knowledgeSection, studioKnowledge } from './knowledge'
import { call, closeStage, pid, stage, world } from './series-fixture'

afterEach(closeStage)

describe('an idea, its posts and their numbers', () => {
  /** A post of the idea made, approved and sent by the owner, with the numbers its site showed. */
  async function sent(ideaId: string, title: string, numbers: { likes: number | null; comments: number | null; views: number | null }, from: { sessionId?: string; angleId?: string } = {}): Promise<string> {
    const { opportunity } = await call('publications.create', { channelId: world.channel.id, draft: { title, text: 'A post of my own.' }, ideaId, ...from })
    await call('opportunities.approve', { id: opportunity.id })
    const action = await (world.core.services.sending as SendingService).send(opportunity.id)
    world.core.db.prepare('UPDATE send_actions SET likes = ?, comments = ?, views = ?, numbers_read_at = ? WHERE id = ?').run(numbers.likes, numbers.comments, numbers.views, world.clock.now().toISOString(), action.id)
    return opportunity.id
  }

  it('shows where each post stands, the latest numbers of the sent ones, and one summary of what they brought', async () => {
    const s = await stage()
    const ideaId = s.session.ideaId as string
    const first = await sent(ideaId, 'The route, sent', { likes: 20, comments: 3, views: null }, { sessionId: s.session.id, angleId: s.angles[0]!.id })
    const second = await sent(ideaId, 'The ring, sent', { likes: 11, comments: 1, views: null })
    const unread = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Approved, waiting', text: 'A post.' }, ideaId })
    await call('opportunities.approve', { id: unread.opportunity.id })
    const at = new Date(world.clock.now().getTime() + 86_400_000).toISOString()
    await call('publications.schedule', { id: unread.opportunity.id, at })
    await call('publications.create', { channelId: world.channel.id, draft: { title: 'A draft', text: 'A post.' }, ideaId })

    const idea = await call('studio.ideas.get', { id: ideaId })
    expect(idea.posts.map((p) => [p.title, p.versions.length])).toEqual([
      ['The route, sent', 1],
      ['The ring, sent', 1],
      ['Approved, waiting', 1],
      ['A draft', 1]
    ])
    expect(idea.posts[0]!.versions[0]).toMatchObject({ opportunityId: first, channel: world.channel.target, angle: 'The route', state: 'confirmed', numbers: { likes: 20, comments: 3, views: null } })
    expect(idea.posts[0]!.versions[0]!.sentAt).not.toBeNull()
    expect(idea.posts[1]!.versions[0]).toMatchObject({ opportunityId: second, angle: null, numbers: { likes: 11, comments: 1, views: null } })
    expect(idea.posts[2]!.versions[0]).toMatchObject({ state: 'ready', scheduledAt: at, sentAt: null, numbers: null })
    expect(idea.posts[3]!.versions[0]).toMatchObject({ state: 'draft', scheduledAt: null, numbers: null })
    expect(idea.results).toEqual({ sent: 2, likes: 31, comments: 4, views: null })

    // A sent post whose numbers were never read has none yet, and still counts as sent.
    const quiet = await call('studio.ideas.add', { productId: pid(), title: 'Quiet' })
    const { opportunity } = await call('publications.create', { channelId: world.channel.id, draft: { title: 'No numbers', text: 'A post.' }, ideaId: quiet.id })
    await call('opportunities.approve', { id: opportunity.id })
    await (world.core.services.sending as SendingService).send(opportunity.id)
    const read = await call('studio.ideas.get', { id: quiet.id })
    expect(read.posts[0]!.versions[0]).toMatchObject({ state: 'confirmed', numbers: null })
    expect(read.results).toEqual({ sent: 1, likes: null, comments: null, views: null })
  })

  it('orders the board by results: the most likes and comments first, then views, and the ideas with no sent post last', async () => {
    const s = await stage()
    const add = async (title: string): Promise<string> => (await call('studio.ideas.add', { productId: pid(), title })).id
    const [small, big, seen, none] = [await add('Small'), await add('Big'), await add('Seen'), await add('Never sent')]
    await sent(small, 'S', { likes: 2, comments: 0, views: 900 })
    await sent(big, 'B1', { likes: 20, comments: 5, views: null })
    await sent(big, 'B2', { likes: 4, comments: 0, views: null })
    await sent(seen, 'V', { likes: 2, comments: 0, views: 5000 })
    await call('publications.create', { channelId: world.channel.id, draft: { title: 'Only a draft', text: 'A post.' }, ideaId: none })

    const page = await call('studio.ideas.page', { productId: pid(), sort: 'results' })
    expect(page.ideas.map((idea) => idea.title)).toEqual(['Big', 'Seen', 'Small', 'Never sent', s.session.title])
    // The Used chip is what it was: every idea a post was made from, sent or not.
    expect((await call('studio.ideas.page', { productId: pid(), status: 'used', sort: 'results' })).ideas.map((idea) => idea.title)).toEqual(['Big', 'Seen', 'Small', 'Never sent'])
    expect(page.counts.used).toBe(4)
  })

  it('tells the AI which idea and which angle the best posts grew from, when known', async () => {
    const s = await stage()
    await sent(s.session.ideaId as string, 'The route, sent', { likes: 20, comments: 3, views: null }, { sessionId: s.session.id, angleId: s.angles[0]!.id })
    await sent(s.session.ideaId as string, 'Idea alone', { likes: 9, comments: 0, views: null })
    const { opportunity } = await call('publications.create', { channelId: world.channel.id, draft: { title: 'No idea', text: 'A post of my own.' } })
    await call('opportunities.approve', { id: opportunity.id })
    const action = await (world.core.services.sending as SendingService).send(opportunity.id)
    world.core.db.prepare('UPDATE send_actions SET likes = 1, numbers_read_at = ? WHERE id = ?').run(world.clock.now().toISOString(), action.id)

    const k = studioKnowledge(world.core, pid())
    expect(k.bestPosts).toEqual([
      { title: 'The route, sent', channel: world.channel.target, idea: 'A proposal on a yacht', angle: 'The route', likes: 20, comments: 3, views: null },
      { title: 'Idea alone', channel: world.channel.target, idea: 'A proposal on a yacht', likes: 9, comments: 0, views: null },
      { title: 'No idea', channel: world.channel.target, likes: 1, comments: null, views: null }
    ])
    const section = knowledgeSection(k)
    expect(section).toContain(`- The route, sent | ${world.channel.target} | likes or points 20, comments 3, views not shown | from the idea: A proposal on a yacht | angle: The route`)
    expect(section).toContain(`- Idea alone | ${world.channel.target} | likes or points 9, comments 0, views not shown | from the idea: A proposal on a yacht\n`)
    expect(section).toContain(`- No idea | ${world.channel.target} | likes or points 1, comments not shown, views not shown\n`)
  })
})
