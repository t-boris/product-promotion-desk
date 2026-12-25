import { newId } from '../../core/db/database'
import { FAKE_STORE_PLACE, FAKE_STORE_SECRET, FakeStore, byHost } from '../../core/net/fake-s3'
import { FakeKnowledge, makeClaim } from '../../core/pipeline/test-fixture'
import { makeTestCore, type TestCore } from '../../core/testing/fakes'
import type { MonitorService } from '../../core/services'
import type { ImageShrinker, PublishRequest } from '../../core/ports'
import { UniversalConnector } from '../universal'
import { InstagramApiConnector } from './connector'
import { FAKE_IG_TOKEN, FakeInstagram } from './fake-instagram'

// Test-only set-up shared by the tests of the Instagram API connector.

let t: TestCore | null = null

/** Shuts down the core of the test that ended; every test file calls it after each test. */
export async function closeWorld(): Promise<void> {
  await t?.core.shutdown()
  t = null
}

export const PROFILE_URL = 'https://www.instagram.com/natalmystic/'
export const DAY = 24 * 3_600_000

/** A core with one product, whose approved claim is `claim`; it stays open until closeWorld. */
export function coreWithProduct(options: Parameters<typeof makeTestCore>[0], claim: string) {
  t = makeTestCore(options)
  const core = t.core
  core.services.knowledge = Object.assign(new FakeKnowledge(), { approved: [makeClaim('c1', claim)] })
  const productId = newId()
  const now = core.clock.now().toISOString()
  core.db
    .prepare('INSERT INTO products (id, name, website_url, description, goals_json, active_passport_version_id, analysis_status, created_at, updated_at, add_site_link) VALUES (?, ?, ?, ?, json_array(), ?, ?, ?, ?, 0)')
    .run(productId, 'Natal Mystic', 'https://natalmystic.com', 'Astrology app', 'pv-1', 'complete', now, now)
  const logged = (): string => JSON.stringify(core.db.prepare('SELECT * FROM log_events').all())
  return { core, productId, secrets: t.secrets, clock: t.clock, logged, call: core.router.call.bind(core.router) as typeof core.router.call }
}

/** A core with the Instagram API connector; one network with a fake Instagram and a fake store behind it; one product. */
export function world(instagram = new FakeInstagram(), shrinker: ImageShrinker | undefined = undefined) {
  const store = new FakeStore()
  // Instagram reads a file at the moment it is given its address: only an address the store serves right then is taken.
  instagram.reads = (url) => store.serves(url)
  const opened = coreWithProduct(
    { connectors: [new InstagramApiConnector(), new UniversalConnector()], http: byHost({ 'graph.instagram.com': instagram, 'store.example.com': store }), imageShrinker: shrinker },
    'Natal Mystic builds a natal chart from your birth date, time and place.'
  )
  instagram.startAt(opened.core.clock.now().getTime())
  return { ...opened, instagram, store }
}

/** An Instagram account with its token saved and the profile connected, assessed and active; `place` also saves a place for files. */
export async function connected(options: { place?: boolean; instagram?: FakeInstagram; shrinker?: ImageShrinker } = {}) {
  const w = world(options.instagram, options.shrinker)
  if (options.place !== false) await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })
  const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic on Instagram', access: 'api' })
  const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_IG_TOKEN })
  const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: PROFILE_URL })
  await w.call('channels.assess', { channelId: channel.id })
  const active = await w.call('channels.activate', { channelId: channel.id })
  const { connector, ctx } = w.core.connectorContext(active.id)
  const loose = { ...ctx, tickets: { assertValid: () => undefined } }
  const ticket = { id: 't', actionId: 'a', contentHash: 'h', accountId: ready.id, destination: active.url, expiresAt: 0, signature: '' }
  const send = (request: Partial<PublishRequest>) => connector.publish(loose, ticket, { kind: 'post', destination: active.url, parentExternalId: null, title: null, text: '', link: null, attachments: [], ...request })
  return { ...w, account: ready, channel: active, connector, ctx, send, monitor: w.core.services.monitor as MonitorService }
}

export const picture = (name: string, mime = 'image/jpeg') => ({ name, path: `/tmp/${name}`, mime, sha256: 'x' })
export const video = (name: string) => ({ name, path: `/tmp/${name}`, mime: 'video/mp4', sha256: 'x' })
export const made = (w: { instagram: FakeInstagram }) => w.instagram.calls.filter((c) => c.method === 'POST')
