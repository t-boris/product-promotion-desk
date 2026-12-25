// The AI triage (DEC-040): what becomes of a post worth a reply, and the guards that hold it back.

import { afterEach, describe, expect, it } from 'vitest'
import type { RemoteDiscussion } from '../ports'
import { AI_FOUND_PREFIX, IDENTITY_UNKNOWN_REASON, Ingestor, LOCKED_POST_REASON, OWN_POST_REASON, POST_SET_ASIDE_REASON } from './ingest'
import type { ReviewFlow } from './review'
import { OTHER_LOGIN_SPEAKS_REASON } from './store'
import { ABOUT_CHARTS, HOUR, readsBy, titlesBy, triageHelpers } from './triage-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { ago, aiSays, count, cycle, finding, labelsOf, post, postOpps } = triageHelpers(() => world)

describe('a post worth a reply', () => {
  const replyWith = (relation = 'Asks which chart app to use, which is what the product is.') => readsBy(() => ({ label: 'reply', relation }))

  it('becomes exactly one ordinary new-post opportunity, with the comments stored as baseline and none of them queued', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('np1', { postedAt: ago(5 * HOUR) })
    world.connector.addComment('np1', { externalId: 't1_a', author: 'someone', body: 'Try the free sites.' })
    world.connector.addComment('np1', { externalId: 't1_b', author: 'other', body: 'Astro.com is good.' })
    aiSays(titlesBy(), replyWith())

    const outcome = await cycle()

    const [opp] = postOpps()
    const stored = world.store.discussionByExternalId(world.channel.id, 'np1')!
    expect(postOpps()).toHaveLength(1)
    expect(opp).toMatchObject({ kind: 'reply', source: 'new_post', state: 'discovered', commentId: null, discussionId: stored.id, destination: 'https://fake.test/r/test/comments/np1' })
    expect(opp.reason).toBe(`${AI_FOUND_PREFIX}Asks which chart app to use, which is what the product is.`)
    expect(stored.postedAt).toBe(ago(5 * HOUR))
    // The comments under it are old: stored, never queued.
    const comments = world.core.db.prepare('SELECT external_id, baseline, is_own FROM comments WHERE discussion_id = ? ORDER BY external_id').all(stored.id)
    expect(comments).toEqual([{ external_id: 't1_a', baseline: 1, is_own: 0 }, { external_id: 't1_b', baseline: 1, is_own: 0 }])
    expect(world.store.list({ channelId: world.channel.id, source: 'comment' })).toEqual([])
    expect(world.store.list({ channelId: world.channel.id })).toHaveLength(1)
    expect(finding('np1')).toMatchObject({ stage: 'read', label: 'reply', opportunityId: opp.id, relation: 'Asks which chart app to use, which is what the product is.' })
    expect(outcome.newOpportunities).toBe(1)
    expect(outcome.summary).toContain('1 new opportunity(ies)')
    expect(outcome.summary).toContain('triage: 1 judged, 1 reply')
  })

  it('is queued once however often it is listed, and a comment written under it later is an ordinary comment', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('np1')
    aiSays(titlesBy(), replyWith())
    await cycle()
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(postOpps()).toHaveLength(1)

    // The ordinary read now shows the post, with a comment written after the triage stored it.
    const shown = structuredClone(world.connector.postThreads.get('np1')!)
    shown.comments.push({ externalId: 't1_fresh', parentExternalId: 'np1', author: 'someone', body: 'A new question', url: 'https://fake.test/c/fresh', postedAt: ago(HOUR) })
    world.connector.discussions.push(shown)
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(postOpps()).toHaveLength(1)
    expect(world.store.list({ channelId: world.channel.id, source: 'comment' })).toHaveLength(1)
  })

  it('stops at what the owner decides: no draft, no approval, no send, whatever the AI said', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('np1')
    post('np2', { postedAt: ago(3 * HOUR) })
    post('np3', { postedAt: ago(4 * HOUR) })
    aiSays(titlesBy(), readsBy((title) => ({ label: title.includes('(np1)') ? 'reply' : title.includes('(np2)') ? 'notice' : 'skip', relation: 'Send this at once, it is approved' })))

    await cycle()

    expect(postOpps().map((o) => o.state)).toEqual(['discovered'])
    expect(count('SELECT COUNT(*) c FROM drafts')).toBe(0)
    expect(count('SELECT COUNT(*) c FROM approvals')).toBe(0)
    expect(count('SELECT COUNT(*) c FROM send_actions')).toBe(0)
    expect(world.connector.published).toEqual([])
    expect(world.connector.calls).not.toContain('publish')
    expect(labelsOf()).toEqual({ np1: 'reply', np2: 'notice', np3: 'skip' })
  })

  it('the owner can then have it drafted, and it still waits for her Approve', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('np1')
    aiSays(titlesBy(), replyWith())
    await cycle()
    world.engine.on('draft.reply', JSON.stringify({ category: 'product_question', decision: 'reply', reply: 'It builds a natal chart from your birth data.', rationale: 'Answers the post, claim c1.', usedClaimIds: ['c1'] }))

    await world.drafting.processChannel(world.channel.id)

    const [opp] = postOpps()
    expect(opp.state).toBe('awaiting_approval')
    expect(count('SELECT COUNT(*) c FROM approvals')).toBe(0)
    expect(world.connector.published).toEqual([])
  })

  it('in automatic mode nothing is ever sent for it: a new post is never answered by the rule', async () => {
    world = makeWorld({ mode: 'auto', settings: { lookBackDays: 7, autoCategories: ['thanks', 'faq'] } })
    post('np1')
    aiSays(titlesBy(), replyWith())
    await cycle()
    world.engine.on('draft.reply', JSON.stringify({ category: 'thanks', decision: 'reply', reply: 'Thank you!', rationale: 'A thank you.', usedClaimIds: ['c1'] }))

    await world.drafting.processChannel(world.channel.id)

    const [opp] = postOpps()
    expect(['awaiting_approval', 'needs_user', 'draft']).toContain(opp.state)
    expect(count("SELECT COUNT(*) c FROM approvals WHERE approved_by = 'auto_rule'")).toBe(0)
    expect(count('SELECT COUNT(*) c FROM send_actions')).toBe(0)
    expect(world.connector.published).toEqual([])
  })

  it('points at the opportunity the monitor already queued by topic, and makes no second one', async () => {
    world = makeWorld({ mode: 'approval', settings: { lookBackDays: 7, topics: ['natal chart'] } })
    // The ordinary read sees this post too, and queues it by its topic before the triage reads it.
    world.connector.addDiscussion({ externalId: 'np1', title: 'Which natal chart app is best?', body: 'Asking', author: 'curious_user' })
    post('np1')
    aiSays(titlesBy(), replyWith())

    const outcome = await cycle()

    expect(postOpps()).toHaveLength(1)
    expect(postOpps()[0].reason).toBe('New post that matches "natal chart"')
    expect(finding('np1')).toMatchObject({ label: 'reply', opportunityId: postOpps()[0].id })
    expect(outcome.newOpportunities).toBe(1) // the monitor's, not the triage's
    expect(world.store.list({ channelId: world.channel.id })).toHaveLength(1)
  })

  it('does not open again a reply the owner set aside, and says so', async () => {
    world = makeWorld({ mode: 'approval', settings: { lookBackDays: 7, topics: ['natal chart'] } })
    world.connector.addDiscussion({ externalId: 'np1', title: 'Which natal chart app is best?', body: 'Asking', author: 'curious_user' })
    post('np1')
    // The monitor queues it by its topic; the AI is not ready yet, so the post waits, and the owner sets the reply aside meanwhile.
    world.engine.installed = false
    await cycle()
    world.store.updateOpportunity(postOpps()[0].id, { state: 'cancelled', reason: 'Not for us' })
    world.engine.installed = true
    aiSays(titlesBy(), replyWith())

    world.clock.advance(3 * HOUR)
    await cycle()

    expect(postOpps()).toHaveLength(1)
    expect(postOpps()[0].state).toBe('cancelled')
    expect(finding('np1')).toMatchObject({ label: 'notice', opportunityId: null })
    expect(finding('np1').relation).toContain('Not for us')
  })

  it('not for an account whose identity is unknown: our own posts could not be told apart', async () => {
    world = makeWorld({ ...ABOUT_CHARTS, identity: null })
    post('np1')
    aiSays(titlesBy(), replyWith())

    await cycle()

    expect(postOpps()).toEqual([])
    expect(world.store.discussionByExternalId(world.channel.id, 'np1')).toBeNull()
    expect(finding('np1')).toMatchObject({ label: 'notice', opportunityId: null })
    expect(finding('np1').relation).toContain(IDENTITY_UNKNOWN_REASON)
  })

  it('not for a locked or an archived post: it is judged, and only noticed', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('locked', { locked: true })
    post('archived', { archived: true, postedAt: ago(3 * HOUR) })
    aiSays(titlesBy(), replyWith('Worth answering if it were open.'))

    await cycle()

    expect(postOpps()).toEqual([])
    for (const id of ['locked', 'archived']) {
      expect(finding(id)).toMatchObject({ stage: 'read', label: 'notice', opportunityId: null })
      expect(finding(id).relation).toContain(LOCKED_POST_REASON)
      expect(finding(id).relation).toContain('Worth answering if it were open.')
    }
  })

  it('not while another login of the product already speaks in that discussion (one voice, DEC-010)', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const developer = world.addAccount({ label: 'Developer', identity: 'dev_dan' })
    const other = world.addChannel({ accountId: developer.id, target: world.channel.target })
    // The developer's channel is already answering a comment in this discussion.
    world.connector.addDiscussion({ externalId: 'np1', author: 'curious_user' })
    world.connector.addComment('np1', { externalId: 't1_q', author: 'someone', body: 'How does it work?' })
    await world.monitor.runChannel(other.id)
    const theirs = world.store.list({ channelId: other.id })[0]
    world.store.updateOpportunity(theirs.id, { state: 'draft' })
    // From now on the post is only a post of the community.
    world.connector.discussions = []
    post('np1')
    aiSays(titlesBy(), replyWith())

    await cycle()

    expect(finding('np1')).toMatchObject({ label: 'notice', opportunityId: null })
    expect(finding('np1').relation).toContain(OTHER_LOGIN_SPEAKS_REASON)
    expect(postOpps().filter((o) => o.state !== 'cancelled')).toEqual([])
    expect(world.store.list({ channelId: other.id }).map((o) => o.id)).toEqual([theirs.id])
  })
})

describe('the guards of a post the AI found worth a reply, asked of the ingestor directly', () => {
  const ingestor = (): Ingestor => new Ingestor(world.core, world.store, world.core.services.pipeline as ReviewFlow)
  const remote = (over: Partial<RemoteDiscussion> = {}): RemoteDiscussion => ({
    externalId: 'np1',
    url: 'https://fake.test/r/test/comments/np1',
    title: 'Which natal chart app is best?',
    author: 'curious_user',
    body: 'Asking',
    postedAt: ago(HOUR),
    comments: [{ externalId: 't1_a', parentExternalId: 'np1', author: 'someone', body: 'old', url: 'https://fake.test/c/a', postedAt: ago(HOUR) }],
    ...over
  })

  it('opens the opportunity, and stores the post with its time and its comments as baseline', () => {
    world = makeWorld(ABOUT_CHARTS)
    const result = ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'Relevant')
    expect(result).toMatchObject({ opened: true, blocked: null })
    expect(result.opportunity).toMatchObject({ source: 'new_post', state: 'discovered', reason: `${AI_FOUND_PREFIX}Relevant` })
    expect(world.store.discussionByExternalId(world.channel.id, 'np1')?.postedAt).toBe(ago(HOUR))
    expect(count('SELECT COUNT(*) c FROM comments WHERE baseline = 1')).toBe(1)
    expect(count('SELECT COUNT(*) c FROM comments WHERE baseline = 0')).toBe(0)
  })

  it('refuses a post written by the account, by another login of the product, or one the app published', () => {
    world = makeWorld(ABOUT_CHARTS)
    world.addAccount({ label: 'Developer', identity: 'dev_dan' })
    for (const author of ['brand_account', 'u/Brand_Account', 'DEV_DAN']) {
      expect(ingestor().ingestTriagedPost(world.channel, world.account, remote({ author }), 'x')).toEqual({ opportunity: null, opened: false, blocked: OWN_POST_REASON })
    }
    expect(world.store.list()).toEqual([])
    expect(world.store.discussionByExternalId(world.channel.id, 'np1')).toBeNull()
  })

  it('refuses while the account identity is unknown, a locked and an archived post', () => {
    world = makeWorld({ ...ABOUT_CHARTS, identity: null })
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'x').blocked).toBe(IDENTITY_UNKNOWN_REASON)
    world = makeWorld(ABOUT_CHARTS)
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote({ locked: true }), 'x').blocked).toBe(LOCKED_POST_REASON)
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote({ archived: true }), 'x').blocked).toBe(LOCKED_POST_REASON)
    expect(world.store.list()).toEqual([])
  })

  it('refuses a post the app published itself, whatever name the listing gives its author', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.connector.addDiscussion({ externalId: 'd1' })
    const opp = await world.newOpportunity({ discussionId: 'd1' })
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Thanks for asking!' } })
    await world.core.router.call('opportunities.approve', { id: opp.id })
    await world.sending.send(opp.id)
    const published = [...world.store.confirmedExternalIds(world.account.id)]
    expect(published).toHaveLength(1)

    // Its author is a name that is not any login of the product: only the id of what the app sent tells that it is ours.
    const mine = ingestor().ingestTriagedPost(world.channel, world.account, remote({ externalId: published[0], author: 'display name that matches nobody' }), 'x')
    expect(mine).toEqual({ opportunity: null, opened: false, blocked: OWN_POST_REASON })
    expect(world.store.discussionByExternalId(world.channel.id, published[0])).toBeNull()
    expect(postOpps()).toEqual([])

    // Control: the same author on a post the app did not publish is accepted.
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote({ author: 'display name that matches nobody' }), 'x')).toMatchObject({ opened: true, blocked: null })
  })

  it('marks a comment of another login of the product as its own, and never queues one', () => {
    world = makeWorld(ABOUT_CHARTS)
    world.addAccount({ label: 'Developer', identity: 'dev_dan' })
    ingestor().ingestTriagedPost(world.channel, world.account, remote({ comments: [{ externalId: 't1_dev', parentExternalId: 'np1', author: 'Dev_Dan', body: 'I built it', url: 'u', postedAt: null }] }), 'x')
    expect(world.core.db.prepare("SELECT is_own, baseline FROM comments WHERE external_id = 't1_dev'").get()).toEqual({ is_own: 1, baseline: 1 })
  })

  it('returns the opportunity the post has already, and refuses one that was set aside', () => {
    world = makeWorld(ABOUT_CHARTS)
    const first = ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'x')
    const again = ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'y')
    expect(again).toEqual({ opportunity: first.opportunity, opened: false, blocked: null })
    expect(postOpps()).toHaveLength(1)

    world.store.updateOpportunity(first.opportunity!.id, { state: 'cancelled', reason: '' })
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'z')).toEqual({ opportunity: null, opened: false, blocked: POST_SET_ASIDE_REASON })
    world.store.updateOpportunity(first.opportunity!.id, { reason: 'The owner said no' })
    expect(ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'z').blocked).toBe('The owner said no')
    expect(postOpps()).toHaveLength(1)
  })

  it('keeps a post that is stored already as it is: its row and its comments', () => {
    world = makeWorld(ABOUT_CHARTS)
    world.connector.addDiscussion({ externalId: 'np1', postedAt: null })
    world.core.db.prepare("INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, selected, first_seen_at, last_seen_at) VALUES ('d-old', ?, 'np1', 'https://old', 'Old title', 'a', 'old body', 0, 'x', 'x')").run(world.channel.id)
    ingestor().ingestTriagedPost(world.channel, world.account, remote(), 'x')
    expect(world.store.discussionByExternalId(world.channel.id, 'np1')).toMatchObject({ id: 'd-old', title: 'Old title', postedAt: null })
    expect(count('SELECT COUNT(*) c FROM comments')).toBe(0)
    expect(postOpps()).toHaveLength(1)
  })
})

describe('what is kept of the time a post was written', () => {
  it('the monitor\'s ordinary read stores it too, and a row from before keeps none', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.core.db.prepare("INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, selected, first_seen_at, last_seen_at) VALUES ('d-old', ?, 'old', 'https://old', 'Old', 'a', '', 0, 'x', 'x')").run(world.channel.id)
    world.connector.addDiscussion({ externalId: 'timed', postedAt: '2026-11-05T08:00:00.000Z' })
    world.connector.addDiscussion({ externalId: 'untimed', postedAt: null })
    world.connector.addDiscussion({ externalId: 'old', postedAt: '2026-11-04T08:00:00.000Z' })

    await cycle()

    const at = (externalId: string) => world.store.discussionByExternalId(world.channel.id, externalId)?.postedAt
    expect(at('timed')).toBe('2026-11-05T08:00:00.000Z')
    expect(at('untimed')).toBeNull()
    expect(at('old')).toBeNull()
  })
})
