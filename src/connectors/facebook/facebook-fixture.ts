import { newId } from '../../core/db/database'
import { FakeKnowledge, makeClaim } from '../../core/pipeline/test-fixture'
import { makeTestCore, type TestCore } from '../../core/testing/fakes'
import type { MonitorService, SendingService } from '../../core/services'
import type { PublishRequest } from '../../core/ports'
import { UniversalConnector } from '../universal'
import { FacebookPageConnector } from './connector'
import { FAKE_PAGE_TOKEN, FakeFacebook } from './fake-facebook'

// Test-only set-up shared by the tests of the Facebook Page connector.

let t: TestCore | null = null

/** Shuts down the core of the test that ended; every test file calls it after each test. */
export async function closeWorld(): Promise<void> {
  await t?.core.shutdown()
  t = null
}

export const PAGE_URL = 'https://www.facebook.com/natalmystic'

/** A core with the Facebook Page connector and a fake Graph API behind the network port; one product. */
export function world(facebook = new FakeFacebook()) {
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
export async function connected(facebook = new FakeFacebook()) {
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

export const picture = (name: string) => ({ name, path: `/tmp/${name}`, mime: 'image/jpeg', sha256: 'x' })
