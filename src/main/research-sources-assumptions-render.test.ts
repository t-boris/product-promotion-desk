// The Assumptions tab of a study: the state the evidence suggests, the state the owner confirmed, and how many stories stand behind each.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { assumption, link, russian, story, study } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { AssumptionSummary } from '../shared/research'
import { DEFAULT_RESEARCH_FILTERS as REVIEW_DEFAULT_FILTERS, computeFilteredAssumptions, filterCountedStories } from '../shared/research-filters'

describe('what the study tabs show after the third review', () => {
  it('R132: the card of a confirmed assumption says when the evidence no longer is what was confirmed', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const render = (item: AssumptionSummary, filters = REVIEW_DEFAULT_FILTERS) => renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions: [item], filters, totalIncluded: 7, filteredIncludedCount: 7, onDrilldown: () => {}, onReload: () => {}
    }))
    const confirmed = { ownerState: 'supported' as const, state: 'supported' as const, ownerConfirmedAt: '2026-12-18T10:00:00.000Z' }
    const contested = render(assumption({ ...confirmed, suggestedState: 'contested', evidenceChangedSinceConfirmation: true }))
    expect(contested).toContain('Confirmed by owner')
    expect(contested).toContain('data-testid="research-assumption-outdated"')
    expect(contested).toContain('The stories counted for or against changed after you confirmed this state.')
    expect(contested).toMatch(/AI suggestion now<\/span>: <strong>Contested<\/strong>/)
    expect(contested).toContain('data-testid="research-assumption-reconfirm"')
    // Same suggestion, other stories than the owner confirmed for.
    const moved = render(assumption({ ...confirmed, suggestedState: 'supported', evidenceChangedSinceConfirmation: true }))
    expect(moved).toContain('data-testid="research-assumption-outdated"')
    expect(moved).toContain('data-testid="research-assumption-reconfirm"')
    // The owner chose another state than the evidence suggests, for the evidence still counted: said, with nothing to confirm again.
    const chosen = render(assumption({ ...confirmed, suggestedState: 'mixed', evidenceChangedSinceConfirmation: false }))
    expect(chosen).toContain('The evidence does not suggest the state you confirmed.')
    expect(chosen).not.toContain('data-testid="research-assumption-reconfirm"')
    for (const quiet of [assumption({ ...confirmed, evidenceChangedSinceConfirmation: false }), assumption({ ...confirmed }), assumption()]) {
      expect(render(quiet)).not.toContain('data-testid="research-assumption-outdated"')
    }
    for (const text of ['Confirm again', 'The stories counted for or against changed after you confirmed this state.',
      'The evidence does not suggest the state you confirmed.', 'AI suggestion now',
      'This label is still waiting for the AI. Set it yourself, or recalculate to get the AI label first.',
      'A question must be at most 1000 characters.', 'Each study detail must be at most 500 characters.',
      'The assumptions must be at most 6000 characters in total.',
      'Each story is counted once: a purchase, a payment or willingness to pay comes first, then an alternative or a search without a deal.'
    ]) expect(russian(text), text).not.toBe(text)
  })

  it('R62: under a filter the card keeps the state of the complete study and Confirm stays unavailable', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const stories = [
      story('paid', { payment: 'paid', stances: [link({ stance: 'for' })] }),
      story('free', { payment: 'free', scenario: 'alternative', stances: [link({ stance: 'against' })] })
    ]
    const base = [assumption({ suggestedState: 'mixed', state: 'mixed', linked: { evidenceIds: ['paid', 'free'], unconfirmed: 2, unconfirmedLabels: 2 } })]
    for (const filters of [{ ...REVIEW_DEFAULT_FILTERS, payment: 'paid' as const }, { ...REVIEW_DEFAULT_FILTERS, region: 'Nowhere' }]) {
      const counted = filterCountedStories(stories, filters)
      const shown = computeFilteredAssumptions(base, counted)
      expect(shown[0]).toMatchObject({ suggestedState: 'mixed', state: 'mixed' })
      expect(shown[0]!.linked.evidenceIds).toHaveLength(counted.length)
      const markup = renderToStaticMarkup(createElement(AssumptionsTab, {
        study, assumptions: shown, filters, totalIncluded: 2, filteredIncludedCount: counted.length, onDrilldown: () => {}, onReload: () => {}
      }))
      expect(markup.match(/<span class="badge[^"]*">([^<]*)<\/span>/g)).toEqual([
        '<span class="badge badge-warn">Mixed</span>', '<span class="badge badge-warn">AI suggestion · not confirmed</span>'])
      expect(markup).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-assumption-confirm"/)
      expect(markup).toMatch(/<select[^>]*disabled=""[^>]*data-testid="research-assumption-state-select"|<select[^>]*data-testid="research-assumption-state-select"[^>]*disabled=""/)
      expect(markup).toContain('Clear the filters to confirm an assumption state for the complete sample.')
    }
  })

  it('says how many stories take a side and never calls one story a supported or contested assumption', async () => {
    const { AssumptionsTab } = await import('../renderer/src/pages/research/AssumptionsTab')
    const { assumptionCounts } = await import('../shared/research-filters')
    const stories = [story('for', { stances: [link({ stance: 'for' })] }), ...['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => story(id))]
    const one = assumptionCounts(stories, 'a1')
    expect(one.suggestedState).toBe('insufficient')
    const render = (item: AssumptionSummary) => renderToStaticMarkup(createElement(AssumptionsTab, {
      study, assumptions: [item], filters: REVIEW_DEFAULT_FILTERS, totalIncluded: 9, filteredIncludedCount: 9, onDrilldown: () => {}, onReload: () => {}
    }))
    const card = render(assumption({ ...one, state: one.suggestedState }))
    expect(card).toContain('Not enough data')
    expect(card).not.toMatch(/<span class="badge[^"]*">Supported</)
    expect(card).toMatch(/Stories that take a side<\/span>: 1 <span>of<\/span> 9\./)
    expect(card).toContain('One or two stories show that this happens, not how common it is.')
    expect(card).not.toContain('unconfirmed labels')
    // One story against is no refutation either, and the card asks to look at it.
    const against = assumptionCounts([story('no', { stances: [link({ stance: 'against' })] }), ...stories.slice(1)], 'a1')
    expect(against.suggestedState).toBe('insufficient')
    expect(render(assumption({ ...against, state: against.suggestedState }))).toContain('Check the stories counted against: doing it oneself is not a refusal to pay.')
    // Three stories for and none against are enough to suggest a state, and the caution about one or two stories goes.
    const three = assumptionCounts([...['x', 'y', 'z'].map((id) => story(id, { stances: [link({ stance: 'for' })] })), ...stories.slice(1)], 'a1')
    expect(three.suggestedState).toBe('supported')
    expect(render(assumption({ ...three, state: three.suggestedState }))).not.toContain('One or two stories show that this happens')
    // The owner may confirm the new state as any other.
    expect(card).toMatch(/<option value="insufficient">Not enough data<\/option>/)
    for (const text of ['Not enough data', 'Stories that take a side', 'One or two stories show that this happens, not how common it is.',
      'Check the stories counted against: doing it oneself is not a refusal to pay.', 'Checked by you', 'Not checked by you', 'All labels are right',
      "The AI's labels are used as they are. Correct what is wrong; nothing has to be confirmed."]) expect(russian(text), text).not.toBe(text)
  })
})
