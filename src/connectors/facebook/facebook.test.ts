import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { newId } from '../../core/db/database'
import { FakeKnowledge, makeClaim } from '../../core/pipeline/test-fixture'
import { makeTestCore, type TestCore } from '../../core/testing/fakes'
import { apiKeyKey } from '../../core/vault'
import type { MonitorService, SendingService } from '../../core/services'
import type { PublishRequest } from '../../core/ports'
import { guideSteps } from '../../shared/connection-guide'
import { renderForPlatform, sendProblems } from '../../shared/post-format'
import { contentHash } from '../../core/pipeline/hash'
import { UniversalConnector } from '../universal'
import { FacebookPageConnector, pageOf, parseExternalId } from './connector'
import { FAKE_PAGE_TOKEN, FAKE_USER_TOKEN, FakeFacebook, PAGE_ID } from './fake-facebook'

let t: TestCore | null = null
afterEach(async () => {
  await t?.core.shutdown()
  t = null
})

const PAGE_URL = 'https://www.facebook.com/natalmystic'

/** A core with the Facebook Page connector and a fake Graph API behind the network port; one product. */
function world(facebook = new FakeFacebook()) {
  t = makeTestCore({ connectors: [new FacebookPageConnector(), new UniversalConnector()], http: facebook })
  const core = t.core
  core.services.knowledge = Object.assign(new FakeKnowledge(), { approved: [makeClaim('c1', 'Natal Mystic builds a natal chart from your birth date, time and place.')] })
  const productId = newId()
  const now = core.clock.now().toISOString()
  core.db
    .prepare('INSERT INTO products (id, name, website_url, description, goals_json, active_passport_version_id, analysis_status, created_at, updated_at, add_site_link) VALUES (?, ?, ?, ?, json_array(), ?, ?, ?, ?, 0)')
    .run(productId, 'Natal Mystic', 'https://natalmystic.com', 'Astrology app', 'pv-1', 'complete', now, now)
  facebook.nowMs = core.clock.now().getTime()
  return { core, facebook, productId, secrets: t.secrets, clock: t.clock, call: core.router.call.bind(core.router) as typeof core.router.call }
}

/** A Page account with its token saved and the Page connected, assessed and active. */
async function connected(facebook = new FakeFacebook()) {
  const w = world(facebook)
  const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Natal Mystic Page', access: 'api' })
  const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })
  const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: PAGE_URL })
  await w.call('channels.assess', { channelId: channel.id })
  const active = await w.call('channels.activate', { channelId: channel.id })
  const { connector, ctx } = w.core.connectorContext(active.id)
  const loose = { ...ctx, tickets: { assertValid: () => undefined } }
  const ticket = { id: 't', actionId: 'a', contentHash: 'h', accountId: ready.id, destination: active.url, expiresAt: 0, signature: '' }
  const send = (request: Partial<PublishRequest>) => connector.publish(loose, ticket, { kind: 'post', destination: active.url, parentExternalId: null, title: null, text: '', link: null, attachments: [], ...request })
  return { ...w, account: ready, channel: active, connector, ctx, send, sending: w.core.services.sending as SendingService, monitor: w.core.services.monitor as MonitorService }
}

const picture = (name: string) => ({ name, path: `/tmp/${name}`, mime: 'image/jpeg', sha256: 'x' })

describe('the address of a Page', () => {
  it('is the Page\'s own address, by name or by number, and nothing else on Facebook', () => {
    expect(pageOf('https://www.facebook.com/NatalMystic/')).toBe('natalmystic')
    expect(pageOf('facebook.com/natal.mystic')).toBe('natal.mystic')
    expect(pageOf('https://www.facebook.com/profile.php?id=100200300400')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/people/Natal-Mystic/100200300400/')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/p/Natal-Mystic-100200300400/')).toBe('100200300400')
    expect(pageOf('https://m.facebook.com/Natal-Mystic-100200300400')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/share/19h1CygGyN')).toBeNull()
    expect(pageOf('https://www.facebook.com/groups/astrologyclub')).toBeNull()
    expect(pageOf('https://www.facebook.com/natalmystic/posts/123')).toBeNull()
    expect(pageOf('https://www.instagram.com/natalmystic')).toBeNull()
    expect(parseExternalId('fb:100200300400_5001')).toBe('100200300400_5001')
    expect(parseExternalId('tg:-100:5')).toBeNull()
  })
})

describe('a Facebook account that works through a Page\'s access token (DEC-076)', () => {
  it('is offered for Facebook beside the browser account, with the steps that get the token; the Page connector is never chosen by an address alone', async () => {
    const w = world()
    const info = (await w.call('platforms.list', undefined as never)).find((p) => p.platform === 'facebook')
    expect(info).toMatchObject({ connectorId: 'universal', api: { accountKind: 'Page', keyLabel: 'Page access token' } })
    // A Page's token does not end: nothing is said about renewing it.
    expect(info?.api).not.toHaveProperty('renews')
    expect(w.core.connectors.resolve(PAGE_URL)?.id).toBe('universal')
    const steps = guideSteps(info, { kind: null, access: 'api' })
    expect(steps.length).toBe(9)
    expect(steps[0]?.url).toBe('https://www.facebook.com/pages/create')
    expect(steps.slice(1).filter((s) => s.url).every((s) => s.url?.startsWith('https://developers.facebook.com/') && s.link)).toBe(true)
    expect(steps.map((s) => s.text).join(' ')).toMatch(/no separate email or password.*pages_show_list.*pages_manage_posts.*me\/accounts.*business_management.*Go live/s)
    // business_management is asked for with the first token, before me/accounts lists the Pages: Facebook does not ask about Pages again.
    const token = steps.findIndex((s) => /“User Token”/.test(s.text))
    const list = steps.findIndex((s) => /type me\/accounts/.test(s.text))
    expect(steps[token]?.text).toMatch(/business_management/)
    expect(token).toBeGreaterThan(0)
    expect(token).toBeLessThan(list)
    // A browser account of Facebook keeps its browser and the steps of its kind.
    const browser = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'My profile', kind: 'profile' })
    expect(browser).toMatchObject({ access: 'browser', kind: 'profile' })
    expect(guideSteps(info, browser)[0]?.text).toMatch(/Sign in to Facebook/)
  })

  it('becomes ready under the Page\'s name when its token is saved; a person\'s token and an ended one are said in words, and no line holds the token', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Page', access: 'api' })
    expect(account).toMatchObject({ access: 'api', status: 'login_required' })
    await expect(w.call('vault.saveApiKey', { accountId: account.id, key: 'not a token' })).rejects.toMatchObject({ code: 'invalid_input' })
    const person = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_USER_TOKEN })
    expect(person.status).not.toBe('ready')
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: `  ${FAKE_PAGE_TOKEN} ` })
    expect(ready).toMatchObject({ status: 'ready', identity: 'Natal Mystic' })
    expect(w.secrets.values.get(apiKeyKey(account.id))).toBe(FAKE_PAGE_TOKEN)
    expect(JSON.stringify(ready)).not.toContain(FAKE_PAGE_TOKEN)

    w.facebook.token = 'EAAanotherTokenThatReplacedTheOldOne0123456789abcdefghijklmnopqrstuv'
    expect((await w.call('accounts.checkLogin', { accountId: account.id })).status).not.toBe('ready')
    const log = JSON.stringify(w.core.db.prepare('SELECT * FROM log_events').all())
    expect(log).not.toContain(FAKE_PAGE_TOKEN)
    expect(log).not.toContain(FAKE_USER_TOKEN)
    expect(log).toMatch(/not the token of a Page/)
  })

  it('checks that the token is of the Page that was connected, and reads its posts and comments before saying it can', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Page', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })
    await expect(w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.facebook.com/share/19h1CygGyN' })).rejects.toMatchObject({ code: 'platform_mismatch' })

    // Somebody else's public Page is refused when it is connected, with what does watch it; so is moving such a channel to this account.
    const refusal = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.facebook.com/someoneelse' }).catch((error: unknown) => error)
    expect(refusal).toMatchObject({ code: 'another_place' })
    expect((refusal as Error).message).toBe(
      'Page works with the key of the Page “Natal Mystic” (https://www.facebook.com/natalmystic), and a key reads and posts only on its own Page. https://www.facebook.com/someoneelse is another one. To watch a Page that is not yours, use a Facebook account that works in the browser; if it is yours, save its own key on the account\'s page.'
    )
    expect(w.core.repos.listChannels()).toHaveLength(0)
    const browser = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Me', access: 'browser' })
    const watched = await w.call('channels.connect', { productId: w.productId, accountId: browser.id, target: 'https://www.facebook.com/someoneelse' })
    expect(watched).toMatchObject({ connectorId: 'universal' })
    await expect(w.call('channels.setAccount', { channelId: watched.id, accountId: account.id })).rejects.toMatchObject({ code: 'another_place' })

    // A channel that was there before the key (or before the rule) is told the same at its check.
    const later = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Later', access: 'api' })
    const other = await w.call('channels.connect', { productId: w.productId, accountId: later.id, target: 'https://www.facebook.com/someoneelse' })
    await w.call('vault.saveApiKey', { accountId: later.id, key: FAKE_PAGE_TOKEN })
    const wrong = await w.call('channels.assess', { channelId: other.id })
    expect(wrong.capabilities.find((c) => c.key === 'publish_post')).toMatchObject({
      status: 'needs_user',
      detail: expect.stringMatching(/is the key of the Page “Natal Mystic” .+ this channel is https:\/\/www\.facebook\.com\/someoneelse\. To watch a Page that is not yours, use a Facebook account that works in the browser/)
    })

    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: `https://www.facebook.com/profile.php?id=${PAGE_ID}` })
    expect(channel).toMatchObject({ connectorId: 'facebook-page', target: `facebook.com/${PAGE_ID}`, reads: true, watchedInBrowser: false })
    const cap = async (key: string) => (await w.call('channels.assess', { channelId: channel.id })).capabilities.find((c) => c.key === key)
    expect(await cap('read_posts')).toMatchObject({ status: 'verified' })
    expect(await cap('read_comments')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/no post yet/) })
    w.facebook.ownerPosts('Hello.')
    expect(await cap('read_comments')).toMatchObject({ status: 'verified' })
    // A send is proven by a send, never by a check.
    expect(await cap('publish_post')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/Go live/) })
  })
})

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

describe('posting as the Page', () => {
  it('sends an approved post by itself at its time, confirmed with the post Facebook made, with no browser', async () => {
    const w = await connected()
    const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text: 'Mercury turns direct today.' } })
    await w.call('publications.schedule', { id: opportunity.id, at: new Date(w.core.clock.now().getTime() + 60_000).toISOString() })
    await w.call('opportunities.approve', { id: opportunity.id })
    w.clock.advance(2 * 60_000)
    expect(await w.sending.sendDuePublications()).toBe(1)
    const action = w.core.db.prepare('SELECT state, result_url AS url, result_external_id AS id FROM send_actions').get() as { state: string; url: string; id: string }
    expect(action).toMatchObject({ state: 'confirmed', url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/natalmystic\/posts\/\d+$/), id: expect.stringMatching(new RegExp(`^fb:${PAGE_ID}_\\d+$`)) })
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/feed`, params: { message: 'Mercury turns direct today.' }, files: [] }])
  })

  it('gives Facebook the link as the link of the post, one photo as a photo with the words, and several photos as one post', async () => {
    const w = await connected()
    expect(await w.send({ text: 'Read the guide.', link: 'https://natalmystic.com/guide' })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.at(-2)).toMatchObject({ path: `${PAGE_ID}/feed`, params: { message: 'Read the guide.\n\nhttps://natalmystic.com/guide', link: 'https://natalmystic.com/guide' } })

    expect(await w.send({ text: 'Chart of the day.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(new RegExp(`^fb:${PAGE_ID}_`)) })
    expect(w.facebook.calls.at(-2)).toMatchObject({ path: `${PAGE_ID}/photos`, params: { caption: 'Chart of the day.' }, files: ['source:a.jpg'] })

    const before = w.facebook.posts.length
    expect(await w.send({ text: 'Three charts.', attachments: [picture('a.jpg'), picture('b.jpg'), picture('c.jpg')] })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.posts.length).toBe(before + 1)
    expect(w.facebook.posts[0]).toMatchObject({ message: 'Three charts.', photos: 3 })
    expect(w.facebook.calls.filter((c) => c.params.published === 'false')).toHaveLength(3)
  })

  it('sends one video with the post\'s words in one request, and takes the post Facebook makes of it from the Page\'s posts', async () => {
    const w = await connected()
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    // Facebook answers with the number of the video and shows the post only when it has processed it: here, at the third look.
    w.facebook.videoLooks = 2
    const asked = w.facebook.calls.length
    const sent = await w.send({ text: 'A reel.', attachments: [video] })
    const post = w.facebook.posts[0]
    expect(sent).toEqual({ status: 'confirmed', url: `https://www.facebook.com/natalmystic/posts/${post?.id.split('_')[1]}`, externalId: `fb:${post?.id}` })
    const calls = w.facebook.calls.slice(asked)
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'A reel.' }, files: ['source:a.mp4'] }])
    expect([...w.facebook.videos.values()]).toEqual(['a.mp4'])
    expect(calls.filter((c) => c.method === 'GET' && c.path === `${PAGE_ID}/feed`)).toHaveLength(3)
    // The number of the video is never taken for the number of the post.
    expect([...w.facebook.videos.keys()]).not.toContain(post?.id.split('_')[1])
  })

  it('sends the cover the owner chose beside the video as its picture, and no picture with a video that has no cover', async () => {
    const w = await connected()
    expect(await w.call('channels.sendWays', { channelId: w.channel.id })).toMatchObject({ api: true, videoCover: true })
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    let asked = w.facebook.calls.length
    expect(await w.send({ text: 'With a cover.', attachments: [video], videoCover: { atMs: 1_500, picture: picture('cover.jpg') } })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'With a cover.' }, files: ['source:a.mp4', 'thumb:cover.jpg'] }])

    asked = w.facebook.calls.length
    expect(await w.send({ text: 'Without one.', attachments: [video] })).toMatchObject({ status: 'confirmed' })
    expect(await w.send({ text: 'Taken away.', attachments: [video], videoCover: null })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST').map((c) => c.files)).toEqual([['source:a.mp4'], ['source:a.mp4']])
  })

  it('leaves a video whose post has not appeared in three minutes as not known, and finds it on the next look; a refusal of the video is a failure', async () => {
    const w = await connected()
    const video = { name: 'long.mp4', path: '/tmp/long.mp4', mime: 'video/mp4', sha256: 'x' }
    const request = { kind: 'post' as const, destination: w.channel.url, parentExternalId: null, title: null, text: 'A long reel.', link: null, attachments: [video], attemptedAt: w.core.clock.now().toISOString() }
    // Facebook shows the post at the 38th look: the send looks 36 times.
    w.facebook.videoLooks = 37
    const asked = w.facebook.calls.length
    const sent = await w.send(request)
    expect(sent).toMatchObject({ status: 'unknown', error: expect.stringMatching(/Facebook took the video, and the post is not on the Page yet/) })
    expect(w.facebook.calls.filter((c) => c.path === `${PAGE_ID}/videos`)).toHaveLength(1)
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'GET' && c.path === `${PAGE_ID}/feed`)).toHaveLength(36)
    // Not found yet: nothing is concluded from that.
    expect(await w.connector.findPublished(w.ctx, request)).toBeNull()
    expect(await w.connector.findPublished(w.ctx, request)).toMatchObject({ externalId: `fb:${w.facebook.posts[0]?.id}` })

    w.facebook.failNext = { code: 100, message: '(#100) The video file is not supported' }
    const before = w.facebook.posts.length
    expect(await w.send({ text: 'Another.', attachments: [video] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Nothing was sent/) })
    w.facebook.failNext = 'lost'
    expect(await w.send({ text: 'A third.', attachments: [video] })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/not known whether it took the video/) })
    expect(w.facebook.posts.length).toBe(before + 1)
  })

  it('refuses a video with photos, two videos and an empty post before anything is asked of Facebook, and says the mix before the owner approves', async () => {
    const w = await connected()
    const asked = w.facebook.calls.length
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    expect(await w.send({ text: 'A reel.', attachments: [video, picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/photos or one video, not both and not two videos/) })
    expect(await w.send({ text: 'A reel.', attachments: [video, { ...video, name: 'b.mp4' }] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/not two videos/) })
    expect(await w.send({ text: 'A reel.', attachments: [video], publishAt: new Date(w.core.clock.now().getTime() + 3_600_000).toISOString() })).toMatchObject({ status: 'failed', error: expect.stringMatching(/not given to Facebook's own schedule/) })
    expect(await w.send({ text: '  ' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/empty/) })
    expect(w.facebook.calls.length).toBe(asked)
    const rendered = { ...renderForPlatform({ title: null, text: 'A reel.', link: null, attachments: [] } as never, 'facebook'), attachments: [video] }
    // One video goes through the Page's API; a video beside a photo does not, and the preview says so.
    expect(sendProblems('facebook', rendered, { aiBrowser: false, api: true })).toEqual([])
    expect(sendProblems('facebook', { ...rendered, attachments: [video, picture('a.jpg')] }, { aiBrowser: false, api: true }).join(' ')).toMatch(/Facebook takes pictures or one video in a post through its API, not both/)
    expect(sendProblems('telegram', { ...rendered, attachments: [video] }, { aiBrowser: false, api: true }).join(' ')).not.toMatch(/video is not sent/)
    // A post with a video is not given to Facebook's own schedule; one without a video is.
    const request = { kind: 'post' as const, destination: w.channel.url, parentExternalId: null, title: null, text: 'A reel.', link: null, attachments: [video] }
    expect(w.connector.ownSchedule?.takes?.(request)).toBe(false)
    expect(w.connector.ownSchedule?.takes?.({ ...request, attachments: [picture('a.jpg')] })).toBe(true)
  })

  it('says a refusal as a failure, an error of Facebook\'s own side and a lost answer as unknown, and finds the lost post in the Page\'s feed', async () => {
    const w = await connected()
    const make = async (text: string) => {
      const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text } })
      await w.call('opportunities.approve', { id: opportunity.id })
      return opportunity.id
    }
    w.facebook.failNext = { code: 200, message: '(#200) The user hasn\'t authorized the application to perform this action' }
    expect(await w.sending.send(await make('First.'))).toMatchObject({ state: 'failed', error: expect.stringMatching(/no permission for this.*Nothing was sent/) })

    w.facebook.failNext = { status: 500, code: 2, message: 'An unexpected error has occurred. Please retry your request later.' }
    expect(await w.send({ text: 'Half.' })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/error of its own/) })

    w.facebook.failNext = 'lost'
    const lostId = await make('Second.')
    expect(await w.sending.send(lostId)).toMatchObject({ state: 'unknown', error: expect.stringMatching(/did not answer/) })
    // Facebook did make the post: the re-check finds it among the Page's posts.
    expect(await w.sending.reconcile(lostId)).toMatchObject({ state: 'confirmed', resultExternalId: expect.stringMatching(/^fb:/) })

    // A photo that fails among several leaves nothing published, and that is a plain failure.
    const posts = w.facebook.posts.length
    w.facebook.failNext = { code: 100, message: '(#100) Invalid image' }
    expect(await w.send({ text: 'Two.', attachments: [picture('a.jpg'), picture('b.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Nothing was published/) })
    expect(w.facebook.posts.length).toBe(posts)
  })
})

describe('comments, replies and numbers', () => {
  it('reads a comment under the Page\'s post as an item to answer, and the Page\'s own words as nobody to answer', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const comment = w.facebook.comment(post.id, 'Does it need the exact birth time?', 'Ann Lee')
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const items = w.core.db.prepare('SELECT c.external_id AS comment, c.author, c.body FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE o.channel_id = ?').all(w.channel.id)
    expect(items).toEqual([{ comment: `fb:${comment.id}`, author: 'Ann Lee', body: 'Does it need the exact birth time?' }])
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(w.channel.id)).toEqual({ n: 1 })

    const sent = await w.send({ kind: 'reply', parentExternalId: `fb:${comment.id}`, text: 'An hour either way changes the houses.' })
    expect(sent).toMatchObject({ status: 'confirmed', url: expect.stringContaining('comment_id=') })
    expect(w.facebook.calls.at(-2)).toMatchObject({ method: 'POST', path: `${comment.id}/comments`, params: { message: 'An hour either way changes the houses.' } })
    const thread = await w.connector.fetchThread(w.ctx, `fb:${post.id}`)
    expect(thread?.comments.map((c) => [c.author, c.parentExternalId])).toEqual([
      ['Ann Lee', `fb:${post.id}`],
      ['Natal Mystic', `fb:${comment.id}`]
    ])
    // The Page's own answer makes no item at the next reading.
    await w.monitor.runChannel(w.channel.id)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(w.channel.id)).toEqual({ n: 1 })
  })

  it('names nobody when Facebook leaves the commenter out, says a long thread is not whole, and refuses a reply to what it never read', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('Chart of the day.')
    w.facebook.namesAuthors = false
    for (let i = 0; i < 101; i++) w.facebook.comment(post.id, `Comment ${i}`, 'Bo')
    const thread = await w.connector.fetchThread(w.ctx, `fb:${post.id}`)
    expect(thread).toMatchObject({ incomplete: true, author: 'Natal Mystic' })
    expect(thread?.comments).toHaveLength(100)
    expect(thread?.comments[0]?.author).toBe('Somebody on Facebook')
    expect(await w.connector.fetchThread(w.ctx, 'fb:100200300400_1')).toBeNull()
    expect(await w.send({ kind: 'reply', parentExternalId: 't1_abc', text: 'Hi' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/was not read through the Page/) })
    expect(await w.send({ kind: 'reply', parentExternalId: `fb:${post.id}`, text: 'Hi', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/words only/) })
  })

  it('counts reactions, comments and views under a post through the Results reading, and followers as the channel\'s number', async () => {
    const w = await connected()
    const sent = await w.send({ text: 'Full moon tonight.' })
    if (sent.status !== 'confirmed') throw new Error('not sent')
    const graphId = sent.externalId.slice(3)
    w.facebook.react(graphId, 7)
    const first = w.facebook.comment(graphId, 'Beautiful.', 'Ann')
    w.facebook.comment(graphId, 'Agreed.', 'Bo', first.id)
    w.facebook.seen(graphId, 140)
    const asked = [{ externalId: sent.externalId, url: sent.url }, { externalId: 'fb:100200300400_1', url: null }, { externalId: 't3_x', url: null }]
    expect(await w.connector.readPostNumbers?.(w.ctx, asked)).toEqual({ [sent.externalId]: { likes: 7, comments: 2, views: 140 } })
    expect(w.facebook.calls.find((c) => c.path.endsWith('/insights'))?.params).toEqual({ metric: 'post_media_view' })
    expect(await w.call('results.posts', { channelId: w.channel.id })).toMatchObject({ readable: true, byAi: false })
    expect(await w.connector.fetchMetrics(w.ctx)).toEqual([{ key: 'followers', label: 'Followers', value: 321, available: true }])
  })

  it('reads reactions and comments all the same when Facebook does not give views, and asks for views once in a reading', async () => {
    const w = await connected()
    const one = await w.send({ text: 'One.' })
    const two = await w.send({ text: 'Two.' })
    if (one.status !== 'confirmed' || two.status !== 'confirmed') throw new Error('not sent')
    w.facebook.react(two.externalId.slice(3), 3)
    w.facebook.givesViews = false
    w.facebook.calls.length = 0
    expect(await w.connector.readPostNumbers?.(w.ctx, [{ externalId: one.externalId, url: one.url }, { externalId: two.externalId, url: two.url }])).toEqual({
      [one.externalId]: { likes: 0, comments: 0, views: null },
      [two.externalId]: { likes: 3, comments: 0, views: null }
    })
    expect(w.facebook.calls.filter((c) => c.path.endsWith('/insights'))).toHaveLength(1)
  })
})

describe('a post given to Facebook\'s own schedule (DEC-077)', () => {
  const HOUR = 3_600_000
  const later = (w: { core: { clock: { now(): Date } } }, ms: number) => new Date(w.core.clock.now().getTime() + ms).toISOString()
  const scheduledPost = async (w: Awaited<ReturnType<typeof connected>>, text: string, at: string, attachments: ReturnType<typeof picture>[] = []) => {
    const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text, attachments } as never })
    await w.call('publications.schedule', { id: opportunity.id, at })
    await w.call('opportunities.approve', { id: opportunity.id })
    return opportunity.id
  }
  const stateOf = (w: Awaited<ReturnType<typeof connected>>, id: string) => (w.core.db.prepare('SELECT state, reason FROM opportunities WHERE id = ?').get(id) as { state: string; reason: string })

  it('is made unpublished with its time in seconds; Facebook publishes it with this application doing nothing, and it is recorded with Facebook\'s address', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    const id = await scheduledPost(w, 'Venus enters Capricorn.', at)

    expect(await w.sending.keepOwnSchedules()).toBe(1)
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', path: `${PAGE_ID}/feed`, params: { message: 'Venus enters Capricorn.', published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(at) / 1000)) }, files: [] }
    ])
    expect(w.facebook.kept).toHaveLength(1)
    expect(stateOf(w, id)).toEqual({ state: 'ready', reason: 'Facebook keeps this post and publishes it at its time, even with this Mac off. Change or cancel it here and it is taken back first.' })

    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    w.facebook.runSchedule()
    expect(await w.sending.sendDuePublications()).toBe(0)
    await w.sending.keepOwnSchedules()

    expect(stateOf(w, id).state).toBe('confirmed')
    const action = w.core.db.prepare('SELECT state, attempted_at AS at, result_url AS url FROM send_actions').get() as { state: string; at: string; url: string }
    expect(action).toMatchObject({ state: 'confirmed', at, url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/natalmystic\/posts\/\d+$/) })
    expect(w.facebook.posts).toHaveLength(1)
  })

  it('is recorded from the Page\'s own posts when Facebook gave the published post another number', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'Venus enters Capricorn.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()
    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    w.facebook.runSchedule({ renumbered: true })

    await w.sending.keepOwnSchedules()

    expect(stateOf(w, id).state).toBe('confirmed')
    expect(w.facebook.posts).toHaveLength(1)
  })

  it('with a video: the post is not given to Facebook, and goes out from this application at its time', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    const folder = mkdtempSync(join(tmpdir(), 'facebook-test-'))
    // A draft's video is a real file: the application reads it when the draft is saved.
    writeFileSync(join(folder, 'a.mp4'), Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]))
    const id = await scheduledPost(w, 'A reel.', at, [{ name: 'a.mp4', path: join(folder, 'a.mp4'), mime: 'video/mp4', sha256: 'a.mp4' }])
    const asked = w.facebook.calls.length

    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.calls.length).toBe(asked)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM platform_schedules').get()).toEqual({ n: 0 })
    expect(stateOf(w, id).state).toBe('ready')

    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    expect(await w.sending.sendDuePublications()).toBe(1)
    expect(stateOf(w, id).state).toBe('confirmed')
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'A reel.' }, files: ['source:a.mp4'] }])
  })

  it('with photos: each photo is uploaded as a temporary unpublished one, and the post names them as a scheduled post', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    // A draft's pictures are real files: the application reads them when the draft is saved.
    const folder = mkdtempSync(join(tmpdir(), 'facebook-test-'))
    const file = (name: string) => {
      writeFileSync(join(folder, name), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(name)]))
      return { ...picture(name), path: join(folder, name), sha256: name }
    }
    await scheduledPost(w, 'Two charts.', at, [file('a.jpg'), file('b.jpg')])

    expect(await w.sending.keepOwnSchedules()).toBe(1)

    const made = w.facebook.calls.filter((c) => c.method === 'POST')
    expect(made.slice(0, 2).map((c) => ({ path: c.path, params: c.params }))).toEqual([
      { path: `${PAGE_ID}/photos`, params: { published: 'false', temporary: 'true' } },
      { path: `${PAGE_ID}/photos`, params: { published: 'false', temporary: 'true' } }
    ])
    expect(made[2]?.params).toMatchObject({ message: 'Two charts.', published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(at) / 1000)), unpublished_content_type: 'SCHEDULED' })
    expect(w.facebook.kept[0]?.photos).toBe(2)
  })

  it('is deleted on Facebook when the owner edits the post, so only the new words can go out', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'First words.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()

    await w.call('opportunities.saveDraft', { id, draft: { title: null, text: 'Second words.' } })
    await w.sending.keepOwnSchedules()
    expect(w.facebook.kept).toHaveLength(0)
    expect(w.facebook.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)

    await w.call('opportunities.approve', { id })
    await w.sending.keepOwnSchedules()
    expect(w.facebook.kept.map((p) => p.message)).toEqual(['Second words.'])
  })

  it('that Facebook will not delete stays said on the item, and Send is refused: the post is never sent a second time', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'First words.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()
    w.facebook.refusesDelete = true

    const refused = await w.sending.send(id).catch((error: unknown) => error as { block?: { code: string; reasons: string[] } })

    expect((refused as { block?: { code: string } }).block?.code).toBe('kept_by_platform')
    expect(stateOf(w, id).reason).toMatch(/Facebook still keeps an earlier version of a post .* could not be taken back.*Delete it among Facebook's scheduled posts/)
    expect(w.facebook.posts.filter((p) => p.published)).toHaveLength(0)
    expect(w.facebook.kept).toHaveLength(1)
  })

  it('whose answer was lost is found among the Page\'s scheduled posts by its time and words, and not made twice', async () => {
    const w = await connected()
    await scheduledPost(w, 'Venus enters Capricorn.', later(w, 3 * HOUR))
    w.facebook.failNext = 'lost'
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.kept).toHaveLength(1)

    w.clock.advance(6 * 60_000)
    await w.sending.keepOwnSchedules()

    expect(w.core.db.prepare('SELECT external_id AS id, problem FROM platform_schedules').get()).toEqual({ id: `fb:${w.facebook.kept[0]?.id}`, problem: null })
    expect(w.facebook.kept).toHaveLength(1)
  })

  it('is not asked of Facebook for a post nearer than a quarter of an hour: that one goes out from this application at its time', async () => {
    const w = await connected()
    await scheduledPost(w, 'Soon.', later(w, 12 * 60_000))
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([])
    w.clock.advance(13 * 60_000)
    expect(await w.sending.sendDuePublications()).toBe(1)
    expect(w.facebook.posts.filter((p) => p.published).map((p) => p.message)).toEqual(['Soon.'])
  })
})

describe('a Reel on a Facebook Page (DEC-092)', () => {
  const makeVideoFile = (name = 'vertical.mp4', size = 64) => {
    const folder = mkdtempSync(join(tmpdir(), 'facebook-reel-test-'))
    const path = join(folder, name)
    const content = size === 0 ? Buffer.alloc(0) : Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(Math.max(0, size - 12))])
    writeFileSync(path, content)
    return { name, path, mime: 'video/mp4', sha256: `${name}-${size}`, bytes: content.length }
  }

  it('publishes a Reel in three steps (start, upload to rupload, finish) and waits until Facebook says published', async () => {
    const w = await connected()
    const clip = makeVideoFile('chart-reel.mp4', 80)
    w.facebook.reelLooks = 3
    const { opportunity } = await w.call('publications.create', {
      channelId: w.channel.id,
      draft: { title: null, text: 'Watch how a transit shifts.', attachments: [{ name: clip.name, path: clip.path, mime: clip.mime, sha256: clip.sha256 }], videoAs: 'reel' }
    })
    expect(w.core.repos.latestDraft(opportunity.id)?.videoAs).toBe('reel')
    await w.call('opportunities.approve', { id: opportunity.id })
    const asked = w.facebook.calls.length

    const action = await w.sending.send(opportunity.id)
    expect(action).toMatchObject({ state: 'confirmed', resultUrl: expect.stringMatching(/^https:\/\/www\.facebook\.com\/reel\/\d+\/$/), resultExternalId: expect.stringMatching(/^fb:\d+$/) })
    const calls = w.facebook.calls.slice(asked)
    const videoId = action.resultExternalId!.slice(3)
    expect(calls.filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', path: `${PAGE_ID}/video_reels`, params: { upload_phase: 'start' }, files: [] },
      { method: 'POST', path: `rupload/${videoId}`, params: { offset: '0', file_size: String(clip.bytes) }, files: ['chart-reel.mp4'] },
      { method: 'POST', path: `${PAGE_ID}/video_reels`, params: { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: 'Watch how a transit shifts.' }, files: [] }
    ])
    expect(calls.filter((c) => c.method === 'GET' && c.path === videoId && c.params.fields === 'status')).toHaveLength(3)
    expect(JSON.stringify(w.core.db.prepare('SELECT * FROM log_events').all())).not.toContain(FAKE_PAGE_TOKEN)
  })

  it('publishes the video of a quick post (the composer of Instagram, Facebook and Threads) as a Reel when the owner chose one, and as a video post otherwise', async () => {
    const w = await connected()
    const clip = makeVideoFile('quick-reel.mp4', 80)
    const attachment = { name: clip.name, path: clip.path, mime: clip.mime, sha256: clip.sha256 }
    const quick = { title: null, attachments: [attachment], markup: 'legacy' as const, postType: 'quick' as const, card: null }

    w.facebook.reelLooks = 1
    const reel = await w.call('publications.create', { channelId: w.channel.id, draft: { ...quick, text: 'A Reel from the composer.', videoAs: 'reel' } })
    expect(w.core.repos.latestDraft(reel.opportunity.id)).toMatchObject({ postType: 'quick', card: null, videoAs: 'reel', attachments: [expect.objectContaining({ mime: 'video/mp4' })] })
    await w.call('opportunities.approve', { id: reel.opportunity.id })
    let asked = w.facebook.calls.length
    expect(await w.sending.send(reel.opportunity.id)).toMatchObject({ state: 'confirmed', resultUrl: expect.stringMatching(/\/reel\/\d+\/$/) })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST').map((c) => c.path)).toEqual([`${PAGE_ID}/video_reels`, expect.stringMatching(/^rupload\//), `${PAGE_ID}/video_reels`])

    const plain = await w.call('publications.create', { channelId: w.channel.id, draft: { ...quick, text: 'A video post from the composer.' } })
    await w.call('opportunities.approve', { id: plain.opportunity.id })
    asked = w.facebook.calls.length
    expect(await w.sending.send(plain.opportunity.id)).toMatchObject({ state: 'confirmed' })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'A video post from the composer.' }, files: ['source:quick-reel.mp4'] }])
  })

  it('fails with Facebook\'s processing error, fails cleanly before finish, and reconciles a slow or lost finish from video_reels', async () => {
    const w = await connected()
    const clip = makeVideoFile('bad-ratio.mp4', 72)

    // Facebook refuses the video during processing: named in Facebook's words, nothing published.
    w.facebook.reelLooks = 2
    w.facebook.reelError = 'Video aspect ratio must be 9:16 for Reels.'
    expect(await w.send({ text: 'Wrong shape.', attachments: [clip], videoAs: 'reel' })).toMatchObject({
      status: 'failed',
      error: 'Facebook did not publish the Reel: Video aspect ratio must be 9:16 for Reels. Nothing was published.'
    })

    // Upload fails before finish -> definite failure, nothing sent.
    w.facebook.reelError = null
    w.facebook.reelLooks = 1
    w.facebook.failNext = { code: 100, message: '(#100) Reel start refused' }
    expect(await w.send({ text: 'Start refused.', attachments: [clip], videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Nothing was sent/) })

    // Lost answer on finish -> unknown, reconciled via GET /{page-id}/video_reels.
    const { opportunity } = await w.call('publications.create', {
      channelId: w.channel.id,
      draft: { title: null, text: 'Lost finish reel.', attachments: [{ name: clip.name, path: clip.path, mime: clip.mime, sha256: clip.sha256 }], videoAs: 'reel' }
    })
    await w.call('opportunities.approve', { id: opportunity.id })
    const orig = w.facebook.request.bind(w.facebook)
    let lostOnce = false
    w.facebook.request = async (req) => {
      if (!lostOnce && req.method === 'POST' && req.form?.upload_phase === 'finish') {
        lostOnce = true
        w.facebook.failNext = 'lost'
      }
      return orig(req)
    }
    expect(await w.sending.send(opportunity.id)).toMatchObject({ state: 'unknown', error: expect.stringMatching(/not known whether the Reel is published/) })
    expect(await w.sending.reconcile(opportunity.id)).toMatchObject({ state: 'confirmed', resultUrl: expect.stringMatching(/^https:\/\/www\.facebook\.com\/reel\/\d+\/$/) })
    w.facebook.request = orig

    // Processing takes longer than 60 looks -> unknown, found on next look.
    w.facebook.reelLooks = 62
    const slowReq: PublishRequest = { kind: 'post', destination: w.channel.url, parentExternalId: null, title: null, text: 'Slow reel.', link: null, attachments: [clip], videoAs: 'reel', attemptedAt: w.core.clock.now().toISOString() }
    expect(await w.send(slowReq)).toMatchObject({ status: 'unknown', error: expect.stringMatching(/Facebook took the Reel and has not published it yet/) })
    // Still processing (looksLeft is 2 -> not yet ready in video_reels), then after status completes it is found.
    const slowReel = [...w.facebook.reels.values()].find((r) => r.description === 'Slow reel.')!
    slowReel.published = true
    expect(await w.connector.findPublished(w.ctx, slowReq)).toMatchObject({ url: `https://www.facebook.com/reel/${slowReel.id}/`, externalId: `fb:${slowReel.id}` })
  })

  it('gives a published Reel the cover the owner chose as its preferred picture, after the Reel is out, and asks nothing more for a Reel without a cover', async () => {
    const w = await connected()
    const clip = makeVideoFile('covered.mp4', 80)
    w.facebook.reelLooks = 2
    let asked = w.facebook.calls.length
    const sent = await w.send({ text: 'A Reel with a cover.', attachments: [clip], videoAs: 'reel', videoCover: { atMs: 3_000, picture: picture('cover.jpg') } })
    expect(sent).toMatchObject({ status: 'confirmed', url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/reel\/\d+\/$/), externalId: expect.stringMatching(/^fb:\d+$/) })
    const videoId = [...w.facebook.reels.keys()].at(-1) as string
    expect(sent).toMatchObject({ externalId: `fb:${videoId}` })
    const calls = w.facebook.calls.slice(asked)
    expect(calls.filter((c) => c.method === 'POST').map((c) => [c.path, c.files])).toEqual([
      [`${PAGE_ID}/video_reels`, []],
      [`rupload/${videoId}`, ['covered.mp4']],
      [`${PAGE_ID}/video_reels`, []],
      [`${videoId}/thumbnails`, ['source:cover.jpg']]
    ])
    expect(calls.find((c) => c.path === `${videoId}/thumbnails`)).toMatchObject({ method: 'POST', params: { is_preferred: 'true' } })
    // The picture is given only once Facebook has said the Reel is published: after the last look at its state.
    const lastLook = calls.map((c) => c.method === 'GET' && c.params.fields === 'status').lastIndexOf(true)
    expect(calls.findIndex((c) => c.path === `${videoId}/thumbnails`)).toBeGreaterThan(lastLook)
    expect([...w.facebook.covers]).toEqual([[videoId, 'cover.jpg']])

    asked = w.facebook.calls.length
    expect(await w.send({ text: 'A Reel without one.', attachments: [clip], videoAs: 'reel' })).toMatchObject({ status: 'confirmed' })
    expect(await w.send({ text: 'A Reel whose cover was taken away.', attachments: [clip], videoAs: 'reel', videoCover: null })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.slice(asked).some((c) => c.path.endsWith('/thumbnails'))).toBe(false)
    expect(w.facebook.covers.size).toBe(1)
  })

  it('calls a Reel published all the same when Facebook refuses its cover or does not answer about it', async () => {
    const w = await connected()
    const clip = makeVideoFile('covered.mp4', 80)
    const videoCover = { atMs: 3_000, picture: picture('cover.jpg') }

    w.facebook.coverFails = { code: 100, message: '(#100) The thumbnail could not be taken' }
    const refused = await w.send({ text: 'Cover refused.', attachments: [clip], videoAs: 'reel', videoCover })
    expect(refused).toEqual({ status: 'confirmed', url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/reel\/\d+\/$/), externalId: expect.stringMatching(/^fb:\d+$/) })

    w.facebook.coverFails = 'lost'
    const lost = await w.send({ text: 'Cover lost.', attachments: [clip], videoAs: 'reel', videoCover })
    expect(lost).toEqual({ status: 'confirmed', url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/reel\/\d+\/$/), externalId: expect.stringMatching(/^fb:\d+$/) })

    // Both were asked, and neither picture was kept.
    expect(w.facebook.calls.filter((c) => c.path.endsWith('/thumbnails'))).toHaveLength(2)
    expect(w.facebook.coverFails).toBeNull()
    expect(w.facebook.covers.size).toBe(0)
    expect([...w.facebook.reels.values()].map((r) => r.published)).toEqual([true, true])
  })

  it('refuses a Reel with a picture beside it, a Reel on a reply, a Reel for Facebook\'s schedule, and unreadable or empty files before asking Facebook', async () => {
    const w = await connected()
    const clip = makeVideoFile('ok.mp4', 64)
    const empty = makeVideoFile('empty.mp4', 0)
    const asked = w.facebook.calls.length

    expect(await w.send({ text: 'Mix.', attachments: [clip, picture('a.jpg')], videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/A Reel is one video with no picture beside it.*Nothing was sent/) })
    expect(await w.send({ text: 'No video.', attachments: [picture('a.jpg')], videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/A Reel is one video.*Nothing was sent/) })
    expect(await w.send({ kind: 'reply', parentExternalId: `fb:${PAGE_ID}_1`, text: 'Hi', videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/A reply is not a Reel.*Nothing was sent/) })
    expect(await w.send({ text: 'Scheduled.', attachments: [clip], videoAs: 'reel', publishAt: new Date(w.core.clock.now().getTime() + 3_600_000).toISOString() })).toMatchObject({ status: 'failed', error: expect.stringMatching(/not given to Facebook's own schedule/) })
    expect(await w.send({ text: 'Missing.', attachments: [{ ...clip, path: '/nonexistent/missing.mp4' }], videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/could not be read/) })
    expect(await w.send({ text: 'Empty.', attachments: [empty], videoAs: 'reel' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/is empty/) })
    expect(w.facebook.calls.length).toBe(asked)
    expect(w.connector.ownSchedule?.takes?.({ kind: 'post', destination: w.channel.url, parentExternalId: null, title: null, text: 'Reel.', link: null, attachments: [clip], videoAs: 'reel' })).toBe(false)
  })

  it('does not give a scheduled Reel to Facebook\'s own schedule and sends it as a Reel from this Mac at its time', async () => {
    const w = await connected()
    const clip = makeVideoFile('later-reel.mp4', 64)
    const at = new Date(w.core.clock.now().getTime() + 3 * 3_600_000).toISOString()
    const { opportunity } = await w.call('publications.create', {
      channelId: w.channel.id,
      draft: { title: null, text: 'Scheduled reel.', attachments: [{ name: clip.name, path: clip.path, mime: clip.mime, sha256: clip.sha256 }], videoAs: 'reel' }
    })
    await w.call('publications.schedule', { id: opportunity.id, at })
    await w.call('opportunities.approve', { id: opportunity.id })
    const asked = w.facebook.calls.length

    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.calls.length).toBe(asked)
    w.clock.advance(3 * 3_600_000 + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    expect(await w.sending.sendDuePublications()).toBe(1)
    expect(w.facebook.calls.slice(asked).some((c) => c.path === `${PAGE_ID}/video_reels` && c.params.upload_phase === 'finish')).toBe(true)
    expect(w.core.db.prepare('SELECT state FROM opportunities WHERE id = ?').get(opportunity.id)).toEqual({ state: 'confirmed' })
  })

  it('binds videoAs in the approval hash, carries it across text edits while the video stays, refuses it on other channels and replies, and shows it in the preview', async () => {
    const w = await connected()
    const clip = makeVideoFile('keep.mp4', 64)
    const picFolder = mkdtempSync(join(tmpdir(), 'facebook-pic-test-'))
    const picPath = join(picFolder, 'p.jpg')
    writeFileSync(picPath, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('pic')]))
    const videoAtt = { name: clip.name, path: clip.path, mime: clip.mime, sha256: clip.sha256 }
    const picAtt = { name: 'p.jpg', path: picPath, mime: 'image/jpeg', sha256: 'p.jpg' }

    // sendWays exposes reels only for a Facebook Page API channel.
    expect(await w.call('channels.sendWays', { channelId: w.channel.id })).toMatchObject({ api: true, reels: true })
    const browserAcc = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Profile', kind: 'profile' })
    const browserCh = await w.call('channels.connect', { productId: w.productId, accountId: browserAcc.id, target: 'https://www.facebook.com/personalprofile' })
    expect(await w.call('channels.sendWays', { channelId: browserCh.id })).not.toHaveProperty('reels')

    // Refused on a channel that does not publish Reels, and when a picture is beside the video.
    await expect(w.call('publications.create', { channelId: browserCh.id, draft: { title: null, text: 'No.', attachments: [videoAtt], videoAs: 'reel' } })).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/does not publish a Reel/) })
    await expect(w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text: 'Mix.', attachments: [videoAtt, picAtt], videoAs: 'reel' } })).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/A Reel is one video with no picture beside it/) })

    // Refused on a reply.
    const post = w.facebook.ownerPosts('A post.')
    w.facebook.comment(post.id, 'A comment?', 'Ann')
    await w.monitor.runChannel(w.channel.id)
    const reply = w.core.db.prepare("SELECT id FROM opportunities WHERE kind = 'reply' LIMIT 1").get() as { id: string }
    await expect(w.call('opportunities.saveDraft', { id: reply.id, draft: { text: 'Answer.', attachments: [videoAtt], videoAs: 'reel' } })).rejects.toMatchObject({ code: 'invalid_input', message: expect.stringMatching(/A reply is not a Reel/) })

    // Kept across a text rewrite while the video stays, cleared when choosing Video post or taking the video off, and invalidates approval on change.
    const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text: 'First words.', attachments: [videoAtt], videoAs: 'reel' } })
    await w.call('opportunities.approve', { id: opportunity.id })
    expect(w.core.repos.latestDraft(opportunity.id)?.videoAs).toBe('reel')
    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { title: null, text: 'Rewritten words.', attachments: [videoAtt] } })
    expect(w.core.repos.latestDraft(opportunity.id)?.videoAs).toBe('reel')
    await w.call('opportunities.approve', { id: opportunity.id })
    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { title: null, text: 'Rewritten words.', attachments: [videoAtt], videoAs: null } })
    expect(w.core.repos.latestDraft(opportunity.id)?.videoAs).toBeNull()
    expect((w.core.db.prepare('SELECT state FROM opportunities WHERE id = ?').get(opportunity.id) as { state: string }).state).not.toBe('ready')

    // Re-set to reel, then remove video -> videoAs not carried over.
    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { title: null, text: 'Rewritten words.', attachments: [videoAtt], videoAs: 'reel' } })
    await w.call('opportunities.saveDraft', { id: opportunity.id, draft: { title: null, text: 'Words only.', attachments: [] } })
    expect(w.core.repos.latestDraft(opportunity.id)?.videoAs).toBeNull()

    // Hash binds videoAs only when set.
    const base = { title: null, text: 'Clip.', link: null, attachments: [videoAtt] }
    const acc = { id: w.account.id, identity: w.account.identity }
    const plain = contentHash(base, acc, w.channel.url, 'facebook')
    expect(contentHash({ ...base, videoAs: null }, acc, w.channel.url, 'facebook')).toBe(plain)
    expect(contentHash({ ...base, videoAs: 'reel' }, acc, w.channel.url, 'facebook')).not.toBe(plain)

    // Preview note says Reel on Facebook, nothing for a usual video post, and nothing when previewed as another platform.
    expect(renderForPlatform({ title: null, text: 'Clip.', link: null, attachments: [videoAtt], markup: 'markdown', videoAs: 'reel' }, 'facebook').notes).toContain('The video goes out as a Reel on Facebook.')
    expect(renderForPlatform({ title: null, text: 'Clip.', link: null, attachments: [videoAtt], markup: 'legacy', videoAs: 'reel' }, 'facebook').notes).toContain('The video goes out as a Reel on Facebook.')
    expect(renderForPlatform({ title: null, text: 'Clip.', link: null, attachments: [videoAtt], markup: 'markdown', videoAs: null }, 'facebook').notes).not.toContain('The video goes out as a Reel on Facebook.')
    expect(renderForPlatform({ title: null, text: 'Clip.', link: null, attachments: [videoAtt], markup: 'markdown', videoAs: 'reel' }, 'reddit').notes.join(' ')).not.toMatch(/Reel/)
  })
})

describe('hiding a comment on a Facebook Page (DEC-096)', () => {
  it('hides a comment or reply on the owner\'s press, shows it again, refuses errors cleanly, and syncs hidden state from Facebook', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const top = w.facebook.comment(post.id, 'Buy followers at example.com', 'Spam Bot')
    const reply = w.facebook.comment(post.id, 'Me too.', 'Bo', top.id)
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const item = (commentId: string): string =>
      (w.core.db.prepare('SELECT o.id FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE c.external_id = ?').get(`fb:${commentId}`) as { id: string }).id

    expect(await w.call('opportunities.get', { id: item(top.id) })).toMatchObject({ commentHiding: 'alone', comment: { hidden: false } })
    expect(await w.call('opportunities.get', { id: item(reply.id) })).toMatchObject({ commentHiding: 'alone' })

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: true })).toMatchObject({ comment: { hidden: true } })
    expect(w.facebook.calls.at(-1)).toMatchObject({ method: 'POST', path: top.id, params: { is_hidden: 'true' } })
    expect(top.hidden).toBe(true)

    w.facebook.failNext = { code: 200, message: '(#200) Requires pages_manage_engagement' }
    await expect(w.call('opportunities.hideComment', { id: item(reply.id), hidden: true })).rejects.toThrow(/permission.*The comment is as it was on Facebook\./)
    expect(reply.hidden).toBeUndefined()

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: false })).toMatchObject({ comment: { hidden: false } })
    expect(w.facebook.calls.at(-1)).toMatchObject({ method: 'POST', path: top.id, params: { is_hidden: 'false' } })
    expect(top.hidden).toBe(false)

    // Hidden directly on Facebook: the next reading syncs it here.
    reply.hidden = true
    await w.monitor.runChannel(w.channel.id)
    expect(await w.call('opportunities.get', { id: item(reply.id) })).toMatchObject({ comment: { hidden: true } })
  })
})

describe('the place of a post (DEC-004)', () => {
  const MIAMI = { id: '108000000000001', name: 'Miami, Florida', location: { city: 'Miami', state: 'FL', country: 'United States', latitude: 25.7743, longitude: -80.1937 } }
  const miami = { name: 'Miami, Florida', facebookId: MIAMI.id }
  const made = (w: { facebook: FakeFacebook }) => w.facebook.calls.filter((c) => c.method === 'POST')
  const reelFile = () => {
    const folder = mkdtempSync(join(tmpdir(), 'facebook-place-test-'))
    const path = join(folder, 'reel.mp4')
    writeFileSync(path, Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]))
    return { name: 'reel.mp4', path, mime: 'video/mp4', sha256: 'reel' }
  }

  it('is found by Pages Search: the Page of the same place that has a location, never a likeness or a Page without one, and only read', async () => {
    const w = await connected()
    w.facebook.places = [
      { id: '200', name: 'Miami Beach, Florida', location: { city: 'Miami Beach', latitude: 25.79, longitude: -80.13 } },
      // A Page with the place's name and no location is no place a post can have.
      { id: '300', name: 'Miami, Florida' },
      MIAMI
    ]
    const asked = w.facebook.calls.length
    expect(await w.connector.findPlace?.(w.ctx, 'miami,  florida')).toEqual({ id: MIAMI.id, name: 'Miami, Florida' })
    expect(w.facebook.calls.slice(asked)).toEqual([{ method: 'GET', path: 'pages/search', params: { q: 'miami,  florida', fields: 'id,name,location' }, files: [] }])
    expect(await w.connector.findPlace?.(w.ctx, 'Miami')).toEqual({ problem: 'Facebook has no place named "Miami".' })
    expect(await w.connector.findPlace?.(w.ctx, 'Kyiv, Ukraine')).toEqual({ problem: 'Facebook has no place named "Kyiv, Ukraine".' })
    expect(made(w).length).toBe(0)
    expect(await w.connector.findPlace?.({ ...w.ctx, apiKey: async () => null }, 'Miami, Florida')).toEqual({ problem: 'No Page access token is saved for this account, so Facebook was not asked.' })
  })

  it('says in Meta\'s own words why it could not be looked up, never with the token in them', async () => {
    const w = await connected()
    w.facebook.places = [MIAMI]
    w.facebook.searchRefusal = { code: 10, message: `(#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for ${FAKE_PAGE_TOKEN}` }
    expect(await w.connector.findPlace?.(w.ctx, 'Miami, Florida')).toEqual({
      problem: "Facebook refused to look the place up: (#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for [token]."
    })
    w.facebook.token = 'EAAanotherTokenThatReplacedTheOldOne0123456789abcdefghijklmnopqrstuv'
    expect(await w.connector.findPlace?.(w.ctx, 'Miami, Florida')).toEqual({ problem: expect.stringMatching(/does not accept the Page access token/) })
  })

  it('goes with the request that publishes: the post with words or a link, the one photo, the post of several photos, a post Facebook keeps for its time', async () => {
    const w = await connected()
    expect(await w.send({ text: 'Full moon.', link: 'https://natalmystic.com', location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/feed`, params: { message: 'Full moon.\n\nhttps://natalmystic.com', link: 'https://natalmystic.com', place: MIAMI.id } })
    expect(w.facebook.posts[0]?.place).toBe(MIAMI.id)

    expect(await w.send({ text: 'Chart of the day.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/photos`, params: { caption: 'Chart of the day.', place: MIAMI.id }, files: ['source:a.jpg'] })
    expect(w.facebook.posts[0]?.place).toBe(MIAMI.id)

    let asked = made(w).length
    expect(await w.send({ text: 'Two charts.', attachments: [picture('a.jpg'), picture('b.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true } })
    // The photos are uploaded without it; the post that names them has it.
    expect(made(w).slice(asked).map((c) => [c.path, c.params.place])).toEqual([
      [`${PAGE_ID}/photos`, undefined],
      [`${PAGE_ID}/photos`, undefined],
      [`${PAGE_ID}/feed`, MIAMI.id]
    ])
    expect(w.facebook.posts[0]).toMatchObject({ photos: 2, place: MIAMI.id })

    const at = new Date(w.core.clock.now().getTime() + 3 * 3_600_000).toISOString()
    expect(await w.send({ text: 'Venus enters Capricorn.', publishAt: at, location: miami })).toMatchObject({ status: 'scheduled', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)?.params).toMatchObject({ published: 'false', place: MIAMI.id })
    expect(w.facebook.kept[0]?.place).toBe(MIAMI.id)

    // A post with no place asked has none, and its outcome says nothing of one.
    asked = made(w).length
    const plain = await w.send({ text: 'No place.' })
    expect(plain).not.toHaveProperty('location')
    expect(made(w).slice(asked).map((c) => c.params)).toEqual([{ message: 'No place.' }])
  })

  it('is not sent when its Facebook id is not known, and the outcome says why', async () => {
    const w = await connected()
    const unknown = await w.send({ text: 'A.', location: { name: 'Miami, Florida', facebookId: null, missing: 'Facebook refused to look the place up: (#10) Needs Page Public Metadata Access.' } })
    expect(unknown).toMatchObject({ status: 'confirmed', location: { attached: false, place: 'Miami, Florida', reason: 'Facebook refused to look the place up: (#10) Needs Page Public Metadata Access.' } })
    expect(made(w).at(-1)?.params).toEqual({ message: 'A.' })
    expect(await w.send({ text: 'B.', location: { name: 'Miami, Florida', facebookId: null } })).toMatchObject({ location: { attached: false, place: 'Miami, Florida', reason: 'no Facebook place is known for it.' } })
    expect(w.facebook.posts.map((p) => p.place)).toEqual([null, null])
  })

  it('is left off when Facebook refuses the post with it: the post goes once more without it, and Facebook\'s words say why; refused again, the post fails', async () => {
    const w = await connected()
    w.facebook.refusesPlace = { code: 100, message: '(#100) Param place must be a valid place tag ID' }
    let asked = made(w).length
    expect(await w.send({ text: 'A.', location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Facebook refused the post with this place: (#100) Param place must be a valid place tag ID.' }
    })
    expect(made(w).slice(asked).map((c) => c.params)).toEqual([{ message: 'A.', place: MIAMI.id }, { message: 'A.' }])
    expect(w.facebook.posts.map((p) => p.place)).toEqual([null])

    expect(await w.send({ text: 'B.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: false } })
    expect(w.facebook.posts).toHaveLength(2)

    // Refused without the place too: the post's own failure, and nothing more is asked.
    const orig = w.facebook.request.bind(w.facebook)
    w.facebook.request = async (req) => {
      if (req.method === 'POST' && req.form && req.form.place === undefined) w.facebook.failNext = { code: 200, message: '(#200) The user hasn\'t authorized the application to perform this action' }
      return orig(req)
    }
    asked = made(w).length
    const refused = await w.send({ text: 'C.', location: miami })
    expect(refused).toEqual({ status: 'failed', error: expect.stringMatching(/no permission for this.*Nothing was sent/) })
    expect(made(w).length).toBe(asked + 2)
    expect(w.facebook.posts).toHaveLength(2)
  })

  it('is never the reason for a second request after an answer that may follow a made post, a refused token or a request to wait', async () => {
    const w = await connected()
    let asked = made(w).length
    w.facebook.failNext = { status: 500, code: 2, message: 'An unexpected error has occurred. Please retry your request later.' }
    // The place went with the request: if Facebook made the post, the post has it.
    expect(await w.send({ text: 'A.', location: miami })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/error of its own/), location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).length).toBe(asked + 1)

    asked = made(w).length
    w.facebook.failNext = 'lost'
    expect(await w.send({ text: 'B.', location: miami })).toMatchObject({ status: 'unknown', location: { attached: true } })
    expect(made(w).length).toBe(asked + 1)
    expect(w.facebook.posts[0]).toMatchObject({ message: 'B.', place: MIAMI.id })

    asked = made(w).length
    w.facebook.failNext = { code: 4, message: '(#4) Application request limit reached' }
    expect(await w.send({ text: 'C.', location: miami })).toEqual({ status: 'failed', error: expect.stringMatching(/asks to wait/) })
    expect(made(w).length).toBe(asked + 1)
  })

  it('is not sent with a video, which says so, and goes on the last step of a Reel, once more without it when Facebook refuses it there', async () => {
    const w = await connected()
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    expect(await w.send({ text: 'A video.', attachments: [video], location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Facebook takes no place with a video through its API.' }
    })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/videos`, params: { description: 'A video.' } })
    expect(made(w).at(-1)?.params).not.toHaveProperty('place')

    const clip = reelFile()
    let asked = made(w).length
    expect(await w.send({ text: 'A Reel.', attachments: [clip], videoAs: 'reel', location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    const steps = made(w).slice(asked)
    expect(steps.map((c) => c.params.place)).toEqual([undefined, undefined, MIAMI.id])
    expect(steps.at(-1)?.params).toMatchObject({ upload_phase: 'finish', video_state: 'PUBLISHED', place: MIAMI.id })
    expect([...w.facebook.reels.values()].at(-1)?.place).toBe(MIAMI.id)

    w.facebook.refusesPlace = { code: 100, message: '(#100) Invalid place' }
    asked = made(w).length
    expect(await w.send({ text: 'Another Reel.', attachments: [clip], videoAs: 'reel', location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, reason: 'Facebook refused the post with this place: (#100) Invalid place.' }
    })
    expect(made(w).slice(asked).map((c) => [c.params.upload_phase ?? c.path, c.params.place])).toEqual([
      ['start', undefined],
      [expect.stringMatching(/^rupload\//), undefined],
      ['finish', MIAMI.id],
      ['finish', undefined]
    ])
    expect([...w.facebook.reels.values()].at(-1)).toMatchObject({ published: true, place: null })
  })

  it('never goes on a reply, whatever the request says', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const comment = w.facebook.comment(post.id, 'Does it need the birth time?', 'Ann Lee')
    const sent = await w.send({ kind: 'reply', parentExternalId: `fb:${comment.id}`, text: 'Yes, to the hour.', location: miami })
    expect(sent.status).toBe('confirmed')
    expect(sent).not.toHaveProperty('location')
    expect(made(w).at(-1)?.params).toEqual({ message: 'Yes, to the hour.' })
  })
})
