// REQ-004: quick.assess, the marketer that judges a quick post against the goal of the promotion.

import { afterEach, describe, expect, it } from 'vitest'
import type { ApiError } from '../../shared/api'
import type { QuickAssessArgs } from '../../shared/quick-ai'
import type { Channel } from '../../shared/types'
import { assessArgs, block, BORING, call, captionArgs, json, last, refusal, setup, stored, world } from './quick-help-fixture'
import { closeWorld, makeClaim } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

describe('quick.assess: the marketer', () => {
  const verdict = (over: Record<string, unknown> = {}): string =>
    JSON.stringify({
      goal: 'Get people to try the natal chart.',
      goalClaimIds: ['g1'],
      verdict: 'partly',
      summary: 'The caption is warm but does not say what to do next.',
      points: [
        { about: 'caption', good: false, text: 'It never says what the app does.' },
        { about: 'picture', good: true, text: 'The headline is short.' }
      ],
      suggestions: [],
      ...over
    })

  const withGoal = (): Channel => setup({ claims: [makeClaim('g1', 'The promotion aims to get astrology fans to try a free natal chart.', { section: 'goals' }), makeClaim('c1', 'Natal Mystic builds a natal chart from your birth date, time and place.')] })

  it('takes the goal from the approved knowledge and shows it, with the approved facts it rests on, in the passport\'s own words', async () => {
    const channel = withGoal()
    world.engine.on('quick.assess', verdict())
    const before = stored()

    const result = await call('quick.assess', assessArgs(channel))

    expect(result).toEqual({
      verdict: 'partly',
      summary: 'The caption is warm but does not say what to do next.',
      goal: 'Get people to try the natal chart.',
      goalBasis: ['The promotion aims to get astrology fans to try a free natal chart.'],
      points: [
        { about: 'caption', good: false, text: 'It never says what the app does.' },
        { about: 'picture', good: true, text: 'The headline is short.' }
      ],
      suggestions: []
    })
    expect(stored()).toBe(before)
    const task = last('quick.assess')
    expect(task?.agent).toBeUndefined()
    const context = JSON.parse(block(task?.prompt ?? '', 'context'))
    expect(context.knowledge.approvedClaims).toContainEqual({ id: 'g1', text: 'The promotion aims to get astrology fans to try a free natal chart.', section: 'goals', availability: 'confirmed' })
    expect(task?.system).toContain('claims of section "goals" state it')
    expect(block(task?.prompt ?? '', 'picture')).toContain('A card. Headline: "Your chart in a minute". Style: bold. Colour: indigo.')
    expect(block(task?.prompt ?? '', 'caption')).toBe(BORING)
  })

  it('reads the goal from the approved knowledge and from nothing else: not from a field of the product', async () => {
    const channel = withGoal()
    world.core.db.prepare('UPDATE products SET goals_json = ? WHERE id = ?').run(JSON.stringify([{ id: 'g1', targetAction: 'A goal typed into the Goal tab', successMetrics: ['signups'], notes: '' }]), world.product.id)
    world.engine.on('quick.assess', verdict())
    await call('quick.assess', assessArgs(channel))
    const prompt = last('quick.assess')?.prompt ?? ''
    expect(prompt).not.toContain('A goal typed into the Goal tab')
    expect(prompt).not.toContain('signups')
  })

  it('tells the caption help that the post shows a video it cannot see, and refuses a "video" that is not a yes or no', async () => {
    const channel = setup()
    world.engine.on('quick.caption', json({ caption: 'Watch the chart turn.' }))
    await call('quick.caption', captionArgs(channel, { caption: 'Watch this.', video: true }))
    const task = last('quick.caption')
    expect(task?.prompt).toContain('The owner is working on the caption of a video post for Instagram.')
    expect(task?.prompt).toContain('The post shows a video the owner chose. You cannot see or hear it')
    expect(task?.system).toContain('ONE picture or ONE video')
    await call('quick.caption', captionArgs(channel, { caption: 'Watch this.' }))
    expect(last('quick.caption')?.prompt).toContain('caption of a picture post')
    expect(last('quick.caption')?.prompt).not.toContain('The post shows a video')
    expect(await refusal('quick.caption', { ...captionArgs(channel, { caption: 'x' }), video: 'yes' })).toBe('invalid_input')
  })

  it('tells the platform\'s form, and the picture a file is: the marketer cannot see it', async () => {
    const channel = withGoal()
    world.engine.on('quick.assess', verdict())
    await call('quick.assess', assessArgs(channel, { picture: { kind: 'file' } }))
    const task = last('quick.assess')
    expect(block(task?.prompt ?? '', 'picture')).toBe('A picture file the owner chose. You cannot see it.')
    expect(JSON.parse(block(task?.prompt ?? '', 'context')).platform.captionLimit).toBe(2200)
    // A video in place of the picture: the marketer is told it is a video it cannot see or hear, and nothing more.
    await call('quick.assess', assessArgs(channel, { picture: { kind: 'video' } }))
    expect(block(last('quick.assess')?.prompt ?? '', 'picture')).toBe('A video the owner chose instead of a picture. You cannot see or hear it.')
    expect(JSON.parse(block(last('quick.assess')?.prompt ?? '', 'context')).platform.pictures).toBe('the post has one picture, one video, or a carousel of up to 10 cards')
    await call('quick.assess', assessArgs(channel, { picture: { kind: 'none' }, caption: '' }))
    expect(block(last('quick.assess')?.prompt ?? '', 'picture')).toBe('No picture has been chosen yet.')
    await call('quick.assess', assessArgs(channel, { picture: { kind: 'illustration', description: 'A night sky' } }))
    expect(block(last('quick.assess')?.prompt ?? '', 'picture')).toContain('An illustration, described as: "A night sky".')
  })

  it('refuses a goal that rests on no approved fact: it is handed back once, and refused when it stays so', async () => {
    const channel = withGoal()
    world.engine.on('quick.assess', verdict({ goalClaimIds: [] }))
    world.engine.on('quick.assess.repair', verdict({ goalClaimIds: [] }))
    expect(await refusal('quick.assess', assessArgs(channel))).toBe('suggest_failed')
    expect(world.engine.calls.map((c) => c.label)).toEqual(['quick.assess', 'quick.assess.repair'])
    expect(last('quick.assess.repair')?.prompt).toContain('the goal must rest on approved facts')
    world.engine.on('quick.assess', verdict({ goalClaimIds: ['not-approved'] }))
    world.engine.on('quick.assess.repair', verdict({ goalClaimIds: ['not-approved'] }))
    expect(await refusal('quick.assess', assessArgs(channel))).toBe('suggest_failed')
    world.engine.on('quick.assess.repair', verdict())
    expect(await call('quick.assess', assessArgs(channel))).toMatchObject({ goal: 'Get people to try the natal chart.' })
  })

  it('says so when the approved knowledge does not say what the promotion is for: no goal, no verdict, nothing to apply, whatever the AI added', async () => {
    const channel = setup()
    world.engine.on(
      'quick.assess',
      JSON.stringify({
        goal: null,
        goalClaimIds: [],
        verdict: 'on_goal',
        summary: 'The approved knowledge does not say what the promotion is meant to achieve.',
        points: [{ about: 'caption', good: true, text: 'Nice.' }],
        suggestions: [{ kind: 'caption', caption: 'Something else', why: 'x', usedClaimIds: [], statesProductFacts: false }]
      })
    )
    expect(await call('quick.assess', assessArgs(channel))).toEqual({ verdict: 'unclear', summary: 'The approved knowledge does not say what the promotion is meant to achieve.', goal: null, goalBasis: [], points: [], suggestions: [] })
  })

  it('offers a better caption and a better headline, and neither is applied: they are text the owner presses for, and they pass what a caption and a headline pass', async () => {
    const channel = withGoal()
    world.engine.on(
      'quick.assess',
      verdict({
        suggestions: [
          { kind: 'caption', caption: 'Read your chart in a minute. Try it free today. #astrology', why: 'Says what to do.', usedClaimIds: ['g1', 'c1'], statesProductFacts: true },
          { kind: 'headline', headline: 'Read your chart tonight', why: 'Shorter.', usedClaimIds: ['c1'], statesProductFacts: true }
        ]
      })
    )
    const result = await call<{ suggestions: unknown[] }>('quick.assess', assessArgs(channel))
    expect(result.suggestions).toEqual([
      { kind: 'caption', caption: 'Read your chart in a minute. Try it free today. #astrology', why: 'Says what to do.' },
      { kind: 'headline', headline: 'Read your chart tonight', why: 'Shorter.' }
    ])
  })

  it('never hands over a suggestion the checks would block', async () => {
    const channel = withGoal()
    const failing = async (suggestion: Record<string, unknown>, args: Partial<QuickAssessArgs> = {}): Promise<string> => {
      world.engine.on('quick.assess', verdict({ suggestions: [suggestion] }))
      world.engine.on('quick.assess.repair', verdict({ suggestions: [suggestion] }))
      try {
        await call('quick.assess', assessArgs(channel, args))
      } catch (error) {
        expect((error as ApiError).code).toBe('suggest_failed')
        return (error as ApiError).message
      }
      throw new Error('handed over')
    }
    const caption = { kind: 'caption', why: 'x', usedClaimIds: ['c1'], statesProductFacts: true }
    expect(await failing({ ...caption, caption: 'Only $5 a month' })).toContain('a price')
    expect(await failing({ ...caption, caption: 'x'.repeat(2201) })).toContain('Instagram takes at most 2200')
    expect(await failing({ ...caption, caption: '**Bold**' })).toContain('Markdown or HTML marks')
    expect(await failing({ kind: 'headline', headline: 'Free for everyone', why: 'x', usedClaimIds: ['c1'], statesProductFacts: true })).toContain('free')
    expect(await failing({ kind: 'headline', headline: 'natalmystic.com', why: 'x', usedClaimIds: ['c1'], statesProductFacts: true })).toContain('a card shows no link')
    // a headline can only be suggested for a card
    expect(await failing({ kind: 'headline', headline: 'Fine', why: 'x', usedClaimIds: ['c1'], statesProductFacts: true }, { picture: { kind: 'file' } })).toContain('only be suggested for a card')
    expect(await failing({ kind: 'poster', why: 'x', usedClaimIds: [], statesProductFacts: false })).toContain('"kind" is "caption" or "headline"')
  })

  it('keeps at most five points and two suggestions, and refuses a point that is not a point', async () => {
    const channel = withGoal()
    const points = Array.from({ length: 8 }, (_, i) => ({ about: 'caption', good: i % 2 === 0, text: `Point ${i + 1}.` }))
    world.engine.on('quick.assess', verdict({ points }))
    expect((await call<{ points: unknown[] }>('quick.assess', assessArgs(channel))).points).toHaveLength(5)
    world.engine.on('quick.assess', verdict({ points: [{ about: 'nowhere', good: true, text: 'x' }] }))
    world.engine.on('quick.assess.repair', verdict({ points: [{ about: 'nowhere', good: true, text: 'x' }] }))
    expect(await refusal('quick.assess', assessArgs(channel))).toBe('suggest_failed')
  })

  it('refuses an answer when the product knowledge changed while the AI worked', async () => {
    const channel = withGoal()
    world.engine.on('quick.assess', () => {
      world.knowledge.approved = [makeClaim('g1', 'Another goal altogether.', { section: 'goals' })]
      return verdict()
    })
    expect(await refusal('quick.assess', assessArgs(channel))).toBe('suggest_failed')
  })
})
