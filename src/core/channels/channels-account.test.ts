// Which account a channel works through: moving it to another login, and one place held by one account.
import { describe, expect, it } from 'vitest'
import { newId } from '../db/database'
import { FakeConnector } from '../testing/fake-connector'
import { connect, seedSend } from './channels-fixture'
import { makeReadyWorld, type World } from './test-helpers'

describe('channels.setAccount: a channel connected with the wrong login moves to the right one', () => {
  function seedDraft(w: World, channelId: string): void {
    const now = w.core.clock.now().toISOString()
    const opp = newId()
    w.core.db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'post', 'drafted', 'https://fake.test/r/astrology', ?, ?)").run(opp, channelId, w.productId, now, now)
    w.core.db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'hello', 'ai', ?)").run(newId(), opp, now)
  }

  it('keeps the channel with its drafts and settings, starts its abilities over and assesses it again with the new account', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    await w.call('channels.updateSettings', { channelId: channel.id, settings: { checkIntervalMin: 120 } })
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    await w.call('channels.assess', { channelId: channel.id })
    const active = await w.call('channels.activate', { channelId: channel.id })
    seedDraft(w, channel.id)
    const right = await w.addAccount('Natal Mystic brand login')
    w.fake.calls.length = 0
    w.fake.setCapability('publish_post', 'needs_user', 'This login may not post here.')

    const moved = await w.call('channels.setAccount', { channelId: channel.id, accountId: right.id })

    // Back in setup, as when an account changes how it works: nothing goes out until the owner activates it again.
    expect(moved).toMatchObject({ id: channel.id, accountId: right.id, target: 'r/astrology', url: 'https://fake.test/r/astrology', status: 'setup', mode: 'observe' })
    expect(moved.settings.checkIntervalMin).toBe(120)
    expect(moved.capabilities.find((c) => c.key === 'publish_post')).toMatchObject({ status: 'needs_user', detail: 'This login may not post here.' })
    expect(w.fake.calls).toContain('assess')
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM drafts d JOIN opportunities o ON o.id = d.opportunity_id WHERE o.channel_id = ?').get(channel.id)).toEqual({ n: 1 })
    // Activating takes a first look through the new login, its inbox included: what is there now is not taken for new.
    expect(active.baselineDoneAt).not.toBeNull()
    expect(moved.baselineDoneAt).toBeNull()
    expect(w.core.db.prepare('SELECT inbox_baseline_done_at AS at FROM channels WHERE id = ?').get(channel.id)).toEqual({ at: null })
    expect(w.changes).toContain('opportunities')
    expect(w.fake.published).toEqual([])
    const log = JSON.stringify(w.core.db.prepare("SELECT message FROM log_events WHERE source = 'channels'").all())
    expect(log).toMatch(/now works through Natal Mystic brand login \(it was Natal Mystic Reddit\).*Nothing was posted/)
  })

  it('works through the connector of the new account\'s kind, with a first look again', async () => {
    const api = new FakeConnector({ id: 'fake-api' })
    const w = await makeReadyWorld({ extra: [api] })
    const channel = await connect(w, 'r/astrology')
    w.core.db.prepare('UPDATE channels SET baseline_done_at = ? WHERE id = ?').run(w.core.clock.now().toISOString(), channel.id)
    const other = await w.addAccount('Other login')
    w.core.db.prepare("UPDATE channels SET connector_id = 'fake-api' WHERE id = ?").run(channel.id)
    const moved = await w.call('channels.setAccount', { channelId: channel.id, accountId: other.id })
    expect(moved).toMatchObject({ connectorId: 'fake', baselineDoneAt: null })
  })

  it('refuses another platform\'s account, a place the account already has for the product, and a channel with a send whose result is unknown', async () => {
    const other = new FakeConnector({ id: 'other', platform: 'other' })
    const w = await makeReadyWorld({ extra: [other] })
    const channel = await connect(w, 'r/astrology')
    const elsewhere = await w.call('accounts.create', { productId: w.productId, platform: 'other', label: 'Other platform' })
    await expect(w.call('channels.setAccount', { channelId: channel.id, accountId: elsewhere.id })).rejects.toMatchObject({ code: 'platform_mismatch', message: expect.stringMatching(/account of “other”, and this channel is on “fake”/) })

    const second = await w.addAccount('Second login')
    await w.call('channels.connect', { productId: w.productId, accountId: second.id, target: 'r/astrology' })
    expect(await w.refusal('channels.setAccount', { channelId: channel.id, accountId: second.id })).toBe('duplicate')

    const third = await w.addAccount('Third login')
    seedSend(w, channel.id, 'unknown')
    expect(await w.refusal('channels.setAccount', { channelId: channel.id, accountId: third.id })).toBe('unresolved_sends')
    expect(w.core.repos.channel(channel.id).accountId).toBe(w.account.id)
  })

  it('refuses a login whose role another login of the product plays on the platform, as connecting does', async () => {
    const w = await makeReadyWorld()
    await w.call('accounts.setRole', { accountId: w.account.id, role: { name: 'Founder', voice: '' } })
    await connect(w, 'r/astrology')
    const tarot = await w.call('channels.connect', { productId: w.productId, accountId: (await w.addAccount('Helper')).id, target: 'r/tarot' })
    const twin = await w.addAccount('Twin')
    await w.call('accounts.setRole', { accountId: twin.id, role: { name: 'founder', voice: '' } })
    expect(await w.refusal('channels.setAccount', { channelId: tarot.id, accountId: twin.id })).toBe('role_exists')
  })

  it('refuses while the platform holds a post of the channel for its time: only the account that handed it over reaches it', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    const other = await w.addAccount('Other login')
    const now = w.core.clock.now().toISOString()
    w.core.db
      .prepare("INSERT INTO platform_schedules (opportunity_id, channel_id, account_id, draft_id, approval_id, content_hash, destination, authorization_basis, request_json, publish_at, handed_at) VALUES ('o1', ?, ?, 'd1', 'a1', 'h', ?, 'user approval', '{}', ?, ?)")
      .run(channel.id, w.account.id, channel.url, now, now)
    await expect(w.call('channels.setAccount', { channelId: channel.id, accountId: other.id })).rejects.toMatchObject({ code: 'posts_held', message: expect.stringMatching(/1 post that the platform holds to publish at its time through Natal Mystic Reddit\. Take it back first/) })
    expect(w.core.repos.channel(channel.id).accountId).toBe(w.account.id)
  })

  it('refuses while a read of the channel is working with the old account', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    const other = await w.addAccount('Other login')
    w.core.db.prepare("INSERT INTO runs (id, kind, channel_id, product_id, status, started_at) VALUES ('r1', 'monitor', ?, ?, 'running', ?)").run(channel.id, w.productId, w.core.clock.now().toISOString())
    await expect(w.call('channels.setAccount', { channelId: channel.id, accountId: other.id })).rejects.toMatchObject({ code: 'busy', message: expect.stringMatching(/is being worked on/) })
  })

  it('does not come back running by itself: the scheduler forgets the old account\'s problem it would resume after', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    const other = await w.addAccount('Other login')
    w.core.db.prepare("INSERT INTO scheduler_state (channel_id, consecutive_failures, auto_resume, last_error, updated_at) VALUES (?, 0, 1, 'signed out', ?)").run(channel.id, w.core.clock.now().toISOString())
    await w.call('channels.setAccount', { channelId: channel.id, accountId: other.id })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM scheduler_state WHERE channel_id = ?').get(channel.id)).toEqual({ n: 0 })
  })

  it('refuses while the AI works with the account the channel leaves', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    const other = await w.addAccount('Other login')
    w.core.services.agent = { working: (id: string) => id === w.account.id } as unknown as NonNullable<typeof w.core.services.agent>
    expect(await w.refusal('channels.setAccount', { channelId: channel.id, accountId: other.id })).toBe('agent_running')
  })

  it('lets a login take over the role of the one it replaces in the channel: the role is played by one login after the move', async () => {
    const w = await makeReadyWorld()
    await w.call('accounts.setRole', { accountId: w.account.id, role: { name: 'Founder', voice: '' } })
    const channel = await connect(w, 'r/astrology')
    const twin = await w.addAccount('Twin')
    await w.call('accounts.setRole', { accountId: twin.id, role: { name: 'founder', voice: '' } })
    expect((await w.call('channels.setAccount', { channelId: channel.id, accountId: twin.id })).accountId).toBe(twin.id)
  })

  it('waits for the owner, saying why, when the new account cannot be assessed', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    const other = await w.addAccount('Other login')
    w.fake.assess = async () => {
      throw new Error('The page did not load.')
    }
    const moved = await w.call('channels.setAccount', { channelId: channel.id, accountId: other.id })
    // Still in setup: a failed assessment does not change the status, and nothing runs before the owner activates the channel.
    expect(moved).toMatchObject({ accountId: other.id, status: 'setup', statusDetail: expect.stringMatching(/The page did not load\..*Assess the channel again/) })
  })

  it('offers its account\'s own address only where the connector says the platform cannot tell, and refuses it elsewhere', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    expect(await w.call('channels.accountAddress', { channelId: channel.id })).toBeNull()
    await expect(w.call('channels.useAccountAddress', { channelId: channel.id })).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/names no other address that could be this channel/) })
  })

  it('leaves a channel that already uses the account as it is', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'r/astrology')
    w.fake.calls.length = 0
    expect(await w.call('channels.setAccount', { channelId: channel.id, accountId: w.account.id })).toEqual(channel)
    expect(w.fake.calls).toEqual([])
  })
})

describe('one place, one account: a key that names a place another account holds', () => {
  const holding = (identityId: string, identity = 'brand') => ({ loggedIn: true, identity, captcha: false, identityId })

  it('does not make the second account ready, says which account holds it, and keeps the holder ready', async () => {
    const w = await makeReadyWorld()
    w.fake.login = holding('42')
    expect(await w.call('accounts.checkLogin', { accountId: w.account.id })).toMatchObject({ status: 'ready' })
    const second = await w.addAccount('Second login')
    const refused = await w.call('accounts.checkLogin', { accountId: second.id })
    expect(refused).toMatchObject({ status: 'login_required', lastCheckSignal: 'Held by Natal Mystic Reddit: this key is of “brand”, which that account already holds. Save the key of another one here, or use Natal Mystic Reddit.' })
    expect(JSON.stringify(w.core.db.prepare("SELECT message FROM log_events WHERE source = 'accounts'").all())).toMatch(/Second login: Held by Natal Mystic Reddit/)
    expect(await w.call('accounts.checkLogin', { accountId: w.account.id })).toMatchObject({ status: 'ready' })
  })

  it('frees the place when the holder takes another key, or is removed; a refused key keeps it held', async () => {
    const w = await makeReadyWorld()
    w.fake.login = holding('42')
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    const second = await w.addAccount('Second login')
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    w.fake.login = holding('42')
    expect((await w.call('accounts.checkLogin', { accountId: second.id })).status).toBe('login_required')

    w.fake.login = holding('43', 'another')
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    w.fake.login = holding('42')
    expect((await w.call('accounts.checkLogin', { accountId: second.id })).status).toBe('ready')

    const third = await w.addAccount('Third login')
    expect((await w.call('accounts.checkLogin', { accountId: third.id })).status).toBe('login_required')
    await w.call('accounts.remove', { id: second.id })
    expect((await w.call('accounts.checkLogin', { accountId: third.id })).status).toBe('ready')
  })

  it('takes from an account refused a held place the place it held before: its key is no longer of that place', async () => {
    const w = await makeReadyWorld()
    w.fake.login = holding('42')
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    const second = await w.addAccount('Second login')
    w.fake.login = holding('43', 'another')
    expect((await w.call('accounts.checkLogin', { accountId: second.id })).identityUrl).toBeNull()
    expect(w.core.db.prepare('SELECT identity_id AS id FROM accounts WHERE id = ?').get(second.id)).toEqual({ id: '43' })
    w.fake.login = holding('42')
    expect(await w.call('accounts.checkLogin', { accountId: second.id })).toMatchObject({ status: 'login_required' })
    expect(w.core.db.prepare('SELECT identity_id AS id FROM accounts WHERE id = ?').get(second.id)).toEqual({ id: null })
    const third = await w.addAccount('Third login')
    w.fake.login = holding('43', 'another')
    expect((await w.call('accounts.checkLogin', { accountId: third.id })).status).toBe('ready')
  })

  it('is per platform: the same number on another platform is another place', async () => {
    const other = new FakeConnector({ id: 'other', platform: 'other' })
    const w = await makeReadyWorld({ extra: [other] })
    w.fake.login = holding('42')
    other.login = holding('42')
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    const elsewhere = await w.call('accounts.create', { productId: w.productId, platform: 'other', label: 'Other platform' })
    expect((await w.call('accounts.checkLogin', { accountId: elsewhere.id })).status).toBe('ready')
  })
})
