import { afterEach, describe, expect, it } from 'vitest'
import { newId } from '../../core/db/database'
import { FacebookPageConnector } from './connector'
import { FAKE_PAGE_TOKEN, FakeFacebook, PAGE_ID } from './fake-facebook'
import { closeWorld, world } from './facebook-fixture'

afterEach(closeWorld)

describe('a newer Page, which has two numbers', () => {
  // Facebook shows the Page at profile.php?id=<one number> and its API knows it by another, and the API cannot look up the first.
  const GRAPH_ID = '1463573286846963'
  const ADDRESS = 'https://www.facebook.com/profile.php?id=61596741765979'
  const OWN = `https://www.facebook.com/${GRAPH_ID}`
  const twoNumbers = (): FakeFacebook => Object.assign(new FakeFacebook(), { page: { id: GRAPH_ID, name: 'VIVAA' } })

  /** A Page account with the token of VIVAA, and a channel named by the Page's other number holding one draft. */
  async function unsure() {
    const w = world(twoNumbers())
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Vivaa · Facebook', access: 'api' })
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: ADDRESS, name: 'Facebook Vivaa' })
    const now = w.core.clock.now().toISOString()
    const opp = newId()
    w.core.db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'post', 'drafted', ?, ?, ?)").run(opp, channel.id, w.productId, ADDRESS, now, now)
    w.core.db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'Hello.', 'ai', ?)").run(newId(), opp, now)
    return { ...w, ready, channel }
  }

  it('is not called another Page: the assessment says Facebook cannot tell, and sending waits', async () => {
    const w = await unsure()
    expect(w.ready).toMatchObject({ status: 'ready', identity: 'VIVAA', identityUrl: OWN })
    const assessed = await w.call('channels.assess', { channelId: w.channel.id })
    const publish = assessed.capabilities.find((c) => c.key === 'publish_post')
    expect(publish).toMatchObject({ status: 'needs_user', detail: expect.stringMatching(/“VIVAA” \(https:\/\/www\.facebook\.com\/1463573286846963\) and cannot say whether .*profile\.php\?id=61596741765979 is the same Page.*“Use the account's address”/) })
    expect(publish?.detail).not.toMatch(/belongs to/)
    expect(assessed.status).toBe('needs_user')
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toEqual({ kind: 'same_place', name: 'VIVAA', url: OWN })
  })

  it('takes the Page\'s own address on the owner\'s press, keeps its name and drafts, and is then read as the Page', async () => {
    const w = await unsure()
    await w.call('channels.assess', { channelId: w.channel.id })
    const moved = await w.call('channels.useAccountAddress', { channelId: w.channel.id })
    expect(moved).toMatchObject({ id: w.channel.id, name: 'Facebook Vivaa', target: `facebook.com/${GRAPH_ID}`, url: OWN, status: 'setup' })
    expect(moved.capabilities.find((c) => c.key === 'read_posts')).toMatchObject({ status: 'verified' })
    expect(moved.capabilities.find((c) => c.key === 'publish_post')?.detail).not.toMatch(/cannot say/)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM drafts d JOIN opportunities o ON o.id = d.opportunity_id WHERE o.channel_id = ?').get(w.channel.id)).toEqual({ n: 1 })
    // Nothing was made on Facebook: the move only reads.
    expect(w.facebook.calls.filter((c) => c.method !== 'GET')).toEqual([])
    // Then there is nothing left to offer, and pressing again asks Facebook nothing.
    expect(await w.call('channels.accountAddress', { channelId: w.channel.id })).toBeNull()
    const asked = w.facebook.calls.length
    await expect(w.call('channels.useAccountAddress', { channelId: w.channel.id })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(w.facebook.calls.length).toBe(asked)
  })

  it('is never offered for another Page by name, nor for the same Page written two ways', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Page', access: 'api' })
    const other = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.facebook.com/someoneelse' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })
    expect(await w.call('channels.accountAddress', { channelId: other.id })).toBeNull()
    await expect(w.call('channels.useAccountAddress', { channelId: other.id })).rejects.toMatchObject({ code: 'invalid_input' })
    const byNumber = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: `https://www.facebook.com/profile.php?id=${PAGE_ID}` })
    expect(await w.call('channels.accountAddress', { channelId: byNumber.id })).toBeNull()
  })

  it('uses the address Facebook gives the Page, and keeps none that is not on Facebook', async () => {
    const facebook = Object.assign(new FakeFacebook(), { page: { id: GRAPH_ID, name: 'VIVAA', link: 'https://web.facebook.com/vivaa.page' } })
    const w = world(facebook)
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Vivaa · Facebook', access: 'api' })
    expect(await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })).toMatchObject({ identityUrl: 'https://web.facebook.com/vivaa.page' })
    facebook.page = { id: GRAPH_ID, name: 'VIVAA', link: 'https://example.com/vivaa' }
    expect(await w.call('accounts.checkLogin', { accountId: account.id })).toMatchObject({ status: 'ready', identityUrl: null })
  })

  it('takes the address Facebook gives a Page, facebook.com/<number>, in that form, and puts a number from profile.php back as profile.php', () => {
    const connector = new FacebookPageConnector()
    const own = { target: `facebook.com/${GRAPH_ID}`, url: OWN }
    expect(connector.normalizeTarget(`https://www.facebook.com/${GRAPH_ID}/`)).toEqual(own)
    expect(connector.normalizeTarget(`facebook.com/${GRAPH_ID}`)).toEqual(own)
    expect(connector.normalizeTarget(`https://m.facebook.com/${GRAPH_ID}?ref=share`)).toEqual(own)
    expect(connector.normalizeTarget(ADDRESS)).toEqual({ target: 'facebook.com/61596741765979', url: ADDRESS })
    expect(connector.normalizeTarget('https://www.facebook.com/people/Vivaa/61596741765979/')).toEqual({ target: 'facebook.com/61596741765979', url: ADDRESS })
  })

  it('never makes two channels of one Page: the account\'s address is refused when the product has the Page under it already', async () => {
    const w = await unsure()
    const account = w.channel.accountId
    await w.call('channels.connect', { productId: w.productId, accountId: account, target: OWN })
    await expect(w.call('channels.useAccountAddress', { channelId: w.channel.id })).rejects.toMatchObject({ code: 'duplicate' })
    expect(w.core.repos.channel(w.channel.id).url).toBe(ADDRESS)
  })

  it('lets go of the Page when its account stops working through the API: another account can then take the token', async () => {
    const w = world()
    const wrong = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Personal Boris', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: wrong.id, key: FAKE_PAGE_TOKEN })
    expect(await w.call('accounts.setAccess', { accountId: wrong.id, access: 'browser' })).toMatchObject({ access: 'browser', identityUrl: null })
    const right = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Natal Mystic · Facebook', access: 'api' })
    expect(await w.call('vault.saveApiKey', { accountId: right.id, key: FAKE_PAGE_TOKEN })).toMatchObject({ status: 'ready' })
  })

  it('belongs to one account: a second account given the same Page\'s token is not ready and names the account that holds it', async () => {
    const w = world()
    const first = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Personal Boris', access: 'api' })
    expect(await w.call('vault.saveApiKey', { accountId: first.id, key: FAKE_PAGE_TOKEN })).toMatchObject({ status: 'ready' })
    const second = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Vivaa · Facebook', access: 'api' })

    const refused = await w.call('vault.saveApiKey', { accountId: second.id, key: FAKE_PAGE_TOKEN })
    expect(refused).toMatchObject({ status: 'login_required', identityUrl: null, lastCheckSignal: expect.stringMatching(/^Held by Personal Boris: this key is of “Natal Mystic”/) })
    expect(await w.call('accounts.checkLogin', { accountId: first.id })).toMatchObject({ status: 'ready', identity: 'Natal Mystic' })

    // The token of another Page makes the second account ready.
    w.facebook.page = { id: GRAPH_ID, name: 'VIVAA' }
    expect(await w.call('accounts.checkLogin', { accountId: second.id })).toMatchObject({ status: 'ready', identity: 'VIVAA', identityUrl: OWN })
  })
})
