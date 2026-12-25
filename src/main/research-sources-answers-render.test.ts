// The Answers tab of a study, drawn as the application draws it: the stories with their provenance, their labels and the counts of what is shown.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { assumption, emptySample, held, invoke, link, presses, sampleOf, source, story, storyFixture, study, studyFixture } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AnalysisStory, ResearchSample } from '../shared/research'
import { DEFAULT_RESEARCH_FILTERS as REVIEW_DEFAULT_FILTERS } from '../shared/research-filters'

describe('the sources of a study', () => {
  const items = [
    source('a'),
    source('b', { included: false, counts: false, corrected: ['summary', 'spending'] }),
    source('c', { source: 'unverifiable', unverifiableAt: '2026-12-17T11:00:00.000Z', counts: false, origin: 'web_search', channel: 'example.com', region: '', publishedAt: null, title: '' })
  ]
  const stories = items.map((item) => storyFixture(item))

  it('renders actual Answers tab curation, linked and original provenance, active message counts and exact units', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS, unitDrilldown } = await import('../shared/research-filters')
    const linked = storyFixture(items[0]!, { effectiveOrigin: 'reply' })
    const sample: ResearchSample = {
      ...emptySample,
      messages: [
        { id: 'm1', url: 'https://reddit.com/comments/a/_/1', evidenceIds: ['a'] },
        { id: 'm2', url: 'https://reddit.com/comments/a/_/2', evidenceIds: ['a'] }
      ]
    }
    const props = {
      study: studyFixture, allStories: [linked, ...stories.slice(1)], visibleStories: [linked],
      assumptions: [], repliesView: undefined, sample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null,
      searchOpen: false, onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }
    const markup = renderToStaticMarkup(createElement(AnswersTab, props))
    expect(markup).toContain('Replies to your question')
    expect(markup).toContain('Originally found through')
    expect(markup).toContain('Chosen community')
    expect(markup).toContain('2 <span>Unique messages</span>')
    expect(markup).toContain('2 <span>messages in one story</span>')
    expect(markup).toContain('No longer verifiable')
    expect(markup).not.toContain('Original deleted · no longer verifiable')
    expect(markup).toContain('Region unknown')
    expect(markup).toContain('Date unknown')
    expect(markup).toContain('Corrected by you')
    expect(markup).toContain('Describes an actual payment')
    expect(markup).toContain('key quote, personal data removed')
    expect(markup).toContain('href="https://reddit.com/comments/a"')

    const selection = unitDrilldown('messages', sample.messages)
    const exact = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: selection }))
    expect(exact).toContain('Selected buyer messages')
    expect(exact).toContain('data-unit-id="m1"')
    expect(exact).toContain('data-unit-id="m2"')
    expect(exact.match(/data-testid="research-answer-row"/g)).toHaveLength(1)

    const activeOnly = renderToStaticMarkup(createElement(AnswersTab, {
      ...props, sample: { ...sample, messages: sample.messages.slice(0, 1) }
    }))
    expect(activeOnly).toContain('1 <span>Unique messages</span>')
    expect(activeOnly).not.toContain('2 <span>Unique messages</span>')

    presses.get('research-source-exclude')![0]!()
    presses.get('research-source-restore')![0]!()
    expect(invoke.mock.calls).toEqual([
      ['research.evidence.setIncluded', { productId: 'p', studyId: 's', evidenceId: 'a', included: false }],
      ['research.evidence.setIncluded', { productId: 'p', studyId: 's', evidenceId: 'b', included: true }]
    ])
  })

  it('keeps an unchanged label correction disabled and asks for no confirmation of a single label', async () => {
    const { LabelRow } = await import('../renderer/src/pages/research/AnswersTab')
    const onReview = vi.fn(async () => true)
    const props = { title: 'Payment status', value: 'paid', review: 'unconfirmed' as const, options: ['paid', 'free'], busy: false, onReview }
    held.preserveFormState = true
    held.hookNumber = 0
    const initial = renderToStaticMarkup(createElement(LabelRow, props))
    expect(initial).not.toContain('>Confirm<')
    expect(initial).not.toContain('AI label')
    presses.get('research-label-correct')![0]()
    held.hookNumber = 0
    const unchanged = renderToStaticMarkup(createElement(LabelRow, props))
    expect(unchanged).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-label-save"/)
    expect(unchanged).toContain('No changes to save.')
    expect(onReview).not.toHaveBeenCalled()
  })

  it('explains excluded-only Answers and keeps unavailable source addresses unlinked', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const retired = storyFixture(source('retired', { source: 'unverifiable', counts: false, url: '[link removed for privacy]' }))
    const markup = renderToStaticMarkup(createElement(AnswersTab, {
      study: studyFixture, allStories: [retired], visibleStories: [], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    expect(markup).toContain('All collected stories are excluded or unavailable.')
    expect(markup).toContain('Inspect the excluded or unverifiable stories below.')
    expect(markup).toContain('Source address removed for privacy.')
    expect(markup).not.toContain('href="[link removed for privacy]"')
    expect(markup).not.toContain('No included stories match the active filters.')
    expect(markup).not.toContain('Original deleted')
  })

  it('displays pending extraction separately from grounded no-data labels', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const story = storyFixture(source('pending'), { labelled: false, awaitingSourceRefresh: true, payment: 'no_data', scenario: 'other' })
    const props = {
      study: studyFixture, allStories: [story], visibleStories: [story], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }
    const current = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: null }))
    expect(current).toContain('Payment label awaiting extraction')
    expect(current).toContain('Some replies need a complete source refresh before AI labelling.')
    const saved = renderToStaticMarkup(createElement(AnswersTab, { ...props, drilldown: { label: 'Saved', evidenceIds: ['pending'], snapshotId: 'snap' } }))
    expect(saved).toContain('Scenario label awaiting extraction')
    expect(saved).toContain('Payment label awaiting extraction')
    expect(saved).not.toContain('No payment data')
    expect(saved).not.toContain('Other or unknown')
  })

  it('keeps a publication day on the same day in the real Answers tab', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const { DEFAULT_RESEARCH_FILTERS } = await import('../shared/research-filters')
    const day = storyFixture(source('day', { publishedAt: '2025-10-02' }))
    const markup = renderToStaticMarkup(createElement(AnswersTab, {
      study: studyFixture, allStories: [day], visibleStories: [day], assumptions: [], repliesView: undefined,
      sample: emptySample, filters: DEFAULT_RESEARCH_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    expect(markup).toContain('Oct 2, 2025')
  })
})

describe('what the study tabs show after the third review', () => {
  it('R130: the Answers detail asks for no confirmation of single labels and offers one press for a checked story', async () => {
    const { AnswersTab } = await import('../renderer/src/pages/research/AnswersTab')
    const render = (item: AnalysisStory) => renderToStaticMarkup(createElement(AnswersTab, {
      study, allStories: [item], visibleStories: [item], assumptions: [assumption()], repliesView: undefined,
      sample: sampleOf([item]), filters: REVIEW_DEFAULT_FILTERS, drilldown: null, searchOpen: false,
      onToggleSearch: () => {}, onClearFilters: () => {}, onClearDrilldown: () => {},
      onContinueToConclusions: async () => {}, onReload: () => {}
    }))
    const detail = (markup: string) => markup.slice(markup.indexOf('data-testid="research-story-labels"'))
    const waiting = detail(render(story('w', { labelled: false, payment: 'no_data', scenario: 'other', theme: '' })))
    expect(waiting).toContain('data-testid="research-story-stances"')
    expect(waiting).not.toContain('>Confirm<')
    expect(waiting).not.toContain('AI · not confirmed')
    expect(waiting).toContain('Labels awaiting extraction')
    expect(waiting).not.toMatch(/aria-pressed="true"/)
    // The owner can still set a value of their own.
    expect(waiting).toContain('data-testid="research-label-correct"')
    expect(waiting).toContain('data-testid="research-stance-for"')
    // A value the owner set on a waiting story is shown as theirs.
    const owned = detail(render(story('o', { labelled: false, payment: 'paid', reviews: { ...story('o').reviews, payment: 'corrected' },
      stances: [link({ stance: 'against', review: 'corrected' })] })))
    expect(owned).toContain('Corrected by you')
    expect(owned).toMatch(/aria-pressed="true"[^>]*data-testid="research-stance-against"|data-testid="research-stance-against"[^>]*aria-pressed="true"/)
    // A labelled story with one question version still pending: only that version's stance waits.
    const partly = detail(render(story('p', { pendingQuestionVersions: [2], stances: [link({ stance: 'for' }), link({ questionVersion: 2 })] })))
    expect(partly.match(/data-testid="research-stance-row"/g)).toHaveLength(2)
    const rows = partly.split('data-testid="research-stance-row"').slice(1)
    expect(rows[0]).not.toContain('not confirmed')
    expect(rows[0]).not.toContain('>Confirm<')
    expect(rows[1]).toContain('Labels awaiting extraction')
    expect(rows[1]).not.toContain('>Confirm<')
    // Once the AI has labelled the story, nothing asks for a confirmation of each label: one press says the story was checked.
    const labelled = detail(render(story('l')))
    expect(labelled).not.toContain('>Confirm<')
    expect(labelled).not.toContain('not confirmed')
    expect(labelled.match(/data-testid="research-story-confirm"/g)).toHaveLength(1)
    expect(labelled).toContain('All labels are right')
  })
})
