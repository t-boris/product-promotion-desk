// Clarification questions to a thread's author, and the paths that must never touch a linked thread: inbox, drafts and automatic replies.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commentThing, seedChannel, threadJson, type Seeded } from '../../connectors/test-helpers'
import type { StudyRef } from '../../shared/research'
import { contentHash } from '../pipeline/hash'
import type { Ingestor } from '../pipeline/ingest'
import { FlowStore } from '../pipeline/store'
import type { TestCore } from '../testing/fakes'
import { openReplies, repliesCalls, threadPath, threadUrl } from './replies-fixture'

describe('Research linked thread reply collection & clarifications (I-5, REQ-021)', () => {
  let app: TestCore
  let seeded: Seeded
  let ref: StudyRef
  const { questionsView, repliesView, table, linkThread } = repliesCalls(() => ({ app, seeded, ref }))

  beforeEach(async () => { ({ app, seeded, ref } = await openReplies()) })
  afterEach(async () => { await app.core.shutdown() })

  it('uses the linked channel language for clarification suggestions and English for stored owner-facing fallback', async () => {
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { language: 'ru' } })
    await linkThread('maria_vivaa', [commentThing({ id: 'c1', postId: 'abc', body: 'We arranged a party.' })])
    app.core.settings.updateApp({ engineId: null })
    const first = await app.core.router.call('research.replies.refresh', ref)
    expect(first.threads[0]?.clarificationSuggestion).toMatch(/^Thanks for sharing/)
    expect(first.threads[0]?.stories[0]?.evidence.summary).toMatch(/^Buyer reply/)
    app.core.db.prepare("UPDATE channels SET settings_json = json_set(settings_json, '$.languages', json('[\"ru\"]')) WHERE id = ?").run(seeded.channel.id)
    const russian = await repliesView()
    expect(russian.threads[0]?.clarificationSuggestion).toMatch(/^Спасибо/)
  })

  it('quarantines pre-existing generic rows on link and blocks generic ingestion, inbox, triage, drafting and auto-reply gate for linked threads', async () => {
    const channel = app.core.repos.channel(seeded.channel.id)
    const account = app.core.repos.account(seeded.accountId)
    const ingestor = (app.core.services.monitor as unknown as { ingestor: Ingestor }).ingestor
    // Mark baseline done so generic ingest opens opportunities.
    app.core.db.prepare("UPDATE channels SET baseline_done_at = '2026-11-01T00:00:00.000Z', mode = 'auto' WHERE id = ?").run(channel.id)
    const freshChannel = app.core.repos.channel(seeded.channel.id)

    // Pre-existing generic ingestion BEFORE linking stores full text and opens an opportunity + finding.
    ingestor.ingest(freshChannel, account, [{
      externalId: 't3_abc', url: 'https://www.reddit.com/r/test/comments/abc/title/', title: 'Pre-existing full title',
      author: 'maria_vivaa', body: 'Pre-existing post', postedAt: '2026-11-07T00:00:00.000Z',
      comments: [{ externalId: 't1_pre', parentExternalId: 't3_abc', author: 'stranger', body: 'Full pre-existing text about my son Liam ' + 'long '.repeat(60), url: 'https://www.reddit.com/r/test/comments/abc/title/pre/', postedAt: '2026-11-07T01:00:00.000Z' }]
    }])
    expect(table('discussions')).toHaveLength(1)
    expect(table('comments')).toHaveLength(1)
    expect(table('opportunities').filter((o) => o.state === 'discovered')).toHaveLength(1)

    // Linking the thread immediately quarantines pre-existing rows and cancels pending opportunities!
    await linkThread('maria_vivaa', [])
    expect(table('discussions')).toEqual([])
    expect(table('comments')).toEqual([])
    expect(table('opportunities').every((o) => o.state === 'cancelled')).toBe(true)

    // Subsequent generic ingest, inbox ingest and triage refuse/skip the linked thread completely!
    const postIngest = ingestor.ingest(freshChannel, account, [{
      externalId: 't3_abc', url: 'https://www.reddit.com/r/test/comments/abc/title/', title: 'Linked', author: 'maria_vivaa', body: 'Post',
      postedAt: '2026-11-07T00:00:00.000Z',
      comments: [{ externalId: 't1_new', parentExternalId: 't3_abc', author: 'stranger', body: 'Should not enter generic tables', url: 'https://www.reddit.com/r/test/comments/abc/title/new/', postedAt: '2026-11-08T00:00:00.000Z' }]
    }])
    expect(postIngest).toMatchObject({ discussions: 0, comments: 0, newOpportunities: 0 })

    const inboxIngest = ingestor.ingestInbox(freshChannel, account, [{
      kind: 'reply_to_me', discussionExternalId: 't3_abc', discussionUrl: threadUrl, discussionTitle: 'Linked',
      comment: { externalId: 't1_inbox', parentExternalId: 't3_abc', author: 'stranger', body: 'Inbox reply', url: 'https://www.reddit.com/r/test/comments/abc/title/inbox/', postedAt: '2026-11-08T00:00:00.000Z' }
    }], { baseline: false })
    expect(inboxIngest).toMatchObject({ stored: 0, newOpportunities: 0 })

    const triaged = ingestor.ingestTriagedPost(freshChannel, account, {
      externalId: 't3_abc', url: threadUrl, title: 'Linked', author: 'stranger', body: 'Post', postedAt: '2026-11-08T00:00:00.000Z', comments: []
    }, 'Relevant')
    expect(triaged.opportunity).toBeNull()
    expect(triaged.blocked).toMatch(/automatic replies are disabled/i)
    expect(table('discussions')).toEqual([])
    expect(table('comments')).toEqual([])

    // Defense-in-depth in DraftingFlow: if a generic opportunity ever points at a linked discussion, drafting refuses/cancels it.
    app.core.db.prepare("INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, selected, first_seen_at, last_seen_at) VALUES ('d_guard', ?, 't3_abc', ?, 't', 'a', 'b', 0, 'now', 'now')").run(freshChannel.id, threadUrl)
    app.core.db.prepare("INSERT INTO comments (id, discussion_id, channel_id, external_id, parent_external_id, author, body, url, posted_at, baseline, is_own, content_hash, first_seen_at, last_seen_at) VALUES ('c_guard', 'd_guard', ?, 't1_guard', 't3_abc', 's', 'b', 'https://reddit.com/comments/abc/_/guard', 'now', 0, 0, 'h', 'now', 'now')").run(freshChannel.id)
    const opp = new FlowStore(app.core).createReplyOpportunity(freshChannel, app.core.repos.comment('c_guard'), 'discovered')
    const draftSummary = await app.core.services.drafting!.processChannel(freshChannel.id)
    expect(draftSummary).toEqual({ prepared: 0, autoSent: 0, needsUser: 0 })
    expect(app.core.repos.opportunity(opp.id).state).toBe('cancelled')
  })

  it('supports original-author clarification drafts isolated from sending paths and manual verifiable links for channels without comment reading', async () => {
    // 1) Original-author linked thread: clarification drafts work, bind hash, invalidate on edit/author change, and cannot enter sending paths.
    await linkThread('maria_vivaa', [
      commentThing({ id: 'c1', parent: 't3_abc', author: 'buyer_a', created: 1_760_000_000, body: 'We paid for a local service.' })
    ])
    const refreshed = await app.core.router.call('research.replies.refresh', ref)
    const linkedThread = refreshed.threads[0]!
    const story = linkedThread.stories[0]!
    expect(linkedThread.canClarify).toBe(true)
    expect(story.clarifyTargetMessageId).toBeTruthy()

    // Private input is rejected before it becomes an immutable reviewable version.
    await expect(app.core.router.call('research.clarifications.save', {
      ...ref, linkedThreadId: linkedThread.id, targetMessageId: story.clarifyTargetMessageId!,
      expectedDraftId: null, text: 'My son Liam was born on May 2, 2019. Contact buyer@example.test.'
    })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(table('research_clarification_drafts')).toEqual([])

    // Save v1 clarification draft and mark locally reviewed.
    const saved1 = await app.core.router.call('research.clarifications.save', {
      ...ref, linkedThreadId: linkedThread.id, targetMessageId: story.clarifyTargetMessageId!,
      expectedDraftId: null, text: 'Did you pay upfront or after the party?'
    })
    const clar1 = saved1.threads[0]!.stories[0]!.clarifications[0]!
    expect(clar1).toMatchObject({ version: 1, author: { author: 'maria_vivaa', role: 'Founder' }, review: null })

    const reviewed1 = await app.core.router.call('research.clarifications.review', { ...ref, clarificationId: clar1.id })
    const revDraft = reviewed1.threads[0]!.stories[0]!.clarifications[0]!
    expect(revDraft.review).toMatchObject({
      invalidatedAt: null,
      contentHash: contentHash(
        { title: null, text: clar1.text, link: null, attachments: [] },
        { id: seeded.accountId, identity: 'maria_vivaa' },
        clar1.targetUrl,
        'reddit'
      )
    })

    // Clarification IDs cannot enter ANY sending/opportunity/approval route!
    for (const method of ['opportunities.get', 'opportunities.prepareDraft', 'opportunities.approve', 'opportunities.send', 'opportunities.reconcile', 'publications.enqueue'] as const) {
      await expect(app.core.router.call(method, { id: clar1.id })).rejects.toMatchObject({ code: 'not_found' })
    }
    expect(table('opportunities')).toEqual([])
    expect(table('drafts')).toEqual([])
    expect(table('approvals')).toEqual([])
    expect(table('send_actions')).toEqual([])

    // Editing the target reply invalidates the clarification's local review automatically via DB trigger!
    seeded.page.route(threadPath, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 1 }, [
      commentThing({ id: 'c1', parent: 't3_abc', author: 'buyer_a', created: 1_760_000_000, body: 'Edited: we actually paid $180 upfront.' })
    ]))
    const afterTargetEdit = await app.core.router.call('research.replies.refresh', ref)
    expect(afterTargetEdit.threads[0]!.stories[0]!.clarifications[0]!.review?.invalidatedAt).toEqual(expect.any(String))

    // Re-review, then change author identity and reverse it: review stays invalidated!
    await app.core.router.call('research.clarifications.review', { ...ref, clarificationId: clar1.id })
    app.core.db.prepare("UPDATE accounts SET identity = 'someone_else' WHERE id = ?").run(seeded.accountId)
    expect((await repliesView()).threads[0]!.stories[0]!.clarifications[0]!.review?.invalidatedAt).toEqual(expect.any(String))
    await expect(app.core.router.call('research.clarifications.review', { ...ref, clarificationId: clar1.id })).rejects.toMatchObject({ code: 'conflict' })
    app.core.db.prepare("UPDATE accounts SET identity = 'maria_vivaa' WHERE id = ?").run(seeded.accountId)
    expect((await repliesView()).threads[0]!.stories[0]!.clarifications[0]!.review?.invalidatedAt).toEqual(expect.any(String))

    // Save v2, reject v2, verify immutability of clarification drafts.
    const saved2 = await app.core.router.call('research.clarifications.save', {
      ...ref, linkedThreadId: linkedThread.id, targetMessageId: story.clarifyTargetMessageId!,
      expectedDraftId: clar1.id, text: 'Was $180 worth it for cleanup?'
    })
    const clar2 = saved2.threads[0]!.stories[0]!.clarifications[0]!
    expect(clar2.version).toBe(2)
    await app.core.router.call('research.clarifications.reject', { ...ref, clarificationId: clar2.id })
    expect((await repliesView()).threads[0]!.stories[0]!.clarifications[0]!.rejectedAt).toEqual(expect.any(String))
    expect(() => app.core.db.prepare("UPDATE research_clarification_drafts SET text = 'tampered' WHERE id = ?").run(clar1.id)).toThrow(/immutable/)

    // 2) Thread NOT authored by selected account: clarification drafting is refused!
    seeded.page.route('/r/test/comments/otherpost.json', threadJson({ id: 'otherpost', author: 'third_party_op', numComments: 1 }, [
      commentThing({ id: 'oc1', parent: 't3_otherpost', author: 'buyer_c', created: 1_760_000_000, body: 'I bought a package.' })
    ]))
    const q = await questionsView()
    await app.core.router.call('research.questions.link', {
      ...ref, questionVersion: q.questionVersion, channelId: q.targets[0]!.channelId, targetKey: q.targets[0]!.key,
      url: 'https://www.reddit.com/r/test/comments/otherpost/title/'
    })
    const otherRefreshed = await app.core.router.call('research.replies.refresh', ref)
    const nonAuthorThread = otherRefreshed.threads.find((t) => t.externalId === 't3_otherpost')!
    expect(nonAuthorThread).toMatchObject({ originalAuthorMatches: false, canClarify: false })
    await expect(app.core.router.call('research.clarifications.save', {
      ...ref, linkedThreadId: nonAuthorThread.id, targetMessageId: nonAuthorThread.stories[0]!.clarifyTargetMessageId!,
      expectedDraftId: null, text: 'Quick follow-up?'
    })).rejects.toMatchObject({ code: 'invalid_state' })

    // 3) Manual verifiable links for a channel without comment reading (and cross-product isolation).
    const noReadChannelId = 'ch_ig_manual'
    app.core.db.prepare(`
      INSERT INTO channels (id, product_id, account_id, connector_id, platform, target, url, mode, status, status_detail, reads, settings_json, created_at)
      VALUES (?, ?, ?, 'instagram', 'instagram', '@vivaa_miami', 'https://instagram.com/vivaa_miami', 'observe', 'active', '', 0, '{}', 'then')
    `).run(noReadChannelId, ref.productId, seeded.accountId)

    const withManual = await app.core.router.call('research.replies.attachManualLink', {
      ...ref,
      input: {
        channelId: noReadChannelId,
        url: 'https://instagram.com/p/ABC123/?utm_source=ig_web',
        summary: 'Parent said my son Liam loved the simple package; email mom@example.com.',
        quote: 'Worth every dollar for cleanup.',
        region: 'Miami'
      }
    })
    expect(withManual.manualChannels.find((c) => c.id === noReadChannelId)?.readsComments).toBe(false)
    expect(withManual.manualLinks).toHaveLength(1)
    expect(withManual.manualLinks[0]).toMatchObject({
      origin: 'owner_link',
      channel: 'instagram channel (vivaa_miami)',
      region: 'Miami',
      summary: 'Parent said my son [name] loved the simple package; email [contact].',
      quote: 'Worth every dollar for cleanup.'
    })

    // Cross-product isolation even with a shared login!
    const foreign = seedChannel(app)
    app.core.db.prepare('UPDATE channels SET account_id = ? WHERE id = ?').run(seeded.accountId, foreign.channel.id)
    const foreignStudy = await app.core.router.call('research.create', { productId: foreign.productId, question: 'Natal Mystic question' })
    const foreignRef = { productId: foreign.productId, studyId: foreignStudy.id }
    await expect(app.core.router.call('research.replies', { productId: foreign.productId, studyId: ref.studyId })).rejects.toMatchObject({ code: 'not_found' })
    await expect(app.core.router.call('research.replies.refresh', { productId: foreign.productId, studyId: ref.studyId })).rejects.toMatchObject({ code: 'not_found' })
    await expect(app.core.router.call('research.replies.attachManualLink', {
      ...foreignRef, input: { channelId: noReadChannelId, url: 'https://instagram.com/p/XYZ/', summary: 'Cross product attempt' }
    })).rejects.toMatchObject({ code: 'not_found' })
    expect(seeded.page.writes).toEqual([])
  })
})
