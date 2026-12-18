import { describe, expect, it } from 'vitest'
import { makeTestCore } from '../../core/testing/fakes'
import { CaptchaRequiredError, LoginRequiredError } from '../errors'
import { aboutJson, commentThing, listing, moreStub, postThing, routeHealthyReddit, seedChannel, threadJson } from '../test-helpers'
import { RedditConnector } from './connector'

const connector = new RedditConnector({ sleep: async () => undefined, pacingMs: 0 })

function setup() {
  const t = makeTestCore({ connectors: [connector] })
  const seeded = seedChannel(t)
  routeHealthyReddit(seeded.page)
  return { ...t, ...seeded }
}

describe('Reddit login check', () => {
  it('returns the confirmed username when signed in', async () => {
    const { ctx } = setup()
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: true, identity: 'natal_bot', captcha: false })
  })

  it('returns logged out without an identity when the session expired', async () => {
    const { ctx, page } = setup()
    page.route('/api/me.json', { message: 'Forbidden', error: 403 }, 403)
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: false, identity: null, captcha: false })
  })

  it('detects a CAPTCHA and does not report the account as logged in', async () => {
    const { ctx, page } = setup()
    page.gate = { captcha: true, blocked: false, title: 'Prove your humanity' }
    const state = await connector.checkLogin(ctx)
    expect(state.captcha).toBe(true)
    expect(state.loggedIn).toBe(false)
  })
})

describe('Reddit activity collection', () => {
  it('maps listings and comment trees to discussions, newest first, with parent ids', async () => {
    const { ctx } = setup()
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions.map((d) => d.externalId)).toEqual(['t3_p1', 't3_p2'])
    const first = batch.discussions[0]
    expect(first).toMatchObject({ title: 'Thread one', author: 'someone', url: 'https://www.reddit.com/r/test/comments/p1/post/' })
    expect(first.comments.map((c) => [c.externalId, c.parentExternalId])).toEqual([
      ['t1_c1', 't3_p1'],
      ['t1_c2', 't1_c1']
    ])
    expect(batch.discussions[1].comments).toEqual([])
    expect(batch.fetchedAt).toBe(ctx.clock.now().toISOString())
  })

  it('does not request the comment tree of threads that have no comments', async () => {
    const { ctx, page } = setup()
    await connector.fetchActivity(ctx, { limit: 10 })
    expect(page.fetched.some((p) => p.includes('/comments/p2.json'))).toBe(false)
  })

  it('reads the comment tree when the listing does not state a comment count', async () => {
    const { ctx, page } = setup()
    const post = postThing({ id: 'unknown' }) as { data: Record<string, unknown> }
    delete post.data.num_comments
    page.route('/r/test/new.json', listing([post]))
    page.route('/r/test/comments/unknown.json', threadJson({ id: 'unknown', numComments: 1 }, [
      commentThing({ id: 'c1', postId: 'unknown' })
    ]))
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions[0]?.comments.map((comment) => comment.externalId)).toEqual(['t1_c1'])
  })

  it('uses explicit deletion from the current thread read even when the listing was stale', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/new.json', listing([postThing({ id: 'gone', numComments: 1 })]))
    page.route('/r/test/comments/gone.json', threadJson({ id: 'gone', selftext: '[deleted]', numComments: 1 }, [
      commentThing({ id: 'c1', postId: 'gone' })
    ]))
    expect(await connector.fetchActivity(ctx, { limit: 10 })).toMatchObject({ discussions: [], removedDiscussionIds: ['t3_gone'] })
    const removed: string[] = []
    expect(await connector.fetchThread(ctx, 't3_gone', (id) => { removed.push(id) })).toBeNull()
    expect(removed).toEqual(['t3_gone'])
  })

  it('skips removed posts', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/new.json', listing([postThing({ id: 'p1', numComments: 2 }), postThing({ id: 'gone', removedByCategory: 'moderator' })]))
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions.map((d) => d.externalId)).toEqual(['t3_p1'])
    expect(batch.removedDiscussionIds).toEqual(['t3_gone'])
  })

  it('expands "load more" stubs and does not duplicate comments', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 3 }, [commentThing({ id: 'c1' }), moreStub(['x1', 'c1'])]))
    page.route('/api/morechildren.json', { json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't3_p1' }), commentThing({ id: 'c1' })] } } })
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions[0].comments.map((c) => c.externalId).sort()).toEqual(['t1_c1', 't1_x1'])
  })

  it('honors a newer version or explicit deletion of a previously delivered comment during bounded expansion', async () => {
    const strict = { requireCompleteComments: true }
    const { ctx, page } = setup()
    page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 2 }, [
      commentThing({ id: 'c1', body: 'Original' }), moreStub(['x1'])
    ]))
    page.route('/api/morechildren.json', { json: { errors: [], data: { things: [
      commentThing({ id: 'x1' }), commentThing({ id: 'c1', body: 'Edited' })
    ] } } })
    expect((await connector.fetchThread(ctx, 't3_p1', undefined, strict))?.comments.find((c) => c.externalId === 't1_c1')?.body).toBe('Edited')
    // The ordinary read keeps the comment as it came first, as it always did.
    expect((await connector.fetchThread(ctx, 't3_p1'))?.comments.find((c) => c.externalId === 't1_c1')?.body).toBe('Original')
    page.route('/api/morechildren.json', { json: { errors: [], data: { things: [
      commentThing({ id: 'x1' }), commentThing({ id: 'c1', author: '[deleted]', body: '[deleted]' })
    ] } } })
    expect(await connector.fetchThread(ctx, 't3_p1', undefined, strict)).toMatchObject({ comments: [{ externalId: 't1_x1' }], removedCommentIds: ['t1_c1'] })
  })

  describe('threads that could not be read completely', () => {
    const manyIds = Array.from({ length: 350 }, (_, i) => `x${i}`) // 4 calls of 100 needed, only 3 are made

    it('flags the discussion when "load more" stubs are left over after the call budget', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 351 }, [commentThing({ id: 'c1' }), moreStub(manyIds)]))
      page.route('/api/morechildren.json', { json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't1_c1' })] } } })
      const batch = await connector.fetchActivity(ctx, { limit: 10 })
      expect(batch.discussions[0].incomplete).toBe(true)
      expect(page.fetched.filter((p) => p.includes('/api/morechildren.json'))).toHaveLength(3)
      expect((await connector.fetchThread(ctx, 't3_p1'))?.incomplete).toBe(true)
    })

    it('flags the discussion when expanding a stub fails, instead of forgetting the ids that were not read', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 3 }, [commentThing({ id: 'c1' }), moreStub(['x1', 'x2'])]))
      page.route('/api/morechildren.json', {}, 500)
      const batch = await connector.fetchActivity(ctx, { limit: 10 })
      expect(batch.discussions[0].incomplete).toBe(true)
      expect(batch.discussions[0].comments.map((c) => c.externalId)).toEqual(['t1_c1'])
    })

    it('flags the discussion when a continue-this-thread stub hides deeper comments', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 5 }, [commentThing({ id: 'c1', replies: [moreStub(['_'])] })]))
      expect((await connector.fetchThread(ctx, 't3_p1'))?.incomplete).toBe(true)
    })

    it('does not flag a thread that was read completely', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 2 }, [commentThing({ id: 'c1' }), moreStub(['x1'])]))
      page.route('/api/morechildren.json', { json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't3_p1' })] } } })
      const batch = await connector.fetchActivity(ctx, { limit: 10 })
      expect(batch.discussions[0].incomplete).toBeUndefined()
      expect(batch.discussions[0].comments).toHaveLength(2)
    })

    it('treats a contradictory comment count as partial only for research reads that need complete evidence', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 2 }, []))
      expect(await connector.fetchThread(ctx, 't3_p1', undefined, { requireCompleteComments: true })).toMatchObject({ comments: [], incomplete: true })
      expect((await connector.fetchThread(ctx, 't3_p1'))?.incomplete).toBeUndefined()
      expect((await connector.fetchActivity(ctx, { limit: 10 })).discussions[0]?.incomplete).toBeUndefined()
    })
  })

  // R58, R117, R118: what the ordinary pipeline gets from a thread is what origin/main gave it. The expectations of the ordinary reads below were
  // taken from origin/main's connector run against the same scripted pages.
  describe('ordinary reads are unchanged by what research needs', () => {
    const strict = { requireCompleteComments: true }
    const more = (page: { fetched: string[] }) => page.fetched.filter((path) => path.includes('/api/morechildren.json'))

    it('asks once for a stub whose answer leaves an id out and does not call the thread partial', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 3 }, [commentThing({ id: 'c1' }), moreStub(['x1', 'x2'])]))
      page.route('/api/morechildren.json', { json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't3_p1' })] } } })

      const single = await connector.fetchThread(ctx, 't3_p1')
      expect(single?.incomplete).toBeUndefined()
      expect(single?.comments.map((c) => c.externalId)).toEqual(['t1_c1', 't1_x1'])
      expect(more(page)).toEqual(['/api/morechildren.json?api_type=json&raw_json=1&link_id=t3_p1&children=x1,x2'])

      page.fetched.length = 0
      const batch = await connector.fetchActivity(ctx, { limit: 10 })
      expect(batch.discussions[0].incomplete).toBeUndefined()
      expect(batch.discussions[0].comments.map((c) => c.externalId)).toEqual(['t1_c1', 't1_x1'])
      expect(more(page)).toHaveLength(1)

      // Only the reader that asks for complete evidence retries the omitted id and reports it unread.
      page.fetched.length = 0
      expect((await connector.fetchThread(ctx, 't3_p1', undefined, strict))?.incomplete).toBe(true)
      expect(more(page)).toEqual([
        '/api/morechildren.json?api_type=json&raw_json=1&link_id=t3_p1&children=x1,x2',
        '/api/morechildren.json?api_type=json&raw_json=1&link_id=t3_p1&children=x2',
        '/api/morechildren.json?api_type=json&raw_json=1&link_id=t3_p1&children=x2'
      ])
    })

    it('asks for every id of a stub, also one the tree already delivered', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 2 }, [commentThing({ id: 'c1' }), moreStub(['c1', 'x1'])]))
      page.route('/api/morechildren.json', { json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't3_p1' })] } } })
      await connector.fetchThread(ctx, 't3_p1')
      expect(more(page)).toEqual(['/api/morechildren.json?api_type=json&raw_json=1&link_id=t3_p1&children=c1,x1'])
    })

    it('does not call a thread partial because the reported comment count is above the comments delivered', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 3 }, [commentThing({ id: 'c1' }), commentThing({ id: 'c2' })]))
      expect((await connector.fetchThread(ctx, 't3_p1'))?.incomplete).toBeUndefined()
      expect((await connector.fetchActivity(ctx, { limit: 10 })).discussions[0].incomplete).toBeUndefined()
      expect((await connector.fetchThread(ctx, 't3_p1', undefined, strict))?.incomplete).toBe(true)
    })

    it('leaves out what it cannot map without calling the thread partial, and leaves out the message of a deleted account', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 4 }, [
        commentThing({ id: 'c1' }), null, { kind: 't9', data: {} }, { kind: 't1', data: {} },
        commentThing({ id: 'gone', author: '[deleted]', body: 'The text is still there.' }), moreStub(['x1', '_'])
      ]))
      page.route('/api/morechildren.json', { json: { errors: ['noise'], data: { things: [commentThing({ id: 'x1', parent: 't3_p1' })] } } })
      const ordinary = await connector.fetchThread(ctx, 't3_p1')
      expect(ordinary?.incomplete).toBeUndefined()
      expect(ordinary?.comments.map((c) => c.externalId)).toEqual(['t1_c1', 't1_x1'])
      expect(ordinary?.removedCommentIds).toBeUndefined()
      const batch = await connector.fetchActivity(ctx, { limit: 10 })
      expect(batch.discussions[0].incomplete).toBeUndefined()
      expect(batch.discussions[0].comments.map((c) => c.externalId)).toEqual(['t1_c1', 't1_x1'])

      const research = await connector.fetchThread(ctx, 't3_p1', undefined, strict)
      expect(research?.incomplete).toBe(true)
      expect(research?.comments.map((c) => c.externalId)).toEqual(['t1_c1', 't1_gone', 't1_x1'])
    })

    it('never reads a comment directly', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 5 }, [commentThing({ id: 'c1', replies: [moreStub(['_'])] })]))
      expect((await connector.fetchThread(ctx, 't3_p1', undefined, { knownCommentIds: ['t1_c9'] }))?.incomplete).toBe(true)
      expect(page.fetched.filter((path) => path.startsWith('/api/info.json'))).toEqual([])
    })
  })

  // R119: a message the research reader already knows is confirmed by a direct read when the thread cannot be read whole.
  describe('known comments of a thread that cannot be read whole', () => {
    const post = { id: 'p1', numComments: 3 }

    it('reads each known comment the partial read left out: a live one is delivered, a deleted one is named as removed, an unanswered one stays unknown', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson(post, [commentThing({ id: 'c2' })]))
      page.route('/api/info.json', listing([
        commentThing({ id: 'c1', author: '[deleted]', body: '[deleted]' }),
        commentThing({ id: 'c3', body: 'Still here, edited.' }),
        commentThing({ id: 'c5', body: 'A comment of another post.', postId: 'other' })
      ]))
      const read = await connector.fetchThread(ctx, 't3_p1', undefined, { requireCompleteComments: true, knownCommentIds: ['t1_c1', 't1_c2', 't1_c3', 't1_c4', 't1_c5', 'not an id'] })
      expect(read?.incomplete).toBe(true)
      expect(read?.comments.map((c) => [c.externalId, c.body])).toEqual([['t1_c2', expect.any(String)], ['t1_c3', 'Still here, edited.']])
      expect(read?.removedCommentIds).toEqual(['t1_c1'])
      expect(page.fetched.filter((path) => path.startsWith('/api/info.json'))).toEqual(['/api/info.json?id=t1_c1,t1_c3,t1_c4,t1_c5&raw_json=1'])
      expect(page.writes).toEqual([])
    })

    it('makes no direct read when the thread was read whole, and keeps the partial read when the direct read fails', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/comments/p1.json', threadJson({ id: 'p1', numComments: 1 }, [commentThing({ id: 'c2' })]))
      const whole = await connector.fetchThread(ctx, 't3_p1', undefined, { requireCompleteComments: true, knownCommentIds: ['t1_c1'] })
      expect(whole?.incomplete).toBeUndefined()
      expect(page.fetched.filter((path) => path.startsWith('/api/info.json'))).toEqual([])

      page.route('/r/test/comments/p1.json', threadJson(post, [commentThing({ id: 'c2' })]))
      page.route('/api/info.json', {}, 500)
      const partial = await connector.fetchThread(ctx, 't3_p1', undefined, { requireCompleteComments: true, knownCommentIds: ['t1_c1'] })
      expect(partial).toMatchObject({ incomplete: true, comments: [{ externalId: 't1_c2' }] })
      expect(partial?.removedCommentIds).toBeUndefined()
    })
  })

  it('fails the whole batch when a thread cannot be read, so a baseline is never built from partial data', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/comments/p1.json', {}, 500)
    await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toThrow(/Could not read comments of t3_p1/)
  })

  it('fails with a readable reason when the listing is not accessible', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/new.json', {}, 429)
    await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toThrow(/rate limited/)
  })

  it('reports malformed community posts as a failure or a partial research listing with valid posts preserved', async () => {
    const { ctx, page } = setup()
    const partial: unknown[] = []
    const options = { since: new Date(0).toISOString(), max: 10, onPartial: (error: unknown) => partial.push(error) }
    page.route('/r/test/new.json', listing([{ kind: 't3', data: {} }, null]))
    await expect(connector.listPosts(ctx, options)).rejects.toThrow('unreadable posts')
    page.route('/r/test/new.json', listing([postThing({ id: 'live' }), null]))
    expect((await connector.listPosts(ctx, options)).map((post) => post.externalId)).toEqual(['t3_live'])
    expect(partial).toHaveLength(1)
  })

  it('reads a single thread, returns null for a vanished or removed one', async () => {
    const { ctx, page } = setup()
    expect((await connector.fetchThread(ctx, 't3_p1'))?.comments).toHaveLength(2)
    page.route('/r/test/comments/gone.json', {}, 404)
    const removed: string[] = []
    const observe = (id: string) => { removed.push(id) }
    expect(await connector.fetchThread(ctx, 't3_gone', observe)).toBeNull()
    expect(removed).toEqual([])
    page.route('/r/test/comments/rm.json', threadJson({ id: 'rm', removedByCategory: 'moderator' }, []))
    expect(await connector.fetchThread(ctx, 't3_rm', observe)).toBeNull()
    page.route('/r/test/new.json', listing([postThing({ id: 'deleted', selftext: '[deleted]' }), postThing({ id: 'live' })]))
    const posts = await connector.listPosts(ctx, { since: new Date(0).toISOString(), max: 10, onRemoved: observe })
    expect(posts.map((post) => post.externalId)).toEqual(['t3_live'])
    expect(removed).toEqual(['t3_rm', 't3_deleted'])
  })

  describe('refusals caused by the session', () => {
    it('raises a recognizable sign-in error when Reddit refuses the listing and the account is signed out', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/new.json', { reason: 'private', error: 403 }, 403)
      page.route('/api/me.json', { message: 'Forbidden', error: 403 }, 403)
      await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toBeInstanceOf(LoginRequiredError)
    })

    it('raises a recognizable CAPTCHA error when the refusal comes with a human check', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/new.json', {}, 403)
      page.gate = { captcha: true, blocked: false, title: 'Prove your humanity' }
      await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toBeInstanceOf(CaptchaRequiredError)
    })

    it('keeps a plain error when the account is signed in (e.g. a private community it was not invited to)', async () => {
      const { ctx, page } = setup()
      page.route('/r/test/new.json', { reason: 'private', error: 403 }, 403)
      const error = await connector.fetchActivity(ctx, { limit: 10 }).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(Error)
      expect(error).not.toBeInstanceOf(LoginRequiredError)
      expect((error as Error).message).toMatch(/access denied \(private\)/)
    })

    it('applies the same classification to a single thread and to its comments', async () => {
      const { ctx, page } = setup()
      page.route('/api/me.json', { message: 'Forbidden', error: 403 }, 403)
      page.route('/r/test/comments/p1.json', {}, 403)
      await expect(connector.fetchThread(ctx, 't3_p1')).rejects.toBeInstanceOf(LoginRequiredError)
      await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toBeInstanceOf(LoginRequiredError)
    })
  })

  it('refuses to read while the user holds the browser', async () => {
    const { ctx } = setup()
    ctx.session.takeControl()
    await expect(connector.fetchActivity(ctx, { limit: 5 })).rejects.toThrow(/taken control/)
  })
})

describe('Reddit metrics', () => {
  it('returns real values and keeps hidden metrics unavailable instead of zero', async () => {
    const { ctx, page } = setup()
    page.route('/r/test/about.json', aboutJson({ subscribers: null, accounts_active: null }))
    page.route('/user/natal_bot/submitted.json', listing([])) // a genuine zero: nothing posted yet
    const readings = await connector.fetchMetrics(ctx)
    const get = (key: string) => readings.find((r) => r.key === key)
    expect(get('subscribers')).toMatchObject({ value: null, available: false })
    expect(get('active_users')).toMatchObject({ value: null, available: false })
    expect(get('own_posts')).toMatchObject({ value: 0, available: true })
    expect(get('own_post_score')).toMatchObject({ value: 0, available: true })
  })

  it('counts the account activity in this community only', async () => {
    const { ctx, page } = setup()
    page.route(
      '/user/natal_bot/submitted.json',
      listing([postThing({ id: 'a', author: 'natal_bot', score: 7, numComments: 3 }), postThing({ id: 'b', author: 'natal_bot', score: 5, numComments: 1 }), postThing({ id: 'other', subreddit: 'elsewhere', score: 99 })])
    )
    const readings = await connector.fetchMetrics(ctx)
    const get = (key: string) => readings.find((r) => r.key === key)
    expect(get('subscribers')).toMatchObject({ value: 1234, available: true })
    expect(get('own_posts')?.value).toBe(2)
    expect(get('own_post_score')?.value).toBe(12)
    expect(get('own_post_comments')?.value).toBe(4)
  })

  it('reports own-activity metrics as unavailable (not 0) when the history cannot be read', async () => {
    const { ctx, page } = setup()
    page.route('/user/natal_bot/submitted.json', {}, 403)
    page.route('/user/natal_bot/comments.json', {}, 403)
    const readings = await connector.fetchMetrics(ctx)
    for (const key of ['own_posts', 'own_post_score', 'own_post_comments', 'own_comments', 'own_comment_score']) {
      expect(readings.find((r) => r.key === key)).toMatchObject({ value: null, available: false })
    }
  })

  it('treats a score Reddit hides as unavailable instead of under-reporting the sum', async () => {
    const { ctx, page } = setup()
    const hidden = postThing({ id: 'h', author: 'natal_bot' }) as { data: Record<string, unknown> }
    hidden.data.score = null
    page.route('/user/natal_bot/submitted.json', listing([hidden, postThing({ id: 'v', author: 'natal_bot', score: 3 })]))
    const readings = await connector.fetchMetrics(ctx)
    expect(readings.find((r) => r.key === 'own_post_score')).toMatchObject({ value: null, available: false })
  })
})

describe('Reddit connector identity', () => {
  it('recognizes its own addresses and exposes a login page', () => {
    expect(connector.id).toBe('reddit')
    expect(connector.matches('r/astrology')).toBe(true)
    expect(connector.matches('https://example.com')).toBe(false)
    expect(connector.loginUrl()).toMatch(/^https:\/\/www\.reddit\.com\/login/)
  })
})
