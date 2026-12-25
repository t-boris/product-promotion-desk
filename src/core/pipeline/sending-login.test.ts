// Sending and the login of the account: who is signed in, a login that is lost, and a channel moved to another login.

import { afterEach, describe, expect, it } from 'vitest'
import { sendingHelpers } from './sending-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { sending, publishCalls, sendBlocked } = sendingHelpers(() => world)

describe('SendGate: the approval is bound to who is signed in', () => {
  const setIdentity = (identity: string | null): void => void world.core.db.prepare('UPDATE accounts SET identity = ? WHERE id = ?').run(identity, world.account.id)

  it('refuses to send after the signed-in identity changed, saying exactly why, and needs a new approval', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const approvalId = world.card(opp.id).approval!.id
    expect(world.store.approvalIdentity(approvalId)).toBe('brand_account')

    setIdentity('someone_else')
    const block = await sendBlocked(opp)

    expect(block.code).toBe('identity_changed')
    expect(block.effect).toBe('review')
    expect(block.reasons.join(' ')).toContain('the signed-in identity changed; approve again')
    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.card(opp.id).approval).toBeNull()

    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect(world.store.approvalIdentity(world.card(opp.id).approval!.id)).toBe('someone_else')
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('also refuses when the identity was lost, or confirmed after the approval was given without one', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    setIdentity(null)
    expect((await sendBlocked(opp)).code).toBe('identity_changed')

    // Approved while no identity was known; the identity then gets confirmed.
    await world.core.router.call('opportunities.approve', { id: opp.id })
    expect(world.store.approvalIdentity(world.card(opp.id).approval!.id)).toBeNull()
    setIdentity('brand_account')
    const block = await sendBlocked(opp)
    expect(block.code).toBe('identity_changed')
    expect(block.reasons.join(' ')).toContain('the signed-in identity changed; approve again')
    expect(publishCalls()).toBe(0)
  })

  it('does not treat a different spelling of the same identity as a different login', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    setIdentity('u/BRAND_Account')
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('keeps the generic reason when something else than the identity changed', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.core.db.prepare('UPDATE drafts SET text = ? WHERE opportunity_id = ?').run('sneaky different text', opp.id)
    expect((await sendBlocked(opp)).code).toBe('approval_stale')
  })

  it('binds an automatic approval to the identity as well', async () => {
    world = makeWorld({ mode: 'auto', settings: { autoCategories: ['thanks', 'faq'] } })
    world.engine.on('draft.reply', JSON.stringify({ category: 'thanks', decision: 'reply', reply: 'Glad you like it, enjoy!', rationale: 'thanks', usedClaimIds: [] }))
    const opp = await world.newOpportunity({ body: 'Thanks, great app!' })
    world.core.settings.setRaw('automation.paused', true)
    await world.drafting.processChannel(world.channel.id)
    expect(world.opportunity(opp.id).state).toBe('ready')

    setIdentity('someone_else')
    world.core.settings.setRaw('automation.paused', false)
    await world.drafting.processChannel(world.channel.id)

    expect(publishCalls()).toBe(0)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
    expect(world.opportunity(opp.id).reason).toContain('the signed-in identity changed; approve again')
  })
})

describe('a send that fails because the account is not signed in (REQ-005)', () => {
  const loginProblem = () => ({ loggedIn: false, identity: null, captcha: false })
  const changes = (): string[] => {
    const scopes: string[] = []
    world.core.events.subscribe((e) => {
      if (e.type === 'changed') scopes.push(e.scope)
    })
    return scopes
  }

  it('suspends the account and keeps the approved item instead of returning it to review on every tick', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const scopes = changes()
    world.connector.publishScript.push({ kind: 'fail', error: 'You are not signed in to the site' })
    world.connector.login = loginProblem()

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(world.core.repos.account(world.account.id).status).toBe('login_required')
    expect(world.refresh().status).toBe('needs_user')
    expect(world.refresh().statusDetail).toMatch(/signed out/)
    expect(scopes).toEqual(expect.arrayContaining(['accounts', 'attention']))
    const after = world.opportunity(opp.id)
    expect(after.state).toBe('ready')
    expect(after.reason).toMatch(/Sending is paused: account .* is signed out/)
    expect(world.card(opp.id).approval).not.toBeNull()

    // Later ticks do not try again, and nothing is sent until the owner has signed in.
    for (let i = 0; i < 3; i++) expect((await sendBlocked(world.opportunity(opp.id))).code).toBe('unavailable')
    expect(publishCalls()).toBe(1)

    world.core.db.prepare("UPDATE accounts SET status = 'ready' WHERE id = ?").run(world.account.id)
    world.connector.login = { loggedIn: true, identity: 'brand_account', captcha: false }
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('recognises a CAPTCHA the same way', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'fail', error: 'CAPTCHA required before posting' })
    world.connector.login = { loggedIn: true, identity: 'brand_account', captcha: true }
    await sending().send(opp.id)
    expect(world.core.repos.account(world.account.id).status).toBe('captcha')
    expect(world.opportunity(opp.id).state).toBe('ready')
  })

  it('treats an exception named like a login problem as an unknown result AND suspends the account', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'throw', error: Object.assign(new Error('redirected'), { name: 'LoginRequiredError' }) })
    world.connector.login = loginProblem()

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    expect(world.core.repos.account(world.account.id).status).toBe('login_required')
    expect(world.refresh().status).toBe('needs_user')
  })

  it('believes a login-sounding failure only when the login check agrees', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'fail', error: 'Session expired while posting' })

    const action = await sending().send(opp.id) // the login check says the account is signed in

    expect(action.state).toBe('failed')
    expect(world.core.repos.account(world.account.id).status).toBe('ready')
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
  })

  it('does not look at the login for an ordinary failure', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'fail', error: 'Rate limit exceeded' })
    const before = world.connector.calls.filter((c) => c === 'checkLogin').length
    await sending().send(opp.id)
    expect(world.connector.calls.filter((c) => c === 'checkLogin').length).toBe(before)
    expect(world.opportunity(opp.id).state).toBe('awaiting_approval')
  })
})

describe('a channel moved to another login (channels.setAccount)', () => {
  it('sends nothing before it is activated again nor anything the old login was approved for; approved again, it sends through the new login', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const other = world.addAccount({ label: 'Other', identity: 'other_acc' })

    const moved = await world.core.router.call('channels.setAccount', { channelId: world.channel.id, accountId: other.id })
    expect(moved).toMatchObject({ accountId: other.id, status: 'setup' })
    const stale = await sendBlocked(world.opportunity(opp.id))
    expect(stale.code).toBe('approval_stale')

    // Approved again for the new login, it still waits for the owner to activate the moved channel.
    await world.core.router.call('opportunities.approve', { id: opp.id })
    await expect(sending().send(opp.id)).rejects.toThrow(/not been activated/)
    expect(publishCalls()).toBe(0)

    world.core.db.prepare("UPDATE channels SET status = 'active' WHERE id = ?").run(world.channel.id)
    const action = await sending().send(opp.id)
    expect(action).toMatchObject({ state: 'confirmed', accountId: other.id })
    expect(publishCalls()).toBe(1)
  })

  it('still counts the replies the old login sent as the old login\'s: the new login does not speak in a discussion the old one spoke in', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    const old = world.channel.accountId
    const other = world.addAccount({ label: 'Other', identity: 'other_acc' })
    await world.core.router.call('channels.setAccount', { channelId: world.channel.id, accountId: other.id })

    const discussion = world.core.repos.discussion(world.opportunity(opp.id).discussionId as string)
    const ask = (accountId: string) => world.store.otherLoginSpeaking({ productId: world.product.id, platform: 'fake', discussionExternalId: discussion.externalId, accountId })
    expect(ask(other.id)?.id).toBe(opp.id)
    expect(ask(old)).toBeNull()
    // The sent reply is still shown as the old login's words.
    expect(world.card(opp.id).accountLabel).toMatch(/^Main\b/)
    // A comment the old login (a login of the library, not the product's own) writes there later by hand is still the product's, not a stranger's to answer.
    world.core.db.prepare('UPDATE accounts SET product_id = NULL WHERE id = ?').run(old)
    expect(world.store.productAccounts(world.product.id, other.id).map((a) => a.id)).toContain(old)
  })

  it('still shows the review queue when the old login is removed after the move: its sent reply is from a removed account', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    const old = world.channel.accountId
    const other = world.addAccount({ label: 'Other', identity: 'other_acc' })
    await world.core.router.call('channels.setAccount', { channelId: world.channel.id, accountId: other.id })
    await world.core.router.call('accounts.remove', { id: old })

    expect(world.card(opp.id).accountLabel).toBe('(removed account)')
    const listed = await world.core.router.call('opportunities.list', { productId: world.product.id })
    expect(listed.map((c) => c.opportunity.id)).toContain(opp.id)
  })

  it('counts a reply whose send failed as the current login\'s: nothing was said by the old one', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.connector.publishScript.push({ kind: 'fail', error: 'rejected by the site' })
    expect((await sending().send(opp.id)).state).toBe('failed')
    const old = world.channel.accountId
    const other = world.addAccount({ label: 'Other', identity: 'other_acc' })
    await world.core.router.call('channels.setAccount', { channelId: world.channel.id, accountId: other.id })

    const discussion = world.core.repos.discussion(world.opportunity(opp.id).discussionId as string)
    const ask = (accountId: string) => world.store.otherLoginSpeaking({ productId: world.product.id, platform: 'fake', discussionExternalId: discussion.externalId, accountId })
    expect(ask(other.id)).toBeNull()
    expect(ask(old)?.id).toBe(opp.id)
    expect(world.card(opp.id).accountLabel).toMatch(/^Other\b/)
  })
})
