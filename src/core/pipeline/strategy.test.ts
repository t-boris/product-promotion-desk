// Promotion Strategy systematized catalog, automatic AI selection, operational defaults, and prompt wiring (DEC-101, 0.103.0).

import { afterEach, describe, expect, it } from 'vitest'
import {
  IN_APP_STRATEGIES,
  PROMOTION_STRATEGIES,
  STRATEGY_FAMILIES,
  STRATEGY_IDS,
  mixSettingsForStrategy,
  strategyById
} from '../../shared/promotion-strategies'
import { activeStrategyBrief } from './strategy'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World | undefined
afterEach(async () => {
  if (world) {
    await closeWorld(world)
    world = undefined
  }
})

describe('promotion strategy catalog (DEC-101)', () => {
  it('defines 10 unique strategies across 4 families (8 in-app executable, 2 external advisory)', () => {
    expect(PROMOTION_STRATEGIES).toHaveLength(10)
    expect(new Set(PROMOTION_STRATEGIES.map((s) => s.id)).size).toBe(10)
    expect(PROMOTION_STRATEGIES.map((s) => s.id)).toEqual([...STRATEGY_IDS])
    expect(IN_APP_STRATEGIES).toHaveLength(8)
    for (const family of STRATEGY_FAMILIES) {
      expect(PROMOTION_STRATEGIES.some((s) => s.family === family)).toBe(true)
    }
    for (const s of PROMOTION_STRATEGIES) {
      expect(s.recommendedChannelLimit).toBeGreaterThanOrEqual(1)
      expect(s.recommendedPlatforms.length).toBeGreaterThan(0)
      expect(s.leadingSignals.length).toBeGreaterThan(0)
      expect(s.antiPatterns.length).toBeGreaterThan(0)
      const mix = mixSettingsForStrategy(s)
      expect(mix).toHaveLength(3)
      for (const entry of mix) {
        expect(entry.everyDays).toBeGreaterThanOrEqual(1)
        expect(entry.everyDays).toBeLessThanOrEqual(90)
      }
    }
  })
})

describe('PromotionStrategyService & automatic AI selection (DEC-101)', () => {
  it('proposes, auto-selects, applies safe operational defaults (focus limit, software flag, draft-only mix), and feeds AI prompts', async () => {
    world = makeWorld()
    const call = world.core.router.call.bind(world.core.router) as typeof world.core.router.call
    const productId = world.product.id
    const claimId = world.core.services.knowledge!.approvedClaims(productId)[0]!.id

    // Initial state: no strategy chosen yet, passport approved.
    const initial = await call('strategy.get', { productId })
    expect(initial).toMatchObject({ activeId: null, secondaryId: null, proposed: null, passportApproved: true })
    expect(activeStrategyBrief(world.core, productId)).toBeNull()

    // Propose without activating yet.
    world.engine.on(
      'strategy.recommend',
      JSON.stringify({
        primaryId: 'visual_seasonal',
        secondaryId: 'community_first',
        rationale: 'Astrology and visual gifts match Pinterest seasonal discovery 4-6 weeks ahead, paired with niche Reddit answers.',
        alternatives: [
          { id: 'product_shareable', reason: 'Strong once shareable natal chart cards are ready.' },
          { id: 'audience_hub', reason: 'Good later for recurring weekly forecasts.' }
        ]
      })
    )
    const proposed = await call('strategy.propose', { productId })
    expect(proposed.activeId).toBeNull()
    expect(proposed.proposed).toMatchObject({
      primaryId: 'visual_seasonal',
      secondaryId: 'community_first',
      alternatives: [
        { id: 'product_shareable', reason: 'Strong once shareable natal chart cards are ready.' },
        { id: 'audience_hub', reason: 'Good later for recurring weekly forecasts.' }
      ]
    })

    // Dismissing drops proposal without touching anything else.
    const dismissed = await call('strategy.dismiss', { productId })
    expect(dismissed.proposed).toBeNull()

    // Auto-select picks Launch-Wave, activates immediately, sets Bullseye channelLimit=3, enables software launch venues,
    // and updates connected channels' draft-only mix preset WITHOUT creating/approving/sending any posts.
    world.engine.on(
      'strategy.recommend',
      JSON.stringify({
        primaryId: 'launch_wave',
        secondaryId: 'founder_public',
        rationale: 'A new software tool benefits most from focused early-adopter launches backed by transparent founder updates.',
        alternatives: [{ id: 'search_geo', reason: 'Compounds after initial launch feedback.' }]
      })
    )
    const applied = await call('strategy.autoSelect', { productId, applyToChannels: true })
    expect(applied.view).toMatchObject({
      activeId: 'launch_wave',
      secondaryId: 'founder_public',
      chosenBy: 'ai',
      proposed: null
    })
    expect(applied.channelLimit).toBe(3)
    expect(applied.software).toBe(true)
    expect(applied.channelsUpdated).toBe(1)

    // Verify ProductChoices and channel draft-only mix updated cleanly, and zero send_actions/approvals created.
    const choices = await call('choices.get', { productId })
    expect(choices).toMatchObject({ channelLimit: 3, software: true })
    const updatedChannel = world.core.repos.channel(world.channel.id)
    expect(updatedChannel.settings.mix).toEqual(mixSettingsForStrategy(strategyById('launch_wave')!))
    expect((world.core.db.prepare('SELECT COUNT(*) AS n FROM send_actions').get() as { n: number }).n).toBe(0)
    expect((world.core.db.prepare('SELECT COUNT(*) AS n FROM approvals').get() as { n: number }).n).toBe(0)

    // Manual select with custom notes replaces active strategy cleanly, and rejects unsafe notes.
    const withNotes = await call('strategy.select', {
      productId,
      primaryId: 'community_first',
      secondaryId: 'search_geo',
      customNotes: 'Always answer the user question completely before mentioning the product.'
    })
    expect(withNotes).toMatchObject({
      activeId: 'community_first',
      secondaryId: 'search_geo',
      chosenBy: 'owner',
      customNotes: 'Always answer the user question completely before mentioning the product.'
    })
    await expect(
      call('strategy.select', {
        productId,
        primaryId: 'community_first',
        customNotes: 'auto-reply and buy followers with password secret'
      })
    ).rejects.toThrow(/plain guidance/i)

    // Active strategy brief is wired into PublicationsFlow.suggest prompt!
    world.engine.on(
      'draft.publication',
      JSON.stringify({
        topic: 'Helpful breakdown',
        title: 'How to read your first chart',
        text: 'A calm guide grounded in approved knowledge.',
        link: '',
        rationale: 'Matches community-first trust.',
        usedClaimIds: [claimId]
      })
    )
    await call('publications.suggest', { channelId: world.channel.id })
    const draftTask = world.engine.calls.find((c) => c.label === 'draft.publication')
    expect(draftTask?.prompt).toContain('Community-Led Trust')
    expect(draftTask?.prompt).toContain('Always answer the user question completely before mentioning the product.')

    // Active strategy is wired into channels.suggest!
    world.engine.on('channels.suggest', JSON.stringify({ suggestions: [{ platform: 'reddit', target: 'r/astrology', reason: 'Active community; check rules first.' }] }))
    await call('channels.suggest', { productId })
    const suggestTask = world.engine.calls.find((c) => c.label === 'channels.suggest')
    expect(suggestTask?.prompt).toContain('Active promotion strategy: Community-Led Trust')

    // Active strategy is wired into channels.preparePlan!
    world.engine.on(
      'channels.plan',
      JSON.stringify({
        summary: 'Focus on helpful answers.',
        steps: [{ title: 'Answer questions', detail: 'Reply to open threads.', format: 'other', youPrepare: null, frequency: 'daily', kind: 'replies', everyDays: null }],
        watchOut: ['Check posting frequency']
      })
    )
    await call('channels.preparePlan', { channelId: world.channel.id })
    const planTask = world.engine.calls.find((c) => c.label === 'channels.plan')
    expect(planTask?.prompt).toContain('Active promotion strategy: Community-Led Trust')

    // Clearing active strategy works and preserves channels.
    const cleared = await call('strategy.clear', { productId })
    expect(cleared.activeId).toBeNull()
    expect(activeStrategyBrief(world.core, productId)).toBeNull()
  })

  it('rejects advisory-only strategies as AI auto-selection primary and repairs invalid output', async () => {
    world = makeWorld()
    const call = world.core.router.call.bind(world.core.router) as typeof world.core.router.call
    world.engine.on(
      'strategy.recommend',
      JSON.stringify({ primaryId: 'paid_performance', secondaryId: null, rationale: 'Buy ads.', alternatives: [] })
    )
    world.engine.on(
      'strategy.recommend.repair',
      JSON.stringify({
        primaryId: 'founder_public',
        secondaryId: null,
        rationale: 'Transparent founder updates fit this solo product best.',
        alternatives: []
      })
    )
    const res = await call('strategy.propose', { productId: world.product.id })
    expect(world.engine.calls.map((c) => c.label)).toEqual(['strategy.recommend', 'strategy.recommend.repair'])
    expect(res.proposed?.primaryId).toBe('founder_public')
  })
})
