import { describe, expect, it } from 'vitest'
import type { PublishRequest } from '../../core/ports'
import { LoginRequiredError } from '../errors'
import { commentThing, isoAt, listing, postThing, T0, threadJson } from '../test-helpers'
import { connector, setup, replyRequest, postRequest } from './publish-fixture'

describe('Reddit: resolving unknown outcomes', () => {
  /** The send attempt started 1000 s after the fixtures' base time; anything older cannot be its result. */
  const attemptedAt = isoAt(1000)
  const reply = (over: Partial<PublishRequest> = {}): PublishRequest => replyRequest({ attemptedAt, ...over })
  const post = (over: Partial<PublishRequest> = {}): PublishRequest => postRequest({ attemptedAt, ...over })
  const mine = (over: { id?: string; parent?: string; body?: string; created?: number } = {}) =>
    commentThing({ id: over.id ?? 'zz', author: 'natal_bot', parent: over.parent ?? 't1_c1', body: over.body ?? 'Thanks for the question!', created: over.created ?? T0 + 1060 })

  it('finds an own reply that matches the request body and parent', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine({ body: 'Thanks  for the\nquestion!' })]))
    expect(await connector.findPublished(h.ctx, reply())).toEqual({ url: 'https://www.reddit.com/r/test/comments/p1/post/zz/', externalId: 't1_zz' })
  })

  it('does not match a similar text under a different parent', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine({ parent: 't1_other' })]))
    expect(await connector.findPublished(h.ctx, reply())).toBeNull()
  })

  it('never matches an older comment with identical text (a common reply like "Thanks!")', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine({ id: 'old', body: 'Thanks!', created: T0 + 60 })]))
    expect(await connector.findPublished(h.ctx, reply({ text: 'Thanks!' }))).toBeNull()
  })

  it('picks the comment created after the attempt, not an older identical one', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine({ id: 'new', created: T0 + 1100 }), mine({ id: 'old', created: T0 + 60 })]))
    expect(await connector.findPublished(h.ctx, reply())).toMatchObject({ externalId: 't1_new' })
  })

  it('tolerates a few minutes of clock skew between this computer and Reddit', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine({ created: T0 + 1000 - 120 })])) // 2 minutes "before" the local attempt time
    expect(await connector.findPublished(h.ctx, reply())).toMatchObject({ externalId: 't1_zz' })
    h.page.route('/user/natal_bot/comments.json', listing([mine({ created: T0 + 1000 - 600 })])) // 10 minutes before: too old
    expect(await connector.findPublished(h.ctx, reply())).toBeNull()
  })

  it('refuses to guess when the time of the attempt is unknown', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', listing([mine()]))
    await expect(connector.findPublished(h.ctx, replyRequest())).rejects.toThrow(/time of the send attempt/)
    await expect(connector.findPublished(h.ctx, reply({ attemptedAt: 'not a date' }))).rejects.toThrow(/time of the send attempt/)
  })

  it('finds an own post by title in this community, created after the attempt', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot', title: 'A useful birth chart tip', selftext: 'Body of the post', created: T0 + 1100 })]))
    expect(await connector.findPublished(h.ctx, post())).toMatchObject({ externalId: 't3_n1' })
    expect(await connector.findPublished(h.ctx, post({ title: 'Other title' }))).toBeNull()
  })

  it('does not match an older post with the same title, or one in another community', async () => {
    const h = setup()
    h.page.route(
      '/user/natal_bot/submitted.json',
      listing([
        postThing({ id: 'old', author: 'natal_bot', title: 'A useful birth chart tip', selftext: 'Body of the post', created: T0 + 60 }),
        postThing({ id: 'elsewhere', author: 'natal_bot', title: 'A useful birth chart tip', selftext: 'Body of the post', created: T0 + 1100, subreddit: 'other' })
      ])
    )
    expect(await connector.findPublished(h.ctx, post())).toBeNull()
  })

  it('refuses a request whose destination is not in this channel community', async () => {
    const h = setup()
    await expect(connector.findPublished(h.ctx, post({ destination: 'https://www.reddit.com/r/other/' }))).rejects.toThrow(/r\/test/)
  })

  it('throws instead of returning null when the history cannot be read, so "unreadable" is never "not published"', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', {}, 403)
    await expect(connector.findPublished(h.ctx, reply())).rejects.toThrow(/could not be read/)
  })

  it('throws a recognizable sign-in error when the history is refused because the session is signed out', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/comments.json', {}, 403)
    h.page.route('/api/me.json', { message: 'Forbidden', error: 403 }, 403)
    await expect(connector.findPublished(h.ctx, reply())).rejects.toBeInstanceOf(LoginRequiredError)
  })
})

describe('Reddit: is a published post still up (looked at again later)', () => {
  const ref = (id: string) => ({ externalId: id, url: `https://www.reddit.com/r/test/comments/${id.slice(3)}/post/` })

  it('reads a post that is up from the account\'s own posts', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot' })]))
    expect(await connector.readStanding(h.ctx, ref('t3_n1'))).toEqual({ state: 'live', note: 'The post is up on Reddit.' })
  })

  it('reads a post that Reddit removed, and says Reddit did it', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot', removedByCategory: 'reddit' })]))
    const reading = await connector.readStanding(h.ctx, ref('t3_n1'))
    expect(reading?.state).toBe('removed')
    expect(reading?.note).toMatch(/^Reddit's own filters removed it/)
  })

  it("reads what the community wrote under a post it took down, from the post's own page", async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot', removedByCategory: 'moderator' })]))
    h.page.route('/r/test/comments/n1.json', threadJson({ id: 'n1', author: 'natal_bot' }, [commentThing({ id: 'm1', postId: 'n1', author: 'AutoModerator', body: 'All posts await mod approval.' })]))
    const reading = await connector.readStanding(h.ctx, ref('t3_n1'))
    expect(reading).toMatchObject({ state: 'removed', notice: { by: 'AutoModerator', text: 'All posts await mod approval.' } })
    expect(reading?.note).toMatch(/^A moderator of r\/test or its bot took it down/)
    expect(h.page.writes).toEqual([])
  })

  it("still reports the removal when the community's words cannot be read", async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot', removedByCategory: 'moderator' })]))
    h.page.route('/r/test/comments/n1.json', {}, 500)
    expect(await connector.readStanding(h.ctx, ref('t3_n1'))).toMatchObject({ state: 'removed', notice: null })
  })

  it('cannot tell when the post is not among the newest own posts (never calls that a removal)', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'other', author: 'natal_bot' })]))
    expect(await connector.readStanding(h.ctx, ref('t3_n1'))).toBeNull()
  })

  it('fails, rather than answering, when the list cannot be read (a refusal is not a removal)', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', {}, 403)
    await expect(connector.readStanding(h.ctx, ref('t3_n1'))).rejects.toThrow()
  })

  it('changes nothing on the page: it only reads', async () => {
    const h = setup()
    h.page.route('/user/natal_bot/submitted.json', listing([postThing({ id: 'n1', author: 'natal_bot' })]))
    await connector.readStanding(h.ctx, ref('t3_n1'))
    expect(h.page.writes).toEqual([])
  })
})

describe('Reddit: the form of a post in a community (read before the owner chooses a flair)', () => {
  const flairs = [
    { type: 'text', text: 'Question - Career', mod_only: false, id: 'a' },
    { type: 'text', text: 'Question - Transits', mod_only: false, id: 'b' },
    { type: 'text', text: 'Mod announcement', mod_only: true, id: 'c' }
  ]

  it('reads the flairs the community offers to everyone, and that it requires one', async () => {
    const h = setup()
    h.page.route('/r/test/api/link_flair_v2.json', flairs)
    h.page.route('/api/v1/test/post_requirements.json', { is_flair_required: true })
    expect(await connector.readPostForm(h.ctx)).toEqual({ flairs: ['Question - Career', 'Question - Transits'], flairRequired: true })
  })

  it('does not require a flair when the community does not say, and reads the list all the same', async () => {
    const h = setup()
    h.page.route('/r/test/api/link_flair_v2.json', flairs)
    h.page.route('/api/v1/test/post_requirements.json', {}, 403)
    expect(await connector.readPostForm(h.ctx)).toEqual({ flairs: ['Question - Career', 'Question - Transits'], flairRequired: false })
  })

  it('fails, rather than answering, when the list cannot be read (an empty form is not a refusal)', async () => {
    const h = setup()
    h.page.route('/r/test/api/link_flair_v2.json', {}, 403)
    await expect(connector.readPostForm(h.ctx)).rejects.toThrow()
  })

  it('changes nothing on the page: it only reads', async () => {
    const h = setup()
    h.page.route('/r/test/api/link_flair_v2.json', flairs)
    h.page.route('/api/v1/test/post_requirements.json', { is_flair_required: false })
    await connector.readPostForm(h.ctx)
    expect(h.page.writes).toEqual([])
  })
})
