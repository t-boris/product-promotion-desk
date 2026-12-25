// Collecting the sources of a study: the form of the study, the search with its failed reads, corrections of a source, and the words of the section in Russian.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { presses, source, studyFixture } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'

describe('the sources of a study', () => {
  it('makes no-op study and source saves unavailable and shows why', async () => {
    const { StudyForm } = await import('../renderer/src/pages/research/StudyForm')
    const { CorrectionForm } = await import('../renderer/src/pages/research/Sources')
    const study = renderToStaticMarkup(createElement(StudyForm, { productId: 'p', study: studyFixture, onCancel: () => {}, onSaved: () => {} }))
    expect(study).toContain('No changes to save.')
    expect(study).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-save"/)
    const correction = renderToStaticMarkup(createElement(CorrectionForm, { item: source('a'), busy: false, onCancel: () => {}, onSave: async () => {} }))
    expect(correction).toContain('No changes to save.')
    expect(correction).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-source-save"/)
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
        results: [{ status: 'found', found: 2 }, { status: 'login', found: 0 }, { status: 'unreachable', found: 0 }, { status: 'empty', found: 0, unplaced: 2 }]
      }
    }))
    expect(markup).toContain('<span>Left out: a part of the site is excluded, and the page does not tell which part it is from</span>: 2')
    expect(markup).toMatch(/Partial results.*Web search.*Stories found.*r\/Test.*Sign-in required.*Page unreachable.*No matching stories/s)
    for (const retry of presses.get('research-retry')!) retry()
    expect(onRetry.mock.calls).toEqual([[1], [2]])
    presses.get('research-continue')![0]()
    expect(onContinue).toHaveBeenCalledOnce()
  })

  it('has Russian for every line of the section and for every refusal the owner can meet', () => {
    for (const text of [
      'Search plan', 'Search phrases', 'Search for stories', 'No matching stories', 'Page unreachable', 'Sign-in required', 'Partial results',
      'Continue to conclusions', 'Retry this step', 'Read through', 'Save plan', 'Add thread link',
      'Sources', 'Web search', 'Chosen community', 'Reply to your question', 'Link you added',
      'Original deleted · no longer verifiable', 'Excluded by you', 'Corrected by you', 'Exclude', 'Restore', 'Region unknown', 'Date unknown',
      'Details', 'Why included', 'key quote, personal data removed', 'Not stated', 'Open the original',
      'Correct', 'Undo my corrections', 'Save corrections', 'Earlier conclusions', 'Situation', 'Difficulty', 'Action', 'Outcome', 'Spending', 'Region', 'Key quote',
      'The source holds a password or a key.', 'The source has no summary.', 'Unknown question version.',
      'Source not found in this study.', 'A source needs a summary.', 'That part of a source cannot be corrected.',
      'Linked thread replies', 'Refresh replies', 'Last successful read', 'Not refreshed yet', 'Stories', 'Unique messages',
      'Own messages excluded', 'Deleted or unavailable', 'Reply context', 'Your message', 'Buyer reply', 'Clarification draft',
      'Clarification sending is disabled. Drafts are reviewed locally from the original author account only; automatic replies are disabled.',
      'Save clarification version', 'Clarification history', 'Manual verifiable links', 'Attach verifiable link',
      'This channel does not support automated comment reading; attaching links manually keeps them verifiable.',
      'Labelling research story', 'Sign in to the selected Reddit account to refresh replies.',
      'Solve the CAPTCHA on the selected account to refresh replies.', 'The selected channel cannot read the thread right now. Accumulated replies are kept.',
      'This link already belongs to a grouped reply. Correct or restore that story in Answers.',
      'Enter a verifiable URL.', 'Enter a summary.', 'Save a clarification version before marking it reviewed.',
      'Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.'
    ]) expect(translateText(text, 'ru'), text).not.toBe(text)
  })

  it('renders friendly collection issue labels and translates controlled fallback text and dynamic UI labels', async () => {
    const { CollectionIssue, evidenceDisplayText } = await import('../renderer/src/pages/research/labels')
    const issue = renderToStaticMarkup(createElement(CollectionIssue, { source: 'web', status: 'failed: login', questionVersion: 1 }))
    expect(issue).toContain('Web search')
    expect(issue).toContain('Search failed')
    expect(issue).toContain('Sign-in required')
    expect(issue).not.toContain('failed: login')
    const russian = (text: string) => translateText(text, 'ru')
    expect(evidenceDisplayText('Buyer reply in r/Miami (1 message in thread).', russian)).toBe('Ответ покупателя в r/Miami (одно сообщение в ветке).')
    expect(evidenceDisplayText('Buyer reply in r/Miami (3 messages in one story).', russian)).toContain('сообщений в истории: 3')
    expect(evidenceDisplayText('Actual evidence text', russian)).toBe('Actual evidence text')
    for (const text of [
      'Web search', 'Search failed', 'Search interrupted', 'Incomplete read', 'Sign-in required', 'Waiting for results',
      'Selected buyer messages', 'Selected source threads', 'These are the exact records behind the count. The story list below provides their context.',
      'This is not evidence of zero demand — only that the active filters match no story in this sample.',
      'Evidence state for {assumption}', 'Account in your hands', 'Last verified',
      'Question version', 'Payment status', 'Scenario', 'Linked stories', 'For', 'Against', 'Unclear',
      'Choose an available AI engine in Settings to read research stories.',
      'Disclosure: I am affiliated with', 'Could you share a relevant past experience?'
    ]) expect(russian(text), text).not.toBe(text)
  })
})
