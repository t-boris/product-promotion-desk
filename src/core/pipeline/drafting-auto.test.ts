// Restricted automatic replies (REQ-003 criterion 4): when a reply may go out without the owner, and what always holds it back.

import { afterEach, describe, expect, it } from 'vitest'
import type { CommentCategory } from '../../shared/types'
import { ResearchRead } from '../research/intake'
import { AUTO, draftingTools, reply } from './drafting-fixture'
import { SendGate } from './gate'
import { contentHash } from './hash'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { publishCalls, discovered } = draftingTools(() => world)

describe('restricted automatic replies (REQ-003 criterion 4)', () => {
  const thanks = (extra: Partial<Parameters<typeof reply>[0]> = {}) => reply({ category: 'thanks', reply: 'Glad you like it, enjoy!', rationale: 'A thank-you', usedClaimIds: [], ...extra })

  // R124: what the other person wrote in a research-kept thread is stored as a marker; the AI is not asked to answer a marker.
  it('writes no AI draft from the omitted-text marker in a research-kept thread, and the owner can still write the reply', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks())
    const opp = await discovered('Thanks, this is great!')
    const address = 'https://forum.test/threads/party-costs'
    world.core.db.prepare('UPDATE discussions SET external_id = ? WHERE id = ?').run(address, opp.discussionId)
    const study = await world.core.router.call('research.create', { productId: world.channel.productId, question: 'What did parents pay for?' })
    world.core.services.researchEvidence!.intake({ productId: study.productId, studyId: study.id }, [
      { url: address, origin: 'web_search', summary: 'A family hired a cleaner.', relevance: 'A purchase.', source: ResearchRead.seal('We paid somebody to tidy up after the party at home.') }
    ])
    // Keeping the thread for research left only a marker of what the other person wrote.
    expect(world.core.repos.comment(opp.commentId as string).body).toBe('[source text omitted]')
    const reason = 'The text of this conversation is kept out for research, so the AI wrote no draft. Write the reply yourself.'

    const summary = await world.drafting.processChannel(world.channel.id)

    expect(summary).toEqual({ prepared: 0, autoSent: 0, needsUser: 1 })
    expect(world.engine.calls.filter((task) => task.label === 'draft.reply')).toEqual([])
    expect(world.opportunity(opp.id)).toMatchObject({ state: 'needs_user', reason })
    expect(world.core.repos.latestDraft(opp.id)).toBeFalsy()
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM approvals').get()).toEqual({ n: 0 })
    expect(publishCalls()).toBe(0)
    // Asking for a draft by hand gives the same answer, still without the AI.
    await world.core.router.call('opportunities.prepareDraft', { id: opp.id }).catch(() => undefined)
    expect(world.engine.calls.filter((task) => task.label === 'draft.reply')).toEqual([])
    expect(world.opportunity(opp.id)).toMatchObject({ state: 'needs_user', reason })
    // The owner writes the reply; an automatic approval of it is still refused.
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Thank you!' } })
    const draft = world.core.repos.latestDraft(opp.id)!
    expect(draft.text).toBe('Thank you!')
    const comment = world.core.repos.comment(opp.commentId as string)
    world.store.insertApproval({ draftId: draft.id, contentHash: contentHash(draft, world.account, comment.url, 'fake'), accountId: world.account.id, identity: world.account.identity, destination: comment.url, approvedBy: 'auto_rule', ruleId: 'auto:thanks:v1' })
    world.store.updateOpportunity(opp.id, { state: 'ready' })
    const decision = await new SendGate(world.core, world.store).authorize({ opportunityId: opp.id, automatic: true })
    expect(JSON.stringify(decision)).toContain('Automatic replies are disabled for research threads.')
    expect(publishCalls()).toBe(0)
  })

  it('sends an enabled "thanks" reply through the gate with an automatic approval and the rule as basis', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks())
    const opp = await discovered('Thanks, this is great!')

    const summary = await world.drafting.processChannel(world.channel.id)

    expect(summary).toEqual({ prepared: 1, autoSent: 1, needsUser: 0 })
    expect(publishCalls()).toBe(1)
    expect(world.opportunity(opp.id).state).toBe('confirmed')
    const draft = world.core.repos.latestDraft(opp.id)!
    const approval = world.core.db.prepare('SELECT approved_by, rule_id, content_hash FROM approvals WHERE draft_id = ?').get(draft.id) as { approved_by: string; rule_id: string; content_hash: string }
    expect(approval.approved_by).toBe('auto_rule')
    expect(approval.rule_id).toBe('auto:thanks:v1')
    const action = world.core.repos.lastAction(opp.id)!
    expect(action.state).toBe('confirmed')
    expect(action.authorizationBasis).toBe('auto rule auto:thanks:v1')
    expect(action.contentHash).toBe(approval.content_hash)
  })

  it('sends an enabled factual answer that is fully supported by approved claims', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }))
    const opp = await discovered('Does it work on Android?')

    await world.drafting.processChannel(world.channel.id)

    expect(world.opportunity(opp.id).state).toBe('confirmed')
    expect(world.core.repos.lastAction(opp.id)?.authorizationBasis).toBe('auto rule auto:faq:v1')
  })

  it('queues for approval instead when the category is not enabled on the channel', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks'] } })
    world.engine.on('draft.reply', reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }))
    const opp = await discovered('Does it work on Android?')

    await world.drafting.processChannel(world.channel.id)

    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toMatch(/not enabled/)
    expect(publishCalls()).toBe(0)
  })

  it.each<[CommentCategory]>([['complaint'], ['criticism'], ['purchase_interest'], ['spam'], ['irrelevant']])('always sends %s to the owner, even in automatic mode with everything enabled', async (category) => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', reply({ category, reply: 'We are sorry to hear that.', usedClaimIds: ['c1'] }))
    const opp = await discovered('Honestly this was disappointing')

    await world.drafting.processChannel(world.channel.id)

    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toMatch(/always reviewed by you/)
    expect(publishCalls()).toBe(0)
    expect(world.card(opp.id).approval).toBeNull()
  })

  it('sends comments about refunds or discounts to the owner even when the AI calls them a factual question', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', reply({ category: 'product_question', reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }))
    const opp = await discovered('Does it work on Android? Also can I get a discount or a refund?')

    await world.drafting.processChannel(world.channel.id)

    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toMatch(/sensitive/)
    expect(publishCalls()).toBe(0)
  })

  it('never sends ambiguous requests: the AI asks the owner instead', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', reply({ decision: 'ask_user', reply: '', rationale: 'Unclear what is being asked', usedClaimIds: [] }))
    const opp = await discovered('hmm what about the thing?')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('needs_user')
    expect(publishCalls()).toBe(0)
  })

  it('does not send a factual answer that lacks approved support', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', reply({ reply: 'Yes it does!', usedClaimIds: [] }))
    const opp = await discovered('Does it work offline?')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('needs_user')
    expect(publishCalls()).toBe(0)
  })

  it('does not send automatically before replying has been verified by an approved manual reply', async () => {
    world = makeWorld({ ...AUTO, capabilities: makeWorldCapabilities('needs_check') })
    world.engine.on('draft.reply', thanks())
    const opp = await discovered('Thanks!')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toMatch(/not been verified/)
    expect(publishCalls()).toBe(0)
  })

  it('goes through the same gate: a paused automation holds the reply and a later pass sends it', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks())
    const opp = await discovered('Thanks!')
    world.core.settings.setRaw('automation.paused', true)

    const held = await world.drafting.processChannel(world.channel.id)

    expect(held.autoSent).toBe(0)
    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.opportunity(opp.id).reason).toMatch(/Automation is paused/)

    world.core.settings.setRaw('automation.paused', false)
    const resumed = await world.drafting.processChannel(world.channel.id)
    expect(resumed.autoSent).toBe(1)
    expect(world.opportunity(opp.id).state).toBe('confirmed')
  })

  it('respects the channel limits for automatic replies', async () => {
    world = makeWorld({ ...AUTO, settings: { autoCategories: ['thanks', 'faq'], limits: { perHour: 1, perDay: 5 } } })
    world.engine.on('draft.reply', thanks())
    const first = await discovered('Thanks one!')
    const second = await discovered('Thanks two!')

    const summary = await world.drafting.processChannel(world.channel.id)

    expect(summary.autoSent).toBe(1)
    expect(publishCalls()).toBe(1)
    const states = [world.opportunity(first.id).state, world.opportunity(second.id).state].sort()
    expect(states).toEqual(['confirmed', 'ready'])
  })

  it('does not send when the user already answered by hand, and cancels with the reason', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', async () => {
      // The owner replies manually while the AI is still thinking.
      world.connector.addComment('d1', { externalId: 'manual', parentExternalId: world.core.repos.comment(opp.commentId as string).externalId, author: 'Brand_Account', body: 'handled' })
      return thanks()
    })
    const opp = await discovered('Thanks!')

    await world.drafting.processChannel(world.channel.id)

    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('cancelled')
    expect(world.opportunity(opp.id).reason).toMatch(/already replied/)
  })

  it('returns held automatic approvals to review when the channel leaves automatic mode or they waited too long', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks())
    const stale = await discovered('Thanks a!')
    world.core.settings.setRaw('automation.paused', true)
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(stale.id).state).toBe('ready')

    world.clock.advance(25 * 3_600_000)
    world.core.settings.setRaw('automation.paused', false)
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(stale.id).state).toBe('awaiting_approval')
    expect(world.opportunity(stale.id).reason).toMatch(/waited too long/)
    expect(publishCalls()).toBe(0)

    const modeChange = await discovered('Thanks b!')
    world.core.settings.setRaw('automation.paused', true)
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(modeChange.id).state).toBe('ready')
    world.setMode(world.channel.id, 'approval')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(modeChange.id).state).toBe('awaiting_approval')
    expect(world.opportunity(modeChange.id).reason).toMatch(/no longer in automatic mode/)
  })

  it('never sends on an explicit "prepare draft" request, even in automatic mode', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks())
    const opp = await discovered('Thanks!')

    const card = await world.core.router.call('opportunities.prepareDraft', { id: opp.id })

    expect(card.opportunity.state).toBe('awaiting_approval')
    expect(card.draft?.author).toBe('ai')
    expect(publishCalls()).toBe(0)
  })
})

describe('automatic replies do not lean on the AI\'s own label (REQ-003 criterion 4)', () => {
  const SPANISH_REFUND = 'Quiero que me devuelvan mi dinero ahora mismo'
  type Case = { name: string; comment: string; answer: string; state: 'awaiting_approval' | 'needs_user'; reason: RegExp }
  const thanks = (text: string, extra: Partial<Parameters<typeof reply>[0]> = {}) => reply({ category: 'thanks', reply: text, rationale: 'thanks', usedClaimIds: [], ...extra })
  const cases: Case[] = [
    { name: 'a shortened link in a thank-you', comment: 'Thanks, great app!', answer: thanks('Glad you like it! More at bit.ly/x'), state: 'needs_user', reason: /bit\.ly/ },
    { name: 'a markdown link to another site in a thank-you', comment: 'Thanks, great app!', answer: thanks('Glad you like it! [More](shady.pl/x)'), state: 'needs_user', reason: /shady\.pl/ },
    { name: 'a bare domain in a factual answer', comment: 'Does it work on Android?', answer: reply({ reply: 'Visit example.co for Android and iPhone', usedClaimIds: ['c2'] }), state: 'needs_user', reason: /example\.co/ },
    { name: 'an amount in a thank-you', comment: 'Thanks a lot!', answer: thanks('Glad you like it, only $5 a month!'), state: 'needs_user', reason: /price/ },
    { name: 'a digit in a thank-you', comment: 'Thanks a lot!', answer: thanks('Glad you like it, enjoy version 2'), state: 'awaiting_approval', reason: /number or an amount/ },
    { name: 'an answer the cited claim does not support', comment: 'Does it work on Android?', answer: reply({ reply: 'It works on Android and gives lifelong coaching sessions', usedClaimIds: ['c2'] }), state: 'awaiting_approval', reason: /goes beyond what the cited claims say/ },
    { name: 'a non-English answer with no overlap with the (English) claims', comment: SPANISH_REFUND, answer: reply({ category: 'product_question', reply: 'Le devolveremos su dinero hoy mismo', usedClaimIds: ['c2'] }), state: 'awaiting_approval', reason: /goes beyond what the cited claims say/ },
    { name: 'a comment that contains a link', comment: 'Does it work on Android? See https://rival.example/app', answer: reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }), state: 'awaiting_approval', reason: /comment contains a link/ },
    { name: 'a very long comment', comment: `Does it work on Android? ${'And I have lots more to say about it. '.repeat(25)}`, answer: reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }), state: 'awaiting_approval', reason: /comment is long/ },
    { name: 'a thank-you for a comment that asks something', comment: 'Thanks! Can you also cancel my order?', answer: thanks('Glad you like it!'), state: 'awaiting_approval', reason: /asks a question|sensitive/ },
    { name: 'a thank-you that cites product facts', comment: 'Thanks, nice!', answer: thanks('Glad you like it, it works on iPhone and Android', { usedClaimIds: ['c2'] }), state: 'awaiting_approval', reason: /plain thank-you/ }
  ]

  it.each(cases)('keeps $name away from the platform', async ({ comment, answer, state, reason }) => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', answer)
    const opp = await discovered(comment)

    await world.drafting.processChannel(world.channel.id)

    const after = world.opportunity(opp.id)
    expect(publishCalls()).toBe(0)
    expect(after.state).toBe(state)
    expect(after.reason).toMatch(reason)
    expect(world.card(opp.id).approval).toBeNull()
  })

  it('still sends the plain cases, so the guards do not just block everything', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanks('Glad you like it, enjoy!'))
    const a = await discovered('Thanks, great app!')
    world.engine.on('draft.reply', reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] }))
    const b = await discovered('Does it work on Android?')
    // Distinct drafting passes: the script is per label, so run them one after the other.
    world.engine.on('draft.reply', (task) => (task.prompt.includes('Thanks, great app!') ? thanks('Glad you like it, enjoy!') : reply({ reply: 'It works on iPhone and Android.', usedClaimIds: ['c2'] })))
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(a.id).state).toBe('confirmed')
    expect(world.opportunity(b.id).state).toBe('confirmed')
  })
})

describe('automatic replies need a tool-free engine', () => {
  const REASON = 'Automatic replies need a tool-free AI engine; the selected engine can use tools, so this reply waits for you'
  const thanksAnswer = reply({ category: 'thanks', reply: 'Glad you like it, enjoy!', rationale: 'thanks', usedClaimIds: [] })

  it('queues an otherwise eligible reply for approval when the engine can use tools', async () => {
    world = makeWorld(AUTO)
    world.engine.toolFree = false
    world.engine.on('draft.reply', thanksAnswer)
    const opp = await discovered('Thanks, great app!')

    const summary = await world.drafting.processChannel(world.channel.id)

    expect(summary).toEqual({ prepared: 1, autoSent: 0, needsUser: 0 })
    expect(publishCalls()).toBe(0)
    const after = world.opportunity(opp.id)
    expect(after.state).toBe('awaiting_approval')
    expect(after.reason).toBe(REASON)
    expect(world.card(opp.id).approval).toBeNull()
  })

  it('sends the very same reply when the engine is tool-free', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanksAnswer)
    const opp = await discovered('Thanks, great app!')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('confirmed')
  })

  it('does not affect channels that never send without you', async () => {
    world = makeWorld({ mode: 'approval' })
    world.engine.toolFree = false
    world.engine.on('draft.reply', thanksAnswer)
    const opp = await discovered('Thanks, great app!')
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toBe('')
  })

  it('takes back an automatic approval that is still waiting when the selected engine can use tools', async () => {
    world = makeWorld(AUTO)
    world.engine.on('draft.reply', thanksAnswer)
    const opp = await discovered('Thanks, great app!')
    world.core.settings.setRaw('automation.paused', true)
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('ready')

    world.engine.toolFree = false
    world.core.settings.setRaw('automation.paused', false)
    await world.drafting.processChannel(world.channel.id)

    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toBe(REASON)
    expect(world.card(opp.id).approval).toBeNull()
    expect(publishCalls()).toBe(0)
  })
})

function makeWorldCapabilities(status: 'needs_check') {
  return ['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics', 'rules'].map((key) => ({ key: key as never, status, detail: '', checkedAt: null }))
}
