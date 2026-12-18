// The sources of a study rendered to markup (the renderer has no test runner of its own): what a source shows in each state, what its buttons call,
// and that a recorded conclusion is listed as it was. The components import the application's transport, which is stubbed before they load.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Evidence } from '../shared/research'
import { translateText } from '../shared/i18n'
import type { Conclusions as ConclusionsComponent, SourceList as SourceListComponent } from '../renderer/src/pages/research/Sources'
import type * as Ui from '../renderer/src/ui'

const presses = new Map<string, (() => void)[]>()
vi.mock('../renderer/src/ui', async (original) => {
  const real = await original<typeof Ui>()
  return {
    ...real,
    Button: (props: Parameters<typeof real.Button>[0] & { 'data-testid'?: string }) => {
      const id = props['data-testid']
      if (id && props.onClick) presses.set(id, [...(presses.get(id) ?? []), props.onClick as () => void])
      return real.Button(props)
    }
  }
})

const source = (id: string, over: Partial<Evidence> = {}): Evidence => ({
  id, studyId: 's', url: `https://reddit.com/comments/${id}`, origin: 'community', channel: 'r/Miami', title: `Story ${id}`, publishedAt: '2025-08-02T10:00:00.000Z',
  summary: `Summary ${id}`, relevance: 'Describes an actual payment', region: 'Miami', situation: 'Home party', difficulty: '', action: '', outcome: '', spending: 'Paid $150',
  quote: 'best $150 I spent', included: true, source: 'verifiable', unverifiableAt: null, counts: true, corrected: [],
  firstSeenAt: '2026-12-17T10:00:00.000Z', lastSeenAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z', ...over
})

let SourceList: typeof SourceListComponent
let Conclusions: typeof ConclusionsComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ SourceList, Conclusions } = await import('../renderer/src/pages/research/Sources'))
})
beforeEach(() => presses.clear())

const rowsOf = (markup: string): string[] => markup.split('data-testid="research-source"').slice(1)

describe('the sources of a study', () => {
  const items = [
    source('a'),
    source('b', { included: false, counts: false, corrected: ['summary', 'spending'] }),
    source('c', { source: 'unverifiable', unverifiableAt: '2026-12-17T11:00:00.000Z', counts: false, origin: 'web_search', channel: 'example.com', region: '', publishedAt: null, title: '' })
  ]

  it('shows each source with its origin, why it is there, its marks and the counts that follow from them', () => {
    const onInclude = vi.fn()
    const markup = renderToStaticMarkup(createElement(SourceList, { items, busy: false, onInclude, onCorrect: async () => true }))
    expect(markup).toMatch(/data-testid="research-source-counts"[^>]*><span>1 <span>used in conclusions<\/span><\/span><span>1 <span>excluded by you<\/span><\/span><span>1 <span>no longer verifiable/)
    const [a, b, c] = rowsOf(markup) as [string, string, string]
    expect(a).toContain('r/Miami')
    expect(a).toContain('Describes an actual payment')
    expect(a).toContain('key quote, personal data removed')
    expect(a).toContain('Not stated')
    expect(a).toContain('href="https://reddit.com/comments/a"')
    expect(a).not.toMatch(/Excluded by you|no longer verifiable|Corrected by you/)
    expect(b).toMatch(/Excluded by you.*Corrected by you/s)
    expect(b).toContain('data-testid="research-source-restore"')
    expect(b).not.toContain('data-testid="research-source-exclude"')
    // A deleted original stays on the list with its mark and what it means; an unknown region or date is said to be unknown.
    expect(c).toContain('Original deleted · no longer verifiable')
    expect(c).toContain('Not used in new conclusions. Earlier conclusions are unchanged.')
    expect(c).toContain('Web search')
    expect(c).toMatch(/Region unknown.*Date unknown/s)
    expect(c).toContain('Summary c')
    expect(markup).toContain('Full text, children&#x27;s names, contacts and exact birth dates are never kept.')

    presses.get('research-source-exclude')![0]!()
    presses.get('research-source-restore')![0]!()
    expect(onInclude.mock.calls).toEqual([[items[0], false], [items[1], true]])
  })

  it('keeps a publication day on that day without inventing a time', () => {
    const markup = renderToStaticMarkup(createElement(SourceList, {
      items: [source('day', { publishedAt: '2025-10-02' })], busy: false, onInclude: () => {}, onCorrect: async () => true
    }))
    expect(markup).toContain('Oct 2, 2025 · ')
  })

  it('shows a region filter and takes only usable evidence to the conclusions stage', async () => {
    const { ConclusionSources } = await import('../renderer/src/pages/research/Sources')
    const markup = renderToStaticMarkup(createElement(SourceList, { items, busy: false, onInclude: () => {}, onCorrect: async () => true }))
    expect(markup).toMatch(/Filter by region.*All regions.*Region unknown.*Miami.*<\/select>/s)
    const evidence = renderToStaticMarkup(createElement(ConclusionSources, { items }))
    expect(evidence).toContain('Summary a')
    expect(evidence).not.toMatch(/Summary [bc]/)
    expect(renderToStaticMarkup(createElement(ConclusionSources, { items: items.slice(1) }))).toContain('too little evidence')
  })

  it('offers a separate retry only on each failed read and a direct continuation', async () => {
    const { SearchResults } = await import('../renderer/src/pages/research/SearchPanel')
    const onRetry = vi.fn()
    const onContinue = vi.fn()
    const markup = renderToStaticMarkup(createElement(SearchResults, {
      disabled: false, continueDisabled: false, onRetry, onContinue,
      view: {
        version: 1, running: false, runId: 'r', channels: [{ id: 'c', target: 'r/Test', account: 'Main' }],
        plan: { phrases: ['party'], period: '', language: '', web: true, channelIds: ['c'], links: [
          { url: 'https://example.test/down', channelId: null }, { url: 'https://example.test/empty', channelId: null }
        ] },
        results: [{ status: 'found', found: 2 }, { status: 'login', found: 0 }, { status: 'unreachable', found: 0 }, { status: 'empty', found: 0 }]
      }
    }))
    expect(markup).toMatch(/Partial results.*Web search.*Stories found.*r\/Test.*Sign-in required.*Page unreachable.*No matching stories/s)
    for (const retry of presses.get('research-retry')!) retry()
    expect(onRetry.mock.calls).toEqual([[1], [2]])
    presses.get('research-continue')![0]()
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('says so when there is nothing yet, and lists earlier conclusions as they were recorded', () => {
    const empty = renderToStaticMarkup(createElement(SourceList, { items: [], busy: false, onInclude: () => {}, onCorrect: async () => true }))
    expect(empty).toContain('No sources yet.')
    expect(empty).not.toContain('research-source-counts')
    expect(renderToStaticMarkup(createElement(Conclusions, { conclusions: [] }))).toBe('')
    const listed = renderToStaticMarkup(createElement(Conclusions, {
      conclusions: [{ id: 'k', studyId: 's', questionVersion: 1, text: 'Families pay for cleanup.', createdAt: '2026-12-17T10:00:00.000Z', evidence: [{ evidenceId: 'a', url: 'https://reddit.com/comments/a', origin: 'community', channel: 'r/Miami', summary: 'Summary a', quote: '' }] }]
    }))
    expect(listed).toContain('Families pay for cleanup.')
    expect(listed).toMatch(/1 <span>sources<\/span>/)
  })

  it('has Russian for every line of the section and for every refusal the owner can meet', () => {
    for (const text of [
      'Search plan', 'Search phrases', 'Search for stories', 'No matching stories', 'Page unreachable', 'Sign-in required', 'Partial results',
      'Continue to conclusions', 'Retry this step', 'Read through', 'Filter by region', 'All regions', 'Save plan', 'Add thread link',
      'Sources', 'used in conclusions', 'excluded by you', 'no longer verifiable', 'Web search', 'Chosen community', 'Reply to your question', 'Link you added',
      'Original deleted · no longer verifiable', 'Excluded by you', 'Corrected by you', 'Exclude', 'Restore', 'Region unknown', 'Date unknown',
      'Not used in new conclusions. Earlier conclusions are unchanged.', 'Details', 'Why included', 'key quote, personal data removed', 'Not stated', 'Open the original',
      'Correct', 'Undo my corrections', 'Save corrections', 'Earlier conclusions', 'Situation', 'Difficulty', 'Action', 'Outcome', 'Spending', 'Region', 'Key quote',
      'Source not found in this study.', 'A source needs a summary.', 'That part of a source cannot be corrected.', 'Loading sources…',
      'No sources yet. They appear here after a search or when replies arrive.'
    ]) expect(translateText(text, 'ru'), text).not.toBe(text)
  })
})
