// The personal posts of the content mix: whose accounts get them, and what they may not say.

import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PERSONAL_POST_DAYS, defaultProfileAccountOptions, isPersonalHumanAccount } from '../../shared/personal-account'
import { rhythmMarkers } from '../../renderer/src/pages/posts/posts-calendar'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { mixTools } from './mix-fixture'

let world: World
afterEach(async () => {
  if (world) await closeWorld(world) // the first test here needs no world
})

const { run, drafts, count } = mixTools(() => world)

const PERSONAL_POST = JSON.stringify({
  topic: 'Rainy autumn evenings',
  title: 'Slow Sunday evening thoughts',
  text: 'There is something calm about the first real rainy evening in autumn — hot tea, open notebook, no rush. What helps you unwind on quiet weekends?',
  rationale: 'Fits a warm, reflective personal voice with an inviting everyday question.',
  mentionsProduct: false
})

describe('personal non-promotional posts for human profiles (0.107.0)', () => {
  it('identifies personal human accounts accurately vs business/brand Pages', () => {
    expect(isPersonalHumanAccount({ platform: 'facebook', kind: 'profile', profileId: null, access: 'browser' })).toBe(true)
    expect(isPersonalHumanAccount({ platform: 'instagram', kind: 'personal', profileId: null, access: 'browser' })).toBe(true)
    expect(isPersonalHumanAccount({ platform: 'facebook', kind: 'page', profileId: 'p1', access: 'browser' })).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'instagram', kind: 'professional', profileId: 'p1', access: 'browser' })).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'facebook', kind: null, profileId: 'p1', access: 'api' })).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'instagram', kind: null, profileId: 'p1', access: 'api' })).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'threads', kind: null, profileId: 'p1', access: 'browser' })).toBe(true)
    expect(isPersonalHumanAccount({ platform: 'threads', kind: null, profileId: 'p1', access: 'api' }, 'personal')).toBe(true)
    expect(isPersonalHumanAccount({ platform: 'threads', kind: null, profileId: 'p1', access: 'browser' }, 'business')).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'threads', kind: null, profileId: 'p1', access: 'api' }, 'business')).toBe(false)
    expect(isPersonalHumanAccount({ platform: 'reddit', kind: null, profileId: null, access: 'browser' })).toBe(false)

    // Default connection modes for Business vs Personal profiles (including Threads API on personal profiles!)
    const fb = { platform: 'facebook', api: { accountKind: 'Page', keyLabel: 'Page access token', steps: [] }, kinds: [{ id: 'profile', label: 'Personal profile', hint: '' }, { id: 'page', label: 'Page', hint: '' }] }
    const ig = { platform: 'instagram', api: { accountKind: 'developer app', keyLabel: 'Instagram access token', steps: [] }, kinds: [{ id: 'personal', label: 'Personal', hint: '' }, { id: 'professional', label: 'Professional', hint: '' }] }
    const th = { platform: 'threads', api: { accountKind: 'developer app', keyLabel: 'Threads access token', steps: [] }, signsInWith: 'instagram' }
    const rd = { platform: 'reddit' }
    expect(defaultProfileAccountOptions('business', fb)).toEqual({ access: 'api' })
    expect(defaultProfileAccountOptions('business', ig)).toEqual({ access: 'api' })
    expect(defaultProfileAccountOptions('business', th)).toEqual({ access: 'api' })
    expect(defaultProfileAccountOptions('business', rd)).toEqual({ access: 'browser' })
    expect(defaultProfileAccountOptions('personal', fb)).toEqual({ access: 'browser', kind: 'profile' })
    expect(defaultProfileAccountOptions('personal', ig)).toEqual({ access: 'browser', kind: 'personal' })
    expect(defaultProfileAccountOptions('personal', th)).toEqual({ access: 'api' })
    expect(defaultProfileAccountOptions('personal', rd)).toEqual({ access: 'browser' })
  })

  it('auto-enables personal_post (every 10 days) when linking a profile or connecting a channel, shows on calendar, and drafts without needing product facts', async () => {
    world = makeWorld({ mode: 'approval' })
    // Clear approved facts to prove personal posts work even while warming up a fresh personal account!
    world.core.db.prepare('DELETE FROM claims').run()

    // Attach the account to a human Profile → connected channel automatically gets personal_post every 10 days.
    const profile = await world.core.router.call('profiles.create', {
      label: 'Nata Mysti',
      platforms: ['fake'],
      accountIds: [world.account.id]
    })
    expect(profile.id).toBeTruthy()
    const chAfter = world.core.repos.channel(world.channel.id)
    expect(chAfter.settings.mix).toContainEqual({ kind: 'personal_post', enabled: true, everyDays: DEFAULT_PERSONAL_POST_DAYS })

    // Mix card surfaces personal_post enabled, and Posts calendar shows "Personal post" rhythm markers!
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    const pKind = card.kinds.find((k) => k.kind === 'personal_post')
    expect(pKind?.enabled).toBe(true)
    expect(pKind?.everyDays).toBe(DEFAULT_PERSONAL_POST_DAYS)
    const markers = rhythmMarkers([card], '2026-11-01', '2026-11-30', 0)
    expect([...markers.values()].flat()).toContain('Personal post')

    // Background mix prepares a strictly non-promotional draft without touching approvals/sends.
    world.engine.on('draft.personal', PERSONAL_POST)
    expect(await run()).toBe(1)
    const created = drafts()
    expect(created).toHaveLength(1)
    expect(created[0]?.reason).toMatch(/personal post/i)
    expect(count('approvals')).toBe(0)
    expect(count('send_actions')).toBe(0)

    // On-demand publications.suggestPersonal works directly too, and blocks product mentions or links!
    const direct = await world.core.router.call('publications.suggestPersonal', { channelId: world.channel.id })
    expect(direct.draft?.text).toContain('hot tea')
    expect(direct.draft?.link).toBeNull()

    world.engine.on(
      'draft.personal',
      JSON.stringify({
        topic: 'Sneaky promo',
        title: 'Try AstroChart today',
        text: `Check out ${world.product.name} at https://example.com!`,
        rationale: 'Sneaky.',
        mentionsProduct: false
      })
    )
    await expect(world.core.router.call('publications.suggestPersonal', { channelId: world.channel.id })).rejects.toMatchObject({
      code: 'blocked',
      message: expect.stringMatching(/must not mention|must not include links/i)
    })

    world.engine.on(
      'draft.personal',
      JSON.stringify({
        topic: 'Flagged',
        title: 'A post',
        text: 'A normal sentence.',
        rationale: 'Flagged by model.',
        mentionsProduct: true
      })
    )
    await expect(world.core.router.call('publications.suggestPersonal', { channelId: world.channel.id })).rejects.toMatchObject({
      code: 'blocked',
      message: expect.stringMatching(/must not promote or mention the product/i)
    })
  })
})
