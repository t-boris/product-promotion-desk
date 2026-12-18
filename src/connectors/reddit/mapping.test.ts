import { describe, expect, it } from 'vitest'
import { commentThing, listing, moreStub, postThing, threadJson } from '../test-helpers'
import { flattenComments, mapListing, mapListingPage, mapMe, mapMoreChildren, mapThread, toDiscussion } from './mapping'

describe('Reddit listing mapping', () => {
  it('maps posts with stable fullnames, ISO timestamps and absolute permalinks', () => {
    const posts = mapListing(listing([postThing({ id: 'a1', title: 'Hello', selftext: 'body text', created: 1_762_600_000 })]))
    expect(posts).toHaveLength(1)
    expect(posts?.[0]).toMatchObject({ fullname: 't3_a1', title: 'Hello', body: 'body text', permalink: 'https://www.reddit.com/r/test/comments/a1/post/' })
    expect(posts?.[0].createdAt).toBe(new Date(1_762_600_000 * 1000).toISOString())
  })

  it('shows the outbound link of a link post as its body and flags removed posts', () => {
    const posts = mapListing(
      listing([
        postThing({ id: 'l1', isSelf: false, url: 'https://example.com/x' }),
        postThing({ id: 'r1', removedByCategory: 'moderator' }),
        postThing({ id: 'r2', selftext: '[removed]' })
      ])
    )
    expect(posts?.[0].body).toBe('Link: https://example.com/x')
    expect(posts?.[1].removed).toBe(true)
    expect(posts?.[2].removed).toBe(true)
  })

  it('keeps who removed a post, as Reddit names it, and nothing for a post that is up', () => {
    const posts = mapListing(listing([postThing({ id: 'u1' }), postThing({ id: 'r1', removedByCategory: 'reddit' }), postThing({ id: 'r2', selftext: '[removed]' })]))
    expect(posts?.map((p) => p.removedBy)).toEqual([null, 'reddit', null])
  })

  it('returns null for something that is not a listing', () => {
    expect(mapListing({ error: 403 })).toBeNull()
    expect(mapListing(null)).toBeNull()
  })
})

describe('Reddit listing pages (DEC-040)', () => {
  const withAfter = (after: unknown) => ({ kind: 'Listing', data: { after, children: [postThing({ id: 'a1' })] } })

  it('returns the posts and the token of the next page', () => {
    const page = mapListingPage(withAfter('t3_a1'))
    expect(page?.posts.map((p) => p.fullname)).toEqual(['t3_a1'])
    expect(page?.after).toBe('t3_a1')
  })

  it('takes a null, a missing and an empty token as the end of the listing', () => {
    expect(mapListingPage(withAfter(null))?.after).toBeNull()
    expect(mapListingPage(withAfter(''))?.after).toBeNull()
    expect(mapListingPage({ kind: 'Listing', data: { children: [] } })).toEqual({ posts: [], after: null })
    expect(mapListingPage(listing([postThing({ id: 'a1' })]))?.after).toBeNull()
  })

  it('refuses a page whose token is not a fullname: it goes into the next address, and a listing that cannot be continued is not a complete one', () => {
    for (const bad of ['../../me', 't3_a1&limit=1', 't3_a1 b', 'a1', 't3_', 't3_abcdefghijklm', 42, true, {}]) {
      expect(mapListingPage(withAfter(bad)), String(bad)).toBeNull()
    }
  })

  it('returns null for something that is not a listing', () => {
    expect(mapListingPage({ error: 403 })).toBeNull()
    expect(mapListingPage(null)).toBeNull()
  })
})

describe('toDiscussion: what the ingest needs to know about a post that cannot be answered', () => {
  const post = (over: Record<string, unknown> = {}) => mapListing(listing([postThing({ id: 'a', ...over })]))![0]

  it('carries a locked or an archived post as such, and leaves an ordinary one without the flags', () => {
    expect(toDiscussion(post({ locked: true }), [])).toMatchObject({ locked: true })
    expect(toDiscussion(post({ archived: true }), [])).toMatchObject({ archived: true })
    const plain = toDiscussion(post(), [])
    expect('locked' in plain).toBe(false)
    expect('archived' in plain).toBe(false)
    expect('incomplete' in plain).toBe(false)
  })
})

describe('Reddit comment tree flattening', () => {
  const permalink = 'https://www.reddit.com/r/test/comments/p1/post/'

  it('flattens nested replies and keeps parent ids', () => {
    const tree = listing([
      commentThing({ id: 'c1', replies: [commentThing({ id: 'c2', parent: 't1_c1', replies: [commentThing({ id: 'c3', parent: 't1_c2' })] })] }),
      commentThing({ id: 'c4' })
    ])
    const { comments } = flattenComments(tree, permalink)
    expect(comments.map((c) => [c.externalId, c.parentExternalId])).toEqual([
      ['t1_c1', 't3_p1'],
      ['t1_c2', 't1_c1'],
      ['t1_c3', 't1_c2'],
      ['t1_c4', 't3_p1']
    ])
    expect(comments[1].url).toBe('https://www.reddit.com/r/test/comments/p1/post/c2/')
    expect(comments[0].postedAt).not.toBeNull()
  })

  it('skips deleted and removed comments, records their ids, keeps their replies and counts them', () => {
    const tree = listing([
      commentThing({ id: 'd1', author: '[deleted]', body: '[deleted]', replies: [commentThing({ id: 'k1', parent: 't1_d1', body: 'still here' })] }),
      commentThing({ id: 'm1', body: '[removed]' })
    ])
    const result = flattenComments(tree, permalink)
    expect(result.comments.map((c) => c.externalId)).toEqual(['t1_k1'])
    expect(result.removedIds).toEqual(['t1_d1', 't1_m1'])
    expect(result.skipped).toBe(2)
    const sample = mapThread(threadJson({ id: 'p1', numComments: 2 }, []))!.post
    expect(toDiscussion(sample, result.comments, false, result.removedIds)).toMatchObject({ removedCommentIds: ['t1_d1', 't1_m1'] })
    expect(toDiscussion(sample, result.comments, false, [])).not.toHaveProperty('removedCommentIds')
  })

  it('keeps a readable comment with an unavailable author distinct from a deleted body for the reader that needs every message', () => {
    const tree = listing([
      commentThing({ id: 'c1', author: '[deleted]', body: 'Still readable.' }),
      commentThing({ id: 'c2', author: '[deleted]', body: '[deleted]' })
    ])
    const result = flattenComments(tree, permalink, true)
    expect(result.comments).toEqual([expect.objectContaining({ externalId: 't1_c1', body: 'Still readable.' })])
    expect(result.removedIds).toEqual(['t1_c2'])
    // The ordinary read leaves the message of a deleted account out, as before, and never names it as a removed message.
    const ordinary = flattenComments(tree, permalink)
    expect(ordinary).toMatchObject({ comments: [], removedIds: ['t1_c2'], skipped: 2, incomplete: false })
  })

  it('reads a tree it cannot fully account for as partial only for the reader that needs every message', () => {
    const tree = listing([commentThing({ id: 'c1' }), null, { kind: 't9', data: {} }, { kind: 't1', data: {} }, moreStub(['x1', '_'])])
    expect(flattenComments(tree, permalink)).toMatchObject({ comments: [{ externalId: 't1_c1' }], moreIds: ['x1'], incomplete: false })
    expect(flattenComments(tree, permalink, true)).toMatchObject({ comments: [{ externalId: 't1_c1' }], moreIds: ['x1'], incomplete: true })
    const answer = { json: { errors: ['noise'], data: { things: [commentThing({ id: 'x1' })] } } }
    expect(mapMoreChildren(answer, permalink).incomplete).toBe(false)
    expect(mapMoreChildren(answer, permalink, true).incomplete).toBe(true)
  })

  it('reports "load more" stubs without failing and ignores the placeholder id of continue-thread stubs', () => {
    const tree = listing([commentThing({ id: 'c1', replies: [moreStub(['x1', 'x2'])] }), moreStub(['_']), moreStub(['x3'])])
    const result = flattenComments(tree, permalink)
    expect(result.moreIds).toEqual(['x1', 'x2', 'x3'])
    expect(result.comments).toHaveLength(1)
  })

  it('marks the tree incomplete when a continue-thread stub hides comments that cannot be expanded by id', () => {
    const complete = flattenComments(listing([commentThing({ id: 'c1' }), moreStub(['x1'])]), permalink)
    expect(complete.incomplete).toBe(false) // expandable stubs are the caller's job; they are not "lost" yet
    const continued = flattenComments(listing([commentThing({ id: 'c1', replies: [moreStub(['_'])] })]), permalink)
    expect(continued.incomplete).toBe(true)
    const empty = flattenComments(listing([commentThing({ id: 'c1' }), { kind: 'more', data: { count: 0, children: [] } }]), permalink)
    expect(empty.incomplete).toBe(true)
  })

  it('marks the tree incomplete when nesting is cut off instead of silently dropping the deep comments', () => {
    let deep: unknown[] = [commentThing({ id: 'leaf' })]
    for (let i = 0; i < 80; i += 1) deep = [commentThing({ id: `n${i}`, replies: deep })]
    expect(flattenComments(listing(deep), permalink).incomplete).toBe(true)
  })

  it('treats an unreadable morechildren answer as incomplete', () => {
    expect(mapMoreChildren({ json: { errors: [['RATELIMIT', 'slow down', 'ratelimit']] } }, permalink).incomplete).toBe(true)
    expect(mapMoreChildren({ json: { errors: [], data: { things: [] } } }, permalink).incomplete).toBe(false)
  })

  it('survives malformed nodes and pathological nesting', () => {
    let deep: unknown[] = [commentThing({ id: 'leaf' })]
    for (let i = 0; i < 200; i += 1) deep = [commentThing({ id: `n${i}`, replies: deep })]
    expect(() => flattenComments(listing([...deep, null, 42, { kind: 't1' }]), permalink)).not.toThrow()
  })

  it('maps a two-listing thread response and the morechildren response', () => {
    const thread = mapThread(threadJson({ id: 'p1', numComments: 2 }, [commentThing({ id: 'c1' })]))
    expect(thread?.post.fullname).toBe('t3_p1')
    expect(thread?.mapped.comments).toHaveLength(1)
    expect(mapThread([listing([])])).toBeNull()

    const more = mapMoreChildren({ json: { errors: [], data: { things: [commentThing({ id: 'x1', parent: 't1_c1' })] } } }, permalink)
    expect(more.comments.map((c) => c.externalId)).toEqual(['t1_x1'])
  })
})

describe('identity parsing', () => {
  it('reads the username from both response shapes and rejects logged-out answers', () => {
    expect(mapMe({ kind: 't2', data: { name: 'natal_bot' } })).toBe('natal_bot')
    expect(mapMe({ name: 'natal_bot' })).toBe('natal_bot')
    expect(mapMe({})).toBeNull()
    expect(mapMe({ message: 'Forbidden', error: 403 })).toBeNull()
  })
})
