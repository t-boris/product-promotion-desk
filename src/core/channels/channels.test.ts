import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CHANNEL_SETTINGS, type Channel } from '../../shared/types'
import { newId } from '../db/database'
import { FakeConnector } from '../testing/fake-connector'
import { makeTestCore } from '../testing/fakes'
import { nextCheckFor } from '../pipeline/scheduler-timing'
import { makeReadyWorld, type World } from './test-helpers'

async function connect(w: World, target = 'r/astrology', productId = w.productId, reuseAccount = false): Promise<Channel> {
  return w.call('channels.connect', { productId, accountId: w.account.id, target, ...(reuseAccount ? { reuseAccount } : {}) })
}

describe('channels.connect', () => {
  it('creates an unassessed channel in setup and observe mode with default settings', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w, 'https://fake.test/r/astrology')
    expect(channel).toMatchObject({
      productId: w.productId,
      accountId: w.account.id,
      platform: 'fake',
      connectorId: 'fake',
      target: 'r/astrology',
      url: 'https://fake.test/r/astrology',
      mode: 'observe',
      status: 'setup',
      baselineDoneAt: null
    })
    expect(channel.settings).toEqual(DEFAULT_CHANNEL_SETTINGS)
    expect(channel.capabilities).toHaveLength(9)
    expect(channel.capabilities.every((c) => c.status === 'needs_check' && c.checkedAt === null)).toBe(true)
    expect(await w.call('channels.list', undefined)).toEqual([channel])
  })

  it('does nothing on the platform: no page is opened and nothing is sent', async () => {
    const w = await makeReadyWorld()
    await connect(w)
    expect(w.fake.calls).toEqual([])
    expect(w.fake.published).toEqual([])
    expect(w.t.browser.pages.size).toBe(0)
  })

  it('refuses the same product, account and address twice, whatever the spelling', async () => {
    const w = await makeReadyWorld()
    await connect(w, 'r/astrology')
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'https://fake.test/r/astrology/' })).toBe('duplicate')
    expect(await w.call('channels.list', undefined)).toHaveLength(1)
  })

  it('allows the same address for another product, and one account for several channels', async () => {
    const w = await makeReadyWorld()
    const other = w.addProduct('Another product')
    await connect(w, 'r/astrology')
    await connect(w, 'r/astrology', other, true)
    await connect(w, 'r/tarot')
    const channels = await w.call('channels.list', undefined)
    expect(channels).toHaveLength(3)
    expect(new Set(channels.map((c) => c.accountId)).size).toBe(1)
  })

  it('refuses unknown products and accounts, empty or unusable addresses, and addresses no connector handles', async () => {
    const w = await makeReadyWorld()
    expect(await w.refusal('channels.connect', { productId: 'nope', accountId: w.account.id, target: 'r/x' })).toBe('not_found')
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: 'nope', target: 'r/x' })).toBe('not_found')
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: w.account.id, target: '  ' })).toBe('invalid_input')
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'https://unknown.example/forum' })).toBe('no_connector')
    class Picky extends FakeConnector {
      override normalizeTarget(): never {
        throw new Error('That is not a community address')
      }
    }
    const picky = await makeReadyWorld({ fake: new Picky() })
    expect(await picky.refusal('channels.connect', { productId: picky.productId, accountId: picky.account.id, target: 'r/x' })).toBe('invalid_target')
  })

  it('announces the new channel', async () => {
    const w = await makeReadyWorld()
    w.changes.length = 0
    await connect(w)
    expect(w.changes).toContain('channels')
  })
})

describe('channels.updateSettings', () => {
  it('stores validated settings and returns the updated channel', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    const updated = await w.call('channels.updateSettings', {
      channelId: channel.id,
      settings: { languages: ['en', 'es'], style: 'warm, short', topics: ['astrology'], queries: ['birth chart app'], checkIntervalMin: 15, limits: { perHour: 1, perDay: 3 }, digestTime: '09:00', notifications: false, autoCategories: ['thanks'] }
    })
    expect(updated.settings).toEqual({ languages: ['en', 'es'], style: 'warm, short', topics: ['astrology'], queries: ['birth chart app'], checkIntervalMin: 15, lookBackDays: 30, limits: { perHour: 1, perDay: 3 }, autoCategories: ['thanks'], digestTime: '09:00', notifications: false, mix: [], postingSlots: [] })
    expect((await w.call('channels.list', undefined))[0].settings).toEqual(updated.settings)
  })

  it('keeps posting times in one order without repeats, and refuses what is not a day and a time', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    const updated = await w.call('channels.updateSettings', { channelId: channel.id, settings: { postingSlots: [{ weekday: 0, minute: 600 }, { weekday: 1, minute: 600 }, { weekday: 1, minute: 600 }] } })
    expect(updated.settings.postingSlots).toEqual([{ weekday: 1, minute: 600 }, { weekday: 0, minute: 600 }])
    for (const postingSlots of [[{ weekday: 7, minute: 0 }], [{ weekday: 1, minute: 1440 }], 'monday', [{ weekday: 1 }]]) {
      expect(await w.refusal('channels.updateSettings', { channelId: channel.id, settings: { postingSlots } as never })).toBe('invalid_input')
    }
    expect((await w.call('channels.list', undefined))[0].settings.postingSlots).toEqual(updated.settings.postingSlots)
  })

  it('refuses invalid values and leaves the stored settings untouched', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    for (const settings of [{ checkIntervalMin: 4 }, { limits: { perHour: -1 } }, { limits: { perDay: 2.5 } }, { digestTime: '25:00' }, { autoCategories: ['refund_request'] }]) {
      expect(await w.refusal('channels.updateSettings', { channelId: channel.id, settings: settings as never })).toBe('invalid_input')
    }
    expect((await w.call('channels.list', undefined))[0].settings).toEqual(DEFAULT_CHANNEL_SETTINGS)
  })

  it('refuses a first look of a negative, fractional or too long number of days', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    for (const lookBackDays of [-1, -5, 1.5, 31]) {
      expect(await w.refusal('channels.updateSettings', { channelId: channel.id, settings: { lookBackDays } })).toBe('invalid_input')
    }
    for (const lookBackDays of [0, 7, 30]) {
      expect((await w.call('channels.updateSettings', { channelId: channel.id, settings: { lookBackDays } })).settings.lookBackDays).toBe(lookBackDays)
    }
  })

  describe('a new interval and the planned check (DEC-040)', () => {
    const MIN = 60_000
    const plan = (w: World, channel: Channel, intervalMin: number, minutesFromNow: number | null, status = 'active'): string | null => {
      const at = minutesFromNow === null ? null : new Date(w.core.clock.now().getTime() + minutesFromNow * MIN).toISOString()
      w.core.db.prepare('UPDATE channels SET status = ?, next_check_at = ?, settings_json = json_set(settings_json, ?, ?) WHERE id = ?').run(status, at, '$.checkIntervalMin', intervalMin, channel.id)
      return at
    }
    const nextCheck = (w: World, channel: Channel): string | null => (w.core.db.prepare('SELECT next_check_at AS at FROM channels WHERE id = ?').get(channel.id) as { at: string | null }).at
    const inMinutes = (w: World, iso: string | null): number => (new Date(iso!).getTime() - w.core.clock.now().getTime()) / MIN

    it('moves the planned check earlier when the interval gets shorter', async () => {
      const w = await makeReadyWorld()
      const channel = await connect(w)
      plan(w, channel, 1440, 1000)
      await w.call('channels.updateSettings', { channelId: channel.id, settings: { checkIntervalMin: 60 } })
      expect(inMinutes(w, nextCheck(w, channel))).toBe(60)
    })

    it('keeps a planned check that is already sooner than the new interval, and one that the interval did not change', async () => {
      const w = await makeReadyWorld()
      const channel = await connect(w)
      const soon = plan(w, channel, 60, 10)
      await w.call('channels.updateSettings', { channelId: channel.id, settings: { checkIntervalMin: 1440 } })
      expect(nextCheck(w, channel)).toBe(soon)
      const later = plan(w, channel, 1440, 900)
      await w.call('channels.updateSettings', { channelId: channel.id, settings: { style: 'warm' } })
      expect(nextCheck(w, channel)).toBe(later)
    })

    it('leaves a channel with no planned check without one (paused, in setup, waiting for the owner)', async () => {
      const w = await makeReadyWorld()
      const channel = await connect(w)
      plan(w, channel, 1440, null, 'paused')
      await w.call('channels.updateSettings', { channelId: channel.id, settings: { checkIntervalMin: 60 } })
      expect(nextCheck(w, channel)).toBeNull()
    })

    it('uses the same time the scheduler would, jitter included, and never plans sooner than a minute', async () => {
      const w = await makeReadyWorld({ scheduleJitter: true })
      const channel = await connect(w)
      plan(w, channel, 1440, 1000)
      const updated = await w.call('channels.updateSettings', { channelId: channel.id, settings: { checkIntervalMin: 60 } })
      const planned = nextCheck(w, channel)
      expect(planned).toBe(nextCheckFor({ id: channel.id, lastRunAt: updated.lastRunAt, settings: updated.settings }, w.core.clock.now().getTime(), true))
      expect(Math.abs(inMinutes(w, planned) - 60)).toBeLessThanOrEqual(6)
    })
  })

  it('does not let automatic categories be emptied while the channel is in automatic mode', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    await w.call('channels.updateSettings', { channelId: channel.id, settings: { autoCategories: ['thanks'] } })
    await w.call('channels.setMode', { channelId: channel.id, mode: 'auto' })
    expect(await w.refusal('channels.updateSettings', { channelId: channel.id, settings: { autoCategories: [] } })).toBe('mode_not_allowed')
    expect((await w.call('channels.list', undefined))[0].settings.autoCategories).toEqual(['thanks'])
    await w.call('channels.updateSettings', { channelId: channel.id, settings: { autoCategories: ['faq'] } })
  })

  it('refuses an unknown channel', async () => {
    const w = await makeReadyWorld()
    expect(await w.refusal('channels.updateSettings', { channelId: 'nope', settings: {} })).toBe('not_found')
  })
})

describe('channels.setMode (REQ-003)', () => {
  const setCapability = (w: World, channelId: string, key: string, status: string): void => {
    const row = w.core.repos.channel(channelId)
    const capabilities = row.capabilities.map((c) => (c.key === key ? { ...c, status } : c))
    w.core.db.prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?').run(JSON.stringify(capabilities), channelId)
  }

  it('always allows observing and drafting, even where replying is forbidden or impossible', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    for (const status of ['restricted', 'unavailable']) {
      setCapability(w, channel.id, 'publish_reply', status)
      expect((await w.call('channels.setMode', { channelId: channel.id, mode: 'draft' })).mode).toBe('draft')
      expect((await w.call('channels.setMode', { channelId: channel.id, mode: 'observe' })).mode).toBe('observe')
    }
  })

  it('refuses approval and automatic modes when replying is restricted or unavailable', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    await w.call('channels.updateSettings', { channelId: channel.id, settings: { autoCategories: ['thanks'] } })
    for (const status of ['restricted', 'unavailable']) {
      setCapability(w, channel.id, 'publish_reply', status)
      for (const mode of ['approval', 'auto'] as const) {
        expect(await w.refusal('channels.setMode', { channelId: channel.id, mode })).toBe('mode_not_allowed')
      }
    }
    expect((await w.call('channels.list', undefined))[0].mode).toBe('observe')
  })

  it('explains why in words the person can act on', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    w.core.db
      .prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?')
      .run(JSON.stringify([{ key: 'publish_reply', status: 'restricted', detail: 'This account is banned from r/test.', checkedAt: null }]), channel.id)
    await expect(w.call('channels.setMode', { channelId: channel.id, mode: 'approval' })).rejects.toThrow(/not allowed by the community: This account is banned from r\/test/)
  })

  it('allows approval mode where replying still needs checking, and requires categories for automatic mode', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    expect((await w.call('channels.setMode', { channelId: channel.id, mode: 'approval' })).mode).toBe('approval')
    expect(await w.refusal('channels.setMode', { channelId: channel.id, mode: 'auto' })).toBe('mode_not_allowed')
    await w.call('channels.updateSettings', { channelId: channel.id, settings: { autoCategories: ['faq'] } })
    expect((await w.call('channels.setMode', { channelId: channel.id, mode: 'auto' })).mode).toBe('auto')
  })

  it('refuses a mode that does not exist and an unknown channel', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    expect(await w.refusal('channels.setMode', { channelId: channel.id, mode: 'yolo' as never })).toBe('invalid_input')
    expect(await w.refusal('channels.setMode', { channelId: 'nope', mode: 'draft' })).toBe('not_found')
  })
})

describe('core.services.channels.markCapabilityVerified', () => {
  it('is provided to the sending service and verifies a capability by actual use', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    w.t.clock.set('2026-11-09T08:30:00.000Z')
    w.changes.length = 0
    w.core.services.channels?.markCapabilityVerified(channel.id, 'publish_reply', 'Reply confirmed at https://fake.test/r/astrology/c/1')
    const stored = w.core.repos.channel(channel.id).capabilities
    expect(stored.find((c) => c.key === 'publish_reply')).toEqual({ key: 'publish_reply', status: 'verified', detail: 'Reply confirmed at https://fake.test/r/astrology/c/1', checkedAt: '2026-11-09T08:30:00.000Z' })
    expect(stored.filter((c) => c.status === 'verified')).toHaveLength(1)
    expect(w.changes).toContain('channels')
  })

  it('does not fail the sender when the channel has been removed meanwhile', async () => {
    const w = await makeReadyWorld()
    expect(() => w.core.services.channels?.markCapabilityVerified('gone', 'publish_post', 'x')).not.toThrow()
    expect(w.core.log.list(5).some((e) => e.level === 'warn' && /no longer exists/.test(e.message))).toBe(true)
  })
})

/** A send of the channel with its opportunity, draft and approval, attempted now, in the given state. */
function seedSend(w: World, channelId: string, state: 'confirmed' | 'unknown' | 'failed'): void {
  const now = w.core.clock.now().toISOString()
  const [opp, draft, approval, action] = [newId(), newId(), newId(), newId()]
  const db = w.core.db
  db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'reply', 'sent', 'https://fake.test/x', ?, ?)").run(opp, channelId, w.productId, now, now)
  db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'hello', 'ai', ?)").run(draft, opp, now)
  db.prepare("INSERT INTO approvals (id, draft_id, content_hash, account_id, destination, approved_by, approved_at) VALUES (?, ?, 'h', ?, 'https://fake.test/x', 'user', ?)").run(approval, draft, w.account.id, now)
  db.prepare(
    "INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, ?, 'h', ?, 'https://fake.test/x', ?, ?, 'user approval')"
  ).run(action, opp, draft, approval, w.account.id, state, now)
}

describe('channels.remove', () => {
  it('deletes a channel that never sent anything, together with its discussions, and frees the account', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    await w.call('channels.remove', { id: channel.id })
    expect(await w.call('channels.list', undefined)).toEqual([])
    await w.call('accounts.remove', { id: w.account.id })
  })

  it.each(['confirmed', 'failed'] as const)('refuses to remove a channel with a %s send of the last 24 hours: the account\'s limits still count it', async (state) => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    seedSend(w, channel.id, state)
    const error = await w.call('channels.remove', { id: channel.id }).catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'sent_recently' })
    expect((error as Error).message).toMatch(/can be removed after/)
    expect((error as Error).message).toMatch(/can be paused/)
    expect(w.core.repos.channel(channel.id)).toBeTruthy()
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM send_actions').get()).toEqual({ n: 1 })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toEqual({ n: 1 })
  })

  it('refuses while a send has no known result with the more specific reason', async () => {
    const w = await makeReadyWorld()
    for (const state of ['unknown', 'sending'] as const) {
      const channel = await connect(w, `r/room-${state}`)
      seedSend(w, channel.id, state as 'unknown')
      expect(await w.refusal('channels.remove', { id: channel.id })).toBe('unresolved_sends')
      expect(w.core.repos.channel(channel.id)).toBeTruthy()
    }
  })

  it('keeps refusing after an unresolved send was resolved, while it is still a send of the last day', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    seedSend(w, channel.id, 'unknown')
    w.core.db.prepare("UPDATE send_actions SET state = 'failed'").run()
    expect(await w.refusal('channels.remove', { id: channel.id })).toBe('sent_recently')
  })

  it('removes an old channel with its history once its last send is more than a day old, and the account stays', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    seedSend(w, channel.id, 'confirmed')
    const old = new Date(w.core.clock.now().getTime() - 25 * 60 * 60 * 1000).toISOString()
    w.core.db.prepare('UPDATE send_actions SET attempted_at = ?').run(old)
    await w.call('channels.remove', { id: channel.id })
    expect(await w.call('channels.list', undefined)).toEqual([])
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM send_actions').get()).toEqual({ n: 0 })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toEqual({ n: 0 })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE id = ?').get(w.account.id)).toEqual({ n: 1 })
  })

  it('still refuses an old channel while one of its sends has no known result, however old', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    seedSend(w, channel.id, 'unknown')
    w.core.db.prepare('UPDATE send_actions SET attempted_at = ?').run(new Date(w.core.clock.now().getTime() - 72 * 60 * 60 * 1000).toISOString())
    expect(await w.refusal('channels.remove', { id: channel.id })).toBe('unresolved_sends')
  })

  it('refuses an unknown channel', async () => {
    const w = await makeReadyWorld()
    expect(await w.refusal('channels.remove', { id: 'nope' })).toBe('not_found')
  })
})

describe('persistence across restarts (REQ-002)', () => {
  it('keeps the account, its session partition, settings and assessed capabilities', async () => {
    const dbPath = join(mkdtempSync(join(tmpdir(), 'ppd-restart-')), 'app.db')
    const first = makeTestCore({ dbPath, connectors: [new FakeConnector()] })
    const now = first.clock.now().toISOString()
    first.core.db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run('p1', 'Natal Mystic', now, now)
    const account = await first.core.router.call('accounts.create', { productId: 'p1', platform: 'fake', label: 'Natal Mystic Reddit' })
    const channel = await first.core.router.call('channels.connect', { productId: 'p1', accountId: account.id, target: 'r/astrology' })
    await first.core.router.call('channels.updateSettings', { channelId: channel.id, settings: { style: 'warm', checkIntervalMin: 20 } })
    const assessed = await first.core.router.call('channels.assess', { channelId: channel.id })
    await first.core.shutdown()

    const second = makeTestCore({ dbPath, connectors: [new FakeConnector()] })
    const [storedAccount] = await second.core.router.call('accounts.list', undefined)
    const [storedChannel] = await second.core.router.call('channels.list', undefined)
    expect(storedAccount).toMatchObject({ id: account.id, partition: account.partition, label: 'Natal Mystic Reddit' })
    expect(storedChannel.settings).toMatchObject({ style: 'warm', checkIntervalMin: 20 })
    expect(storedChannel.capabilities).toEqual(assessed.capabilities)
    expect(storedChannel.capabilities.find((c) => c.key === 'read_posts')?.checkedAt).not.toBeNull()
    await second.core.shutdown()
  })
})

describe('connector storage', () => {
  it('hands the application database to connectors that keep their own data in it', async () => {
    const bound: unknown[] = []
    class WithStorage extends FakeConnector {
      bindStorage(storage: { db: unknown; clock: unknown }): void {
        bound.push(storage)
      }
    }
    const t = makeTestCore({ connectors: [new WithStorage(), new FakeConnector({ id: 'plain' })] })
    expect(bound).toHaveLength(1)
    expect(bound[0]).toMatchObject({ db: t.core.db, clock: t.core.clock })
  })
})

describe('channels.rename (0.109.0)', () => {
  it('supports optional name on connect, renames a channel without altering target/url, validates length, and clears back to address', async () => {
    const w = await makeReadyWorld()
    const created = await w.call('channels.connect', {
      productId: w.productId,
      accountId: w.account.id,
      target: 'https://fake.test/astrology-beginners',
      name: '  Astrology   Beginners  '
    })
    expect(created).toMatchObject({
      target: 'r/astrology-beginners',
      url: 'https://fake.test/r/astrology-beginners',
      name: 'Astrology Beginners'
    })

    // Rename updates display name while preserving target & url untouched
    const renamed = await w.call('channels.rename', { channelId: created.id, name: 'Main Astrology Group' })
    expect(renamed).toMatchObject({
      target: 'r/astrology-beginners',
      url: 'https://fake.test/r/astrology-beginners',
      name: 'Main Astrology Group'
    })

    // Refuses over-length or control chars or unknown channel
    expect(await w.refusal('channels.rename', { channelId: created.id, name: 'x'.repeat(81) })).toBe('invalid_input')
    expect(await w.refusal('channels.rename', { channelId: created.id, name: 'bad\u0007name' })).toBe('invalid_input')
    expect(await w.refusal('channels.rename', { channelId: 'nope', name: 'Valid' })).toBe('not_found')

    // Clearing via null or empty string resets back to default address
    const cleared = await w.call('channels.rename', { channelId: created.id, name: null })
    expect(cleared).toMatchObject({ target: 'r/astrology-beginners', name: null })

    // Setting name identical to target normalizes to null (no redundant custom name)
    const sameAsTarget = await w.call('channels.rename', { channelId: created.id, name: 'r/astrology-beginners' })
    expect(sameAsTarget.name).toBeNull()
  })
})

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

describe('the owner\'s star and "hidden from the Overview"', () => {
  it('stars a channel and takes the star off, telling the screens, and changes nothing else about it', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    expect(channel).toMatchObject({ starred: false, overviewHidden: false })
    const scopes: string[] = []
    w.core.events.subscribe((event) => void (event.type === 'changed' && scopes.push(event.scope)))
    const starred = await w.call('channels.setStarred', { channelId: channel.id, starred: true })
    expect(starred).toEqual({ ...channel, starred: true })
    expect(scopes).toEqual(['channels'])
    // The same again changes nothing and tells nobody.
    await w.call('channels.setStarred', { channelId: channel.id, starred: true })
    expect(scopes).toEqual(['channels'])
    expect(await w.call('channels.setStarred', { channelId: channel.id, starred: false })).toEqual(channel)
    expect(await w.refusal('channels.setStarred', { channelId: channel.id, starred: 'yes' as never })).toBe('invalid_input')
    expect(await w.refusal('channels.setStarred', { channelId: 'nope', starred: true })).toBe('not_found')
  })

  it('hides a channel from the Overview only: it stays in the list, keeps its status, and the Overview says it is hidden', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    const hidden = await w.call('channels.setOverviewHidden', { channelId: channel.id, hidden: true })
    expect(hidden).toEqual({ ...channel, overviewHidden: true })
    expect(await w.call('channels.list', undefined)).toEqual([hidden])
    const view = await w.call('overview.get', { productId: w.productId, days: 7 })
    expect(view.channels).toMatchObject([{ channelId: channel.id, overviewHidden: true, starred: false }])
    expect(await w.call('channels.setOverviewHidden', { channelId: channel.id, hidden: false })).toEqual(channel)
    expect(await w.refusal('channels.setOverviewHidden', { channelId: channel.id, hidden: 1 as never })).toBe('invalid_input')
  })

  it('takes the star off a channel that is hidden, and gives none back when it is shown again; a hidden channel can be starred on its own', async () => {
    const w = await makeReadyWorld()
    const channel = await connect(w)
    await w.call('channels.setStarred', { channelId: channel.id, starred: true })
    expect(await w.call('channels.setOverviewHidden', { channelId: channel.id, hidden: true })).toMatchObject({ starred: false, overviewHidden: true })
    expect(await w.call('channels.setOverviewHidden', { channelId: channel.id, hidden: false })).toMatchObject({ starred: false, overviewHidden: false })
    await w.call('channels.setOverviewHidden', { channelId: channel.id, hidden: true })
    // The two are kept apart: a star does not show a hidden channel.
    expect(await w.call('channels.setStarred', { channelId: channel.id, starred: true })).toMatchObject({ starred: true, overviewHidden: true })
    const view = await w.call('overview.get', { productId: w.productId, days: 7 })
    expect(view.channels).toMatchObject([{ starred: true, overviewHidden: true }])
  })
})
