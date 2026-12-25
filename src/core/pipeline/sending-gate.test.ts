// What the gate holds back before a send: the approval, the availability of the account and the channel, and the live thread.

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { CapabilityKey, Opportunity } from '../../shared/types'
import { ResearchRead } from '../research/intake'
import { contentHash } from './hash'
import { sendingHelpers } from './sending-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { sending, publishCalls, commentOf, gateDecision, sendBlocked } = sendingHelpers(() => world)

function pngFile(name = 'shot.png'): string {
  const path = join(mkdtempSync(join(tmpdir(), 'ppd-img-')), name)
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('fake image body')]))
  return path
}

describe('SendGate (a): approval is bound to the exact content, account and destination (REQ-004 criterion 1)', () => {
  it('allows a user-approved reply and issues a ticket for exactly this content, account and destination', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const decision = await gateDecision(opp)
    expect(decision.allowed).toBe(true)
    if (!decision.allowed) return
    const draft = world.core.repos.latestDraft(opp.id)!
    expect(decision.ticket.contentHash).toBe(contentHash(draft, world.account, commentOf(opp).url, 'fake'))
    expect(decision.ticket.accountId).toBe(world.account.id)
    expect(decision.ticket.destination).toBe(commentOf(opp).url)
    expect(decision.authorizationBasis).toMatch(/^user approval /)
  })

  it('blocks an item that was never approved', async () => {
    world = makeWorld()
    const opp = await world.newOpportunity()
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'hello' } })
    const block = await sendBlocked(world.opportunity(opp.id))
    expect(block.code).toBe('not_ready')
    expect(publishCalls()).toBe(0)
  })

  it('invalidates the approval when the owner edits the draft, and the edit cannot be sent until approved again', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const approval = world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)!

    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Edited text after approval' } })

    const invalidated = world.core.db.prepare('SELECT invalidated_at, invalid_reason FROM approvals WHERE id = ?').get(approval.id) as { invalidated_at: string | null; invalid_reason: string }
    expect(invalidated.invalidated_at).not.toBeNull()
    expect(invalidated.invalid_reason).toMatch(/edited/)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('not_ready')

    await world.core.router.call('opportunities.approve', { id: opp.id })
    const action = await sending().send(opp.id)
    expect(action.state).toBe('confirmed')
    expect(world.connector.published[0].request.text).toBe('Edited text after approval')
  })

  // Any change to what was approved - even one made behind the application's back - changes the hash.
  const tamper: [string, (w: World, opp: Opportunity) => void][] = [
    ['text', (w, o) => w.core.db.prepare('UPDATE drafts SET text = ? WHERE opportunity_id = ?').run('sneaky different text', o.id)],
    ['title', (w, o) => w.core.db.prepare('UPDATE drafts SET title = ? WHERE opportunity_id = ?').run('A title', o.id)],
    ['link', (w, o) => w.core.db.prepare('UPDATE drafts SET link = ? WHERE opportunity_id = ?').run('https://natalmystic.com/x', o.id)],
    ['attachments', (w, o) => w.core.db.prepare('UPDATE drafts SET attachments_json = ? WHERE opportunity_id = ?').run(JSON.stringify([{ name: 'a.png', path: '/tmp/a.png', mime: 'image/png', sha256: 'abc' }]), o.id)],
    ['destination', (w, o) => w.core.db.prepare('UPDATE comments SET url = ? WHERE id = ?').run('https://fake.test/somewhere/else', o.commentId)],
    ['account', (w) => w.core.db.prepare('UPDATE channels SET account_id = ? WHERE id = ?').run(w.addAccount({ label: 'Other', identity: 'other_acc' }).id, w.channel.id)]
  ]
  it.each(tamper)('refuses to send when the %s no longer matches the approval', async (_name, change) => {
    world = makeWorld()
    const opp = await world.readyReply()
    change(world, opp)

    const block = await sendBlocked(opp)

    expect(block.code).toBe('approval_stale')
    expect(block.effect).toBe('review')
    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.card(opp.id).approval).toBeNull()
  })

  it('refuses an attachment whose file changed on disk after approval', async () => {
    world = makeWorld()
    const opp = await world.newOpportunity()
    const path = pngFile()
    const saved = await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'See the screenshot', attachments: [{ name: 'shot.png', path, mime: 'image/png', sha256: 'lies' }] } })
    await world.core.router.call('opportunities.approve', { id: opp.id })
    // The picture is kept in the library: changing the original file changes nothing, changing the kept file blocks the send.
    writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('the original was edited')]))
    writeFileSync(saved.draft!.attachments[0].path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('replaced body')]))

    const block = await sendBlocked(opp)

    expect(block.code).toBe('attachment_changed')
    expect(publishCalls()).toBe(0)
  })

  it('refuses an automatic approval on a channel that is not in automatic mode', async () => {
    world = makeWorld({ mode: 'approval' })
    const opp = await world.newOpportunity()
    world.core.db.prepare("UPDATE opportunities SET category = 'thanks' WHERE id = ?").run(opp.id)
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Thank you!' } })
    const draft = world.core.repos.latestDraft(opp.id)!
    world.store.insertApproval({ draftId: draft.id, contentHash: contentHash(draft, world.account, commentOf(opp).url, 'fake'), accountId: world.account.id, identity: world.account.identity, destination: commentOf(opp).url, approvedBy: 'auto_rule', ruleId: 'auto:thanks:v1' })
    world.store.updateOpportunity(opp.id, { state: 'ready' })

    const block = await sendBlocked(world.opportunity(opp.id), true)

    expect(block.code).toBe('auto_rule_refused')
    expect(publishCalls()).toBe(0)
  })

  // R124: other people's text in a thread a research search keeps is not stored, so nothing there is sent without the owner.
  it('refuses an automatic approval in a thread that a research search keeps as a buyer story', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    const opp = await world.newOpportunity()
    world.core.db.prepare("UPDATE opportunities SET category = 'thanks' WHERE id = ?").run(opp.id)
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Thank you!' } })
    const draft = world.core.repos.latestDraft(opp.id)!
    world.store.insertApproval({ draftId: draft.id, contentHash: contentHash(draft, world.account, commentOf(opp).url, 'fake'), accountId: world.account.id, identity: world.account.identity, destination: commentOf(opp).url, approvedBy: 'auto_rule', ruleId: 'auto:thanks:v1' })
    world.store.updateOpportunity(opp.id, { state: 'ready' })
    const research = 'Automatic replies are disabled for research threads.'
    // Without research the same approval is not refused for this reason.
    const before = await gateDecision(world.opportunity(opp.id), true)
    expect(JSON.stringify(before)).not.toContain(research)

    const address = 'https://forum.test/threads/party-costs'
    world.core.db.prepare('UPDATE discussions SET external_id = ? WHERE id = ?').run(address, opp.discussionId)
    const study = await world.core.router.call('research.create', { productId: world.channel.productId, question: 'What did parents pay for?' })
    world.core.services.researchEvidence!.intake({ productId: study.productId, studyId: study.id }, [
      { url: address, origin: 'web_search', summary: 'A family hired a cleaner.', relevance: 'A purchase.', source: ResearchRead.seal('We paid somebody to tidy up after the party at home.') }
    ])
    expect(world.core.services.researchEvidence!.guardsThread(world.channel.id, address)).toBe(true)

    const block = await sendBlocked(world.opportunity(opp.id), true)
    expect(block).toMatchObject({ code: 'auto_rule_refused', effect: 'review' })
    expect(block.reasons).toEqual([research])
    expect(publishCalls()).toBe(0)
    // The owner's own approval of the same reply is not refused for being in a research thread.
    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect(JSON.stringify(await gateDecision(world.opportunity(opp.id)))).not.toContain(research)
  })

  it('refuses an automatic approval for a standalone publication, whatever the channel mode', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    const created = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'Hello', text: 'A post' } })
    const opp = created.opportunity
    const draft = world.core.repos.latestDraft(opp.id)!
    world.store.insertApproval({ draftId: draft.id, contentHash: contentHash(draft, world.account, world.channel.url, 'fake'), accountId: world.account.id, identity: world.account.identity, destination: world.channel.url, approvedBy: 'auto_rule', ruleId: 'auto:thanks:v1' })
    world.store.updateOpportunity(opp.id, { state: 'ready' })

    const block = await sendBlocked(world.opportunity(opp.id), true)

    expect(block.code).toBe('auto_rule_refused')
    expect(block.reasons.join(' ')).toMatch(/Standalone/)
    expect(publishCalls()).toBe(0)
  })
})

describe('SendGate (b): availability, permissions and pause', () => {
  it('blocks when the account is not ready', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.core.db.prepare("UPDATE accounts SET status = 'login_required' WHERE id = ?").run(world.account.id)
    const block = await sendBlocked(opp)
    expect(block.code).toBe('unavailable')
    expect(block.reasons.join(' ')).toMatch(/not available/)
    expect(world.opportunity(opp.id).state).toBe('ready')
  })

  it('blocks when the channel is paused', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    await world.core.router.call('channels.setPaused', { channelId: world.channel.id, paused: true })
    expect((await sendBlocked(opp)).reasons.join(' ')).toMatch(/paused/)
    await world.core.router.call('channels.setPaused', { channelId: world.channel.id, paused: false })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it.each<['unavailable' | 'restricted' | 'needs_user']>([['unavailable'], ['restricted'], ['needs_user']])('blocks when publishing replies is %s', async (status) => {
    world = makeWorld()
    const opp = await world.readyReply()
    const capabilities = world.channel.capabilities.map((c) => (c.key === ('publish_reply' as CapabilityKey) ? { ...c, status, detail: 'by rules' } : c))
    world.core.db.prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?').run(JSON.stringify(capabilities), world.channel.id)
    const block = await sendBlocked(opp)
    expect(block.code).toBe('unavailable')
    expect(block.reasons.join(' ')).toMatch(/by rules/)
  })

  it('blocks automatic sends while automation is paused but still allows an explicit send by the owner', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.core.settings.setRaw('automation.paused', true)

    const standalone = (await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: 'T', text: 'Body' } })).opportunity
    await world.core.router.call('opportunities.approve', { id: standalone.id })
    const block = await sendBlocked(world.opportunity(standalone.id), true)
    expect(block.reasons.join(' ')).toMatch(/Automation is paused/)

    // The owner pressing Send is an explicit action and is not blocked by the pause.
    const action = await sending().send(opp.id)
    expect(action.state).toBe('confirmed')
  })

  it('blocks while the owner controls the account browser', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.browser.session(world.account).takeControl()
    const block = await sendBlocked(opp)
    expect(block.reasons.join(' ')).toMatch(/under your control/)
    expect(publishCalls()).toBe(0)
  })
})

describe('SendGate (c): the live thread (REQ-004 criterion 2)', () => {
  it('cancels the send and says why when the owner already replied by hand', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.addComment('d1', { externalId: 'manual', parentExternalId: commentOf(opp).externalId, author: 'Brand_Account', body: 'I answered this myself' })

    const block = await sendBlocked(opp)

    expect(block.code).toBe('already_replied')
    expect(block.effect).toBe('cancel')
    expect(publishCalls()).toBe(0)
    const after = world.opportunity(opp.id)
    expect(after.state).toBe('cancelled')
    expect(after.reason).toMatch(/already replied/)
    expect(world.card(opp.id).approval).toBeNull()
  })

  it('also detects an own reply that is already stored from an earlier read', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.addComment('d1', { externalId: 'manual', parentExternalId: commentOf(opp).externalId, author: 'brand_account' })
    await world.monitor.runChannel(world.channel.id)
    world.connector.fetchThreadError = null
    expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('already_replied')
  })

  it('returns the item to review when the comment changed, storing the new text for the owner', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.editComment('d1', commentOf(opp).externalId, 'I changed my mind: what about pricing?')

    const block = await sendBlocked(opp)

    expect(block.code).toBe('comment_changed')
    expect(block.effect).toBe('review')
    expect(publishCalls()).toBe(0)
    const card = world.card(opp.id)
    expect(card.opportunity.state).toBe('awaiting_approval')
    expect(card.comment?.body).toBe('I changed my mind: what about pricing?')
    expect(card.approval).toBeNull()

    // After a fresh review the owner can approve and send against the new text.
    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('cancels when the comment was removed, the discussion is gone, or the thread is locked', async () => {
    world = makeWorld()
    const removed = await world.readyReply()
    world.connector.removeComment('d1', commentOf(removed).externalId)
    expect((await sendBlocked(removed)).code).toBe('comment_gone')
    expect(world.opportunity(removed.id).state).toBe('cancelled')

    const locked = await world.readyReply()
    world.connector.lock('d1')
    expect((await sendBlocked(locked)).code).toBe('thread_locked')
    expect(world.opportunity(locked.id).reason).toMatch(/locked/)
  })

  it('cancels when the discussion disappeared from the platform', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.discussions = []
    expect((await sendBlocked(opp)).code).toBe('thread_unavailable')
  })

  it('does not send when the thread cannot be read, because its state cannot be verified', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.fetchThreadError = new Error('network down')
    const block = await sendBlocked(opp)
    expect(block.code).toBe('thread_unreadable')
    expect(block.effect).toBe('hold')
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(publishCalls()).toBe(0)
  })
})

describe('SendGate (c): threads the connector could not read completely', () => {
  it('holds the send instead of concluding that no reply exists', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.markIncomplete('d1')

    const block = await sendBlocked(opp)

    expect(block.code).toBe('thread_incomplete')
    expect(block.effect).toBe('hold')
    expect(block.reasons.join(' ')).toContain('The thread is too large to check for an existing reply')
    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.card(opp.id).approval).not.toBeNull()
  })

  it('still stops when a reply of the account is visible in the part that was read', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.markIncomplete('d1')
    world.connector.addComment('d1', { externalId: 'manual', parentExternalId: commentOf(opp).externalId, author: 'Brand_Account' })
    expect((await sendBlocked(opp)).code).toBe('already_replied')
  })

  it('does not cancel for a comment that is merely missing from a partial read, and sends once the thread reads fully', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.markIncomplete('d1')
    world.connector.removeComment('d1', commentOf(opp).externalId) // not visible in the partial snapshot
    const block = await sendBlocked(opp)
    expect(block.code).toBe('thread_incomplete')
    expect(world.opportunity(opp.id).state).toBe('ready')

    world.connector.incompleteDiscussions.clear()
    world.connector.addComment('d1', { externalId: commentOf(opp).externalId, body: 'How does the natal chart work?' })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('holds automatic sends too, without spamming the owner', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    world.engine.on('draft.reply', JSON.stringify({ category: 'thanks', decision: 'reply', reply: 'Glad you like it, enjoy!', rationale: 'thanks', usedClaimIds: [] }))
    world.connector.addDiscussion({ externalId: 'd1' })
    world.connector.markIncomplete('d1')
    const opp = await world.newOpportunity({ body: 'Thanks, great app!' })
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.opportunity(opp.id).reason).toMatch(/too large to check/)
    expect(publishCalls()).toBe(0)
  })
})
