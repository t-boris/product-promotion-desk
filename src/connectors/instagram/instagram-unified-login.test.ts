import { afterEach, describe, expect, it } from 'vitest'
import { FAKE_STORE_PLACE, FAKE_STORE_SECRET, FakeStore, byHost } from '../../core/net/fake-s3'
import { apiKeyKey } from '../../core/vault'
import { UniversalConnector } from '../universal'
import { InstagramApiConnector } from './connector'
import { FAKE_UNIFIED_IG_TOKEN, FakeInstagram } from './fake-instagram'
import { closeWorld, coreWithProduct, DAY, picture } from './instagram-fixture'

afterEach(closeWorld)

describe('Instagram API with Meta Unified Login (EAA tokens on graph.facebook.com)', () => {
  function unifiedWorld(fbGraph = new FakeInstagram({ host: 'graph.facebook.com' }), igGraph = new FakeInstagram({ host: 'graph.instagram.com' })) {
    const store = new FakeStore()
    fbGraph.reads = (url) => store.serves(url)
    const opened = coreWithProduct(
      {
        connectors: [new InstagramApiConnector(), new UniversalConnector()],
        http: byHost({ 'graph.facebook.com': fbGraph, 'graph.instagram.com': igGraph, 'store.example.com': store })
      },
      'Natal Mystic builds natal charts.'
    )
    fbGraph.startAt(opened.core.clock.now().getTime())
    igGraph.startAt(opened.core.clock.now().getTime())
    return { ...opened, fbGraph, igGraph, store }
  }

  it('routes EAA tokens to graph.facebook.com, discovers the account via me/assigned_instagram_accounts, and runs assess, read, metrics, quota and publish end-to-end', async () => {
    const fbGraph = new FakeInstagram({ host: 'graph.facebook.com' })
    const UNIFIED_ID = '17841468546097663'
    fbGraph.profile = { ...fbGraph.profile, user_id: UNIFIED_ID, username: 'natalmystic.official', name: 'Natal Mystic', followers_count: 12 }
    fbGraph.assignedAccounts = [{ id: UNIFIED_ID, username: 'natalmystic.official', name: 'Natal Mystic', followers_count: 12 }]
    const w = unifiedWorld(fbGraph)
    await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })

    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic IG', access: 'api' })
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_UNIFIED_IG_TOKEN })
    expect(ready).toMatchObject({ status: 'ready', identity: '@natalmystic.official' })
    expect(w.logged()).not.toContain(FAKE_UNIFIED_IG_TOKEN)
    // Never hits legacy graph.instagram.com for an EAA token.
    expect(w.igGraph.calls).toHaveLength(0)
    expect(w.fbGraph.calls[0]).toMatchObject({ method: 'GET', path: 'me/assigned_instagram_accounts', auth: 'query' })

    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.instagram.com/natalmystic.official/' })
    const assessed = await w.call('channels.assess', { channelId: channel.id })
    const caps = Object.fromEntries(assessed.capabilities.map((c) => [c.key, c]))
    expect(caps.read_posts).toMatchObject({ status: 'verified' })
    expect(caps.publish_post).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/instagram_content_publish/) })
    expect(caps.publish_reply).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/instagram_manage_comments/) })
    expect(caps.metrics).toMatchObject({ status: 'verified', detail: expect.stringMatching(/instagram_manage_insights/) })

    const active = await w.call('channels.activate', { channelId: channel.id })
    const { connector, ctx } = w.core.connectorContext(active.id)
    const loose = { ...ctx, tickets: { assertValid: () => undefined } }
    const ticket = { id: 't', actionId: 'a', contentHash: 'h', accountId: ready.id, destination: active.url, expiresAt: 0, signature: '' }

    // Publish, read activity, metrics, and quota all hit graph.facebook.com/{UNIFIED_ID}/...
    const sent = await connector.publish(loose, ticket, {
      kind: 'post',
      destination: active.url,
      parentExternalId: null,
      title: null,
      text: 'Unified launch post',
      link: null,
      attachments: [picture('launch.jpg')]
    })
    expect(sent).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(/^ig:m:\d+$/) })
    const posted = w.fbGraph.media[0]!
    w.fbGraph.comment(posted.id, 'Love it!', 'stargazer')
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions).toHaveLength(1)
    expect(batch.discussions[0]?.comments).toMatchObject([{ author: '@stargazer', body: 'Love it!' }])
    expect(await connector.fetchMetrics(ctx)).toEqual([{ key: 'followers', label: 'Followers', value: 12, available: true }])
    const quota = await w.call('channels.publishingQuota', { channelId: active.id })
    expect(quota).toMatchObject({ supported: true, problem: null, quota: { used: 4, limit: 100, windowHours: 24 } })
    expect(w.fbGraph.calls.some((c) => c.method === 'POST' && c.path === `${UNIFIED_ID}/media` && c.auth === 'bearer')).toBe(true)
    expect(w.fbGraph.calls.some((c) => c.method === 'POST' && c.path === `${UNIFIED_ID}/media_publish` && c.auth === 'bearer')).toBe(true)
    expect(w.fbGraph.calls.some((c) => c.method === 'GET' && c.path === `${UNIFIED_ID}/content_publishing_limit`)).toBe(true)
    expect(w.igGraph.calls).toHaveLength(0)
  })

  it('picks the matching handle when multiple Instagram accounts are assigned to one Unified Login token', async () => {
    const fbGraph = new FakeInstagram({ host: 'graph.facebook.com' })
    fbGraph.assignedAccounts = [
      { id: '17841400000000001', username: 'other.brand', name: 'Other Brand', followers_count: 5 },
      { id: '17841468546097663', username: 'natalmystic.official', name: 'Natal Mystic', followers_count: 99 }
    ]
    const w = unifiedWorld(fbGraph)
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'IG', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_UNIFIED_IG_TOKEN })
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.instagram.com/natalmystic.official/' })
    const assessed = await w.call('channels.assess', { channelId: channel.id })
    expect(assessed.capabilities.find((c) => c.key === 'read_posts')).toMatchObject({ status: 'verified', detail: expect.stringMatching(/@natalmystic\.official/) })
    expect(w.fbGraph.calls.some((c) => c.path === '17841468546097663/media')).toBe(true)
  })

  it('falls back to me/accounts?fields=instagram_business_account when me/assigned_instagram_accounts is empty or unsupported, and reports a clear error if none exist', async () => {
    const fbGraph = new FakeInstagram({ host: 'graph.facebook.com' })
    fbGraph.assignedEndpointError = { code: 100, message: '(#100) Tried accessing nonexisting field (assigned_instagram_accounts) on node type (User)' }
    fbGraph.pageLinkedAccounts = [{ id: '17841400000000077', username: 'linked.brand', name: 'Linked Brand', followers_count: 42 }]
    const w = unifiedWorld(fbGraph)
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'IG Classic', access: 'api' })
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_UNIFIED_IG_TOKEN })
    expect(ready).toMatchObject({ status: 'ready', identity: '@linked.brand' })
    expect(w.fbGraph.calls.map((c) => c.path)).toEqual(['me/assigned_instagram_accounts', 'me/accounts'])

    // When neither endpoint has an Instagram account, surface an actionable message instead of a confusing field error.
    fbGraph.pageLinkedAccounts = []
    const checked = await w.call('accounts.checkLogin', { accountId: account.id })
    expect(checked.status).not.toBe('ready')
    expect(checked.lastCheckSignal).toMatch(/no assigned Instagram professional account/)
  })

  it('looks a place up by Pages Search on graph.facebook.com, says Meta\'s refusal in its own words, and puts the place found on the post', async () => {
    const fbGraph = new FakeInstagram({ host: 'graph.facebook.com' })
    fbGraph.places = [
      { id: '200', name: 'Miami Beach, Florida', location: { city: 'Miami Beach', latitude: 25.79, longitude: -80.13 } },
      { id: '300', name: 'Miami, Florida' },
      { id: '108000000000001', name: 'Miami, Florida', location: { city: 'Miami', state: 'FL', country: 'United States', latitude: 25.7743, longitude: -80.1937 } }
    ]
    const w = unifiedWorld(fbGraph)
    await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic IG', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_UNIFIED_IG_TOKEN })
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.instagram.com/natalmystic/' })
    await w.call('channels.assess', { channelId: channel.id })
    const active = await w.call('channels.activate', { channelId: channel.id })
    const { connector, ctx } = w.core.connectorContext(active.id)

    const asked = w.fbGraph.calls.length
    const found = await connector.findPlace?.(ctx, 'Miami, Florida')
    expect(found).toEqual({ id: '108000000000001', name: 'Miami, Florida' })
    expect(w.fbGraph.calls.slice(asked)).toEqual([{ method: 'GET', path: 'pages/search', params: { q: 'Miami, Florida', fields: 'id,name,location' }, auth: 'query' }])
    expect(await connector.findPlace?.(ctx, 'Miami')).toEqual({ problem: 'Facebook has no place named "Miami".' })
    expect(w.fbGraph.calls.filter((c) => c.method !== 'GET')).toEqual([])

    fbGraph.searchRefusal = { code: 10, message: `(#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for ${FAKE_UNIFIED_IG_TOKEN}` }
    expect(await connector.findPlace?.(ctx, 'Miami, Florida')).toEqual({
      problem: "Facebook refused to look the place up: (#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for [token]."
    })

    const loose = { ...ctx, tickets: { assertValid: () => undefined } }
    const ticket = { id: 't', actionId: 'a', contentHash: 'h', accountId: account.id, destination: active.url, expiresAt: 0, signature: '' }
    const sent = await connector.publish(loose, ticket, {
      kind: 'post',
      destination: active.url,
      parentExternalId: null,
      title: null,
      text: 'From Miami.',
      link: null,
      attachments: [picture('miami.jpg')],
      location: { name: 'Miami, Florida', facebookId: '108000000000001' }
    })
    expect(sent).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(w.fbGraph.media[0]).toMatchObject({ caption: 'From Miami.', locationId: '108000000000001' })
    expect(w.igGraph.calls).toHaveLength(0)
  })

  it('does not call ig_refresh_token when renewing due keys for a Unified Login EAA token', async () => {
    const fbGraph = new FakeInstagram({ host: 'graph.facebook.com' })
    fbGraph.assignedAccounts = [{ id: '17841468546097663', username: 'natalmystic.official', name: 'Natal Mystic', followers_count: 0 }]
    const w = unifiedWorld(fbGraph)
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic IG', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_UNIFIED_IG_TOKEN })
    const callsAfterSave = w.fbGraph.calls.length

    w.clock.advance(10 * DAY)
    w.fbGraph.nowMs = w.core.clock.now().getTime()
    const keys = w.core.services.keys as { renewDue(): Promise<number> }
    expect(await keys.renewDue()).toBe(0)
    expect(w.fbGraph.calls.length).toBe(callsAfterSave)
    expect(w.igGraph.calls).toHaveLength(0)
    expect(w.secrets.values.get(apiKeyKey(account.id))).toBe(FAKE_UNIFIED_IG_TOKEN)
    expect(w.logged()).not.toMatch(/could not be renewed/)
  })
})
