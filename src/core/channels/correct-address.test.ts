// "Correct the channel's address": a channel that is the owner's own place of an account, at an address that names another profile than the account
// is (live: the channel "@natalmystic.offical" of an account whose token is of "@natalmystic.official"). The offer is the server's alone; the press
// gives the channel the account's address, keeps its history and sends what was approved for the old address back to the owner.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { InstagramApiConnector } from '../../connectors/instagram/connector'
import { FAKE_IG_TOKEN, FakeInstagram } from '../../connectors/instagram/fake-instagram'
import { UniversalConnector } from '../../connectors/universal'
import { ADDRESS_CORRECTED_REASON, CORRECT_ADDRESS, correctAddressNote } from '../../shared/channel-address'
import { translateText } from '../../shared/i18n'
import { newId } from '../db/database'
import { FAKE_STORE_PLACE, FAKE_STORE_SECRET, FakeStore, byHost } from '../net/fake-s3'
import { FakeKnowledge, makeClaim } from '../pipeline/test-fixture'
import { makeTestCore, type TestCore } from '../testing/fakes'

let t: TestCore | null = null
afterEach(async () => {
  await t?.core.shutdown()
  t = null
})

const MISTYPED = 'https://www.instagram.com/natalmystic.offical/'
const OWN = 'https://www.instagram.com/natalmystic.official/'
const STRANGER = 'https://www.instagram.com/catchmyparty/'

/** A core with Instagram's API connector and the browser one, a fake Instagram whose token is of @natalmystic.official, and one product. */
function world() {
  const instagram = new FakeInstagram()
  instagram.profile = { ...instagram.profile, username: 'natalmystic.official' }
  const store = new FakeStore()
  instagram.reads = (url) => store.serves(url)
  t = makeTestCore({ connectors: [new InstagramApiConnector(), new UniversalConnector()], http: byHost({ 'graph.instagram.com': instagram, 'store.example.com': store }) })
  const core = t.core
  core.services.knowledge = Object.assign(new FakeKnowledge(), { approved: [makeClaim('c1', 'Natal Mystic builds a natal chart from your birth date, time and place.')] })
  const productId = newId()
  const now = core.clock.now().toISOString()
  core.db
    .prepare('INSERT INTO products (id, name, website_url, description, goals_json, active_passport_version_id, analysis_status, created_at, updated_at, add_site_link) VALUES (?, ?, ?, ?, json_array(), ?, ?, ?, ?, 0)')
    .run(productId, 'Natal Mystic', 'https://natalmystic.com', 'Astrology app', 'pv-1', 'complete', now, now)
  instagram.startAt(core.clock.now().getTime())
  const call = core.router.call.bind(core.router) as typeof core.router.call
  const picturePath = join(core.dataDir, 'sample.jpg')
  writeFileSync(picturePath, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]))
  const post = (channelId: string, text: string) => call('publications.create', { channelId, draft: { text, attachments: [{ name: 'sample.jpg', path: picturePath, mime: 'image/jpeg', sha256: '' }], markup: 'markdown' } })
  return { core, instagram, productId, call, post }
}

/** The live case: an account with its token saved, and a channel connected at the mistyped address; `assessed` runs the channel's check. */
async function mistyped(options: { name?: string; assessed?: boolean } = {}) {
  const w = world()
  await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })
  const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic Official', access: 'api' })
  await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_IG_TOKEN })
  const connected = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: MISTYPED, ...(options.name ? { name: options.name } : {}) })
  const channel = options.assessed === false ? connected : await w.call('channels.assess', { channelId: connected.id })
  return { ...w, account, channel }
}

/** An account that works in its browser and is known to be @natalmystic.official, with a channel at `address`. */
async function inBrowser(address: string) {
  const w = world()
  const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic in the browser' })
  w.core.db.prepare("UPDATE accounts SET identity = '@natalmystic.official' WHERE id = ?").run(account.id)
  const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: address })
  /** A post of the owner's that went out on the channel: what makes a page of another name the owner's own place. */
  const published = async (): Promise<void> => {
    const { opportunity } = await w.post(channel.id, 'Out already')
    const draft = w.core.repos.latestDraft(opportunity.id)
    const approval = newId()
    const now = w.core.clock.now().toISOString()
    w.core.db
      .prepare("INSERT INTO approvals (id, draft_id, content_hash, account_id, signed_in_identity, destination, approved_by, rule_id, approved_at) VALUES (?, ?, 'h', ?, NULL, ?, 'user', NULL, ?)")
      .run(approval, draft?.id, account.id, channel.url, now)
    w.core.db
      .prepare("INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, completed_at, authorization_basis) VALUES (?, ?, ?, ?, 'h', ?, ?, 'confirmed', ?, ?, 'user')")
      .run(newId(), opportunity.id, draft?.id, approval, account.id, channel.url, now, now)
    w.core.db.prepare("UPDATE opportunities SET state = 'confirmed' WHERE id = ?").run(opportunity.id)
  }
  return { ...w, account, channel, published }
}

describe('when the account\'s own address is offered to a channel', () => {
  it('is offered to the owner\'s own channel whose address names another profile than the account\'s token, once its check said so', async () => {
    const w = await mistyped({ assessed: false })
    // Not before the check: a token may hold several profiles, and the channel's address chooses among them.
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toBeNull()
    const assessed = await w.call('channels.assess', { channelId: w.channel.id })
    const publish = assessed.capabilities.find((c) => c.key === 'publish_post')
    expect(publish).toMatchObject({ status: 'needs_user', detail: expect.stringMatching(/the key of the profile @natalmystic\.official .*this channel is https:\/\/www\.instagram\.com\/natalmystic\.offical\/.* or press Correct the channel's address on the channel's card\.$/) })
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toEqual({ kind: 'other_profile', name: '@natalmystic.official', url: OWN })
  })

  it('is not offered when the channel is the account\'s own profile already', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic Official', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_IG_TOKEN })
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: OWN })
    await w.call('channels.assess', { channelId: channel.id })
    expect(await w.call('channels.accountAddress', { channelId: channel.id })).toBeNull()
    await expect(w.call('channels.useAccountAddress', { channelId: channel.id })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('is never offered for a stranger\'s page the product only watches', async () => {
    const w = await inBrowser(STRANGER)
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toBeNull()
    await expect(w.call('channels.useAccountAddress', { channelId: w.channel.id })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(w.core.repos.channel(w.channel.id).url).toBe(STRANGER)
  })

  it('is offered in the browser only on a page the owner publishes on, and not once a check saw the browser act as that page', async () => {
    const w = await inBrowser(MISTYPED)
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toBeNull()
    await w.published()
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toEqual({ kind: 'other_profile', name: '@natalmystic.official', url: OWN })
    // One browser may act as several profiles: a check that passed as the channel's own address proves the address is right.
    w.core.db.prepare("INSERT INTO channel_identities (channel_id, checked_at, check_passed, check_result, seen_url) VALUES (?, ?, 1, 'ok', ?)").run(w.channel.id, w.core.clock.now().toISOString(), MISTYPED)
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toBeNull()
  })
})

describe('pressing "Correct the channel\'s address"', () => {
  it('gives the channel the account\'s address, keeps its history, and sends the approved posts back to the owner with the reason', async () => {
    const w = await mistyped({ name: '@natalmystic.offical' })
    const id = w.channel.id
    const { opportunity: approved } = await w.post(id, 'Approved for the old address')
    await w.call('opportunities.approve', { id: approved.id })
    const { opportunity: planned } = await w.post(id, 'Approved and planned')
    await w.call('publications.schedule', { id: planned.id, at: new Date(w.core.clock.now().getTime() + 3 * 24 * 3_600_000).toISOString() })
    await w.call('opportunities.approve', { id: planned.id })
    const { opportunity: unapproved } = await w.post(id, 'Only a draft')
    // A post that went out to the old address: history, which the press must not rewrite.
    const { opportunity: sent } = await w.post(id, 'Sent long ago')
    await w.call('opportunities.approve', { id: sent.id })
    w.core.db.prepare("UPDATE opportunities SET state = 'confirmed' WHERE id = ?").run(sent.id)
    expect(w.core.repos.opportunity(approved.id).state).toBe('ready')
    expect(w.core.repos.opportunity(planned.id)).toMatchObject({ state: 'ready', scheduledAt: expect.any(String) })
    // What the account checks kept of the old address.
    w.core.db.prepare("INSERT INTO channel_identities (channel_id, place_name, checked_at, check_passed, check_result) VALUES (?, 'Old page', ?, 0, 'stopped')").run(id, w.core.clock.now().toISOString())
    w.core.db.prepare("INSERT INTO channel_places (channel_id, address, how, learned_at) VALUES (?, 'https://www.instagram.com/old.place/', 'seen', ?)").run(id, w.core.clock.now().toISOString())

    const moved = await w.call('channels.useAccountAddress', { channelId: id })
    // The same channel at the account's address; the name that only repeated the mistyped handle is gone, and the check now passes.
    expect(moved).toMatchObject({ id, target: '@natalmystic.official', url: OWN, name: null })
    expect(moved.capabilities.find((c) => c.key === 'read_posts')).toMatchObject({ status: 'verified' })
    expect(moved.capabilities.find((c) => c.key === 'publish_post')?.detail).toMatch(/^Posts go out as @natalmystic\.official/)
    expect(await w.call('channels.accountAddress', { channelId: id })).toBeNull()
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(id)).toEqual({ n: 4 })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM drafts d JOIN opportunities o ON o.id = d.opportunity_id WHERE o.channel_id = ?').get(id)).toEqual({ n: 4 })

    // Approved and not sent: back to the owner, with the reason; the planned time stays, the approval for the old address is void.
    for (const opp of [approved, planned]) {
      expect(w.core.repos.opportunity(opp.id)).toMatchObject({ state: 'draft', reason: ADDRESS_CORRECTED_REASON, destination: OWN })
      const draft = w.core.repos.latestDraft(opp.id)
      expect(draft && w.core.repos.activeApproval(draft.id)).toBeNull()
    }
    expect(w.core.repos.opportunity(planned.id).scheduledAt).not.toBeNull()
    expect(w.core.db.prepare('SELECT invalid_reason AS reason FROM approvals a JOIN drafts d ON d.id = a.draft_id WHERE d.opportunity_id = ?').get(approved.id)).toEqual({ reason: ADDRESS_CORRECTED_REASON })
    // A draft nobody approved only names the new address; it was waiting for the owner already.
    expect(w.core.repos.opportunity(unapproved.id)).toMatchObject({ state: 'draft', destination: OWN })
    expect(w.core.repos.opportunity(unapproved.id).reason).not.toBe(ADDRESS_CORRECTED_REASON)
    // What was sent is as it was: its address and its approval.
    expect(w.core.repos.opportunity(sent.id)).toMatchObject({ state: 'confirmed', destination: MISTYPED })
    const sentDraft = w.core.repos.latestDraft(sent.id)
    expect(sentDraft && w.core.repos.activeApproval(sentDraft.id)).toMatchObject({ destination: MISTYPED })
    // Nothing a check learned at the old address is kept.
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM channel_identities WHERE channel_id = ?').get(id)).toEqual({ n: 0 })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM channel_places WHERE channel_id = ?').get(id)).toEqual({ n: 0 })
    // The press only reads Instagram: nothing was posted.
    expect(w.instagram.calls.filter((c) => c.method === 'POST')).toEqual([])

    // Approving again covers the new address, and only then is the post ready.
    await w.call('opportunities.approve', { id: approved.id })
    const again = w.core.repos.latestDraft(approved.id)
    expect(w.core.repos.opportunity(approved.id).state).toBe('ready')
    expect(again && w.core.repos.activeApproval(again.id)).toMatchObject({ destination: OWN })
  })

  it('keeps a name the owner gave the channel', async () => {
    const w = await mistyped({ name: 'Natal Mystic Official @instagram' })
    expect(await w.call('channels.useAccountAddress', { channelId: w.channel.id })).toMatchObject({ target: '@natalmystic.official', url: OWN, name: 'Natal Mystic Official @instagram' })
  })

  it('is refused when another channel of the product has that address already, and changes nothing', async () => {
    const w = await mistyped()
    await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: OWN })
    await expect(w.call('channels.useAccountAddress', { channelId: w.channel.id })).rejects.toMatchObject({ code: 'duplicate', message: expect.stringMatching(/already/) })
    expect(w.core.repos.channel(w.channel.id)).toMatchObject({ url: MISTYPED, target: '@natalmystic.offical' })
  })

  it('is refused when a channel of another account of the product has that address', async () => {
    const w = await mistyped()
    const other = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'The same profile in the browser' })
    const twin = await w.call('channels.connect', { productId: w.productId, accountId: other.id, target: OWN, name: 'Watched in the browser' })
    await expect(w.call('channels.useAccountAddress', { channelId: w.channel.id })).rejects.toMatchObject({
      code: 'duplicate',
      message: `${twin.url} is already the address of Watched in the browser, another channel of this product, so this channel cannot take it.`
    })
    expect(w.core.repos.channel(w.channel.id).url).toBe(MISTYPED)
  })
})

describe('the sentence beside the button', () => {
  it('is said in Russian, with the button, the reason of a returned post and the refusal', () => {
    expect(translateText(correctAddressNote(MISTYPED, { name: '@natalmystic.official', url: OWN }), 'ru')).toBe(
      `Адрес канала — ${MISTYPED}, а аккаунт — @natalmystic.official (${OWN}). По нажатию кнопки канал станет ${OWN}: его история останется, а посты, одобренные для старого адреса, снова будут ждать вашего одобрения.`
    )
    expect(translateText(CORRECT_ADDRESS, 'ru')).toBe('Исправить адрес канала')
    expect(translateText(ADDRESS_CORRECTED_REASON, 'ru')).toBe('Адрес канала исправлен; одобрите снова.')
    expect(translateText(`${OWN} is already the address of Watched in the browser, another channel of this product, so this channel cannot take it.`, 'ru')).toBe(
      `${OWN} — уже адрес канала «Watched in the browser» этого продукта, поэтому этот канал не может его взять.`
    )
  })

  it('says both addresses and what the press does', () => {
    expect(correctAddressNote(MISTYPED, { name: '@natalmystic.official', url: OWN })).toBe(
      `The channel's address is ${MISTYPED}, and the account is @natalmystic.official (${OWN}). Pressing the button makes the channel ${OWN}: its history stays, and posts approved for the old address wait for your approval again.`
    )
  })
})
