// The replies to a question of a study: linked threads, links attached by hand, and the drafts of a clarification.

// The fixture comes first: it puts the stand-ins in place before React and the tabs are loaded.
import { formHandlers, held, invoke, presses, source, studyFixture } from './research-sources-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ResearchClarificationDraft, ResearchDraftTarget, ResearchLinkedThreadStatus, ResearchReplyStory } from '../shared/research'

describe('the sources of a study', () => {
  it('keeps the manual link form filled after an existing grouped reply is refused', async () => {
    const { ManualLinkCard } = await import('../renderer/src/pages/research/RepliesPanel')
    const reload = vi.fn()
    const props = { study: studyFixture, view: { threads: [], manualLinks: [], manualChannels: [], clarificationSuggestion: '' }, stopped: null, reload }
    held.preserveFormState = true
    const screen = () => { held.hookNumber = 0; return renderToStaticMarkup(createElement(ManualLinkCard, props)) }
    screen()
    const event = (value: string) => ({ target: { value }, preventDefault: () => {} })
    formHandlers.get('research-manual-url')!(event('https://reddit.com/comments/abc/_/c1'))
    formHandlers.get('research-manual-summary')!(event('New owner summary'))
    expect(screen()).not.toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-manual-attach"/)
    invoke.mockRejectedValueOnce(new Error('This link already belongs to a grouped reply. Correct or restore that story in Answers.'))
    formHandlers.get('research-manual-form')!(event(''))
    await vi.waitFor(() => {
      const markup = screen()
      expect(markup).toContain('This link already belongs to a grouped reply. Correct or restore that story in Answers.')
      expect(markup).toContain('https://reddit.com/comments/abc/_/c1')
      expect(markup).toContain('New owner summary')
    })
    expect(reload).not.toHaveBeenCalled()
  })

  it('renders linked thread reply metadata, errors, multi-message story context, isolated clarification notice and manual link form', async () => {
    const { LinkedThreadCard, ManualLinkCard } = await import('../renderer/src/pages/research/RepliesPanel')
    const study = {
      id: 's', productId: 'p', question: 'What did parents pay for?', version: 1, audience: '', geography: '',
      language: 'en', period: '', hypothesis: '', pendingDecision: '', changeCondition: '', stage: 'replies' as const,
      paused: false, newReplies: 2, summaryVersion: null, summaryStale: false,
      createdAt: '2026-12-17T10:00:00.000Z', updatedAt: '2026-12-17T10:00:00.000Z'
    }
    const target = {
      channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
      accountId: 'a1', author: 'maria_vivaa', identity: 'maria_vivaa', role: 'Founder', profileKind: 'personal' as const,
      disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
    }
    const ev = source('r1', { origin: 'reply', summary: 'Parent paid $250 for cleanup.' })
    const onRefresh = vi.fn()
    const threadMarkup = renderToStaticMarkup(createElement(LinkedThreadCard, {
      study,
      suggestion: 'Did you end up paying?',
      busy: false,
      stopped: null,
      onRefresh,
      reload: () => {},
      thread: {
        id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
        provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: '2026-12-17T10:00:00.000Z',
        lastRunAt: '2026-12-17T11:00:00.000Z', lastSuccessAt: '2026-12-17T10:30:00.000Z',
        lastError: 'The thread could not be reached. Accumulated replies are kept.', lastErrorKind: 'unreachable',
        threadState: 'verifiable', removedAt: null, incompleteLastRead: true,
        newReplies: 2, uniqueMessages: 2, activeMessages: 2, deletedMessages: 0, ownMessages: 1, storyCount: 1,
        authorCurrent: true, canClarify: true, canClarifyReason: null,
        stories: [{
          storyKey: 'sk1', evidenceId: ev.id, evidence: ev,
          messages: [
            { id: 'm1', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_1', parentExternalId: 't3_abc', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/1', postedAt: '2026-12-17T10:10:00.000Z', excerpt: 'Paid $250 for help.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' },
            { id: 'm2', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_2', parentExternalId: 't1_own', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/2', postedAt: '2026-12-17T10:15:00.000Z', excerpt: 'Cleanup was included.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' }
          ],
          context: [
            { id: 'm1', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_1', parentExternalId: 't3_abc', storyKey: 'sk1', evidenceId: ev.id, isOwn: false, url: 'https://reddit.com/comments/abc/_/1', postedAt: '2026-12-17T10:10:00.000Z', excerpt: 'Paid $250 for help.', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' },
            { id: 'm_own', linkedThreadId: 'lt1', channelId: 'c1', threadExternalId: 't3_abc', messageExternalId: 't1_own', parentExternalId: 't1_1', storyKey: null, evidenceId: null, isOwn: true, url: 'https://reddit.com/comments/abc/_/own', postedAt: '2026-12-17T10:12:00.000Z', excerpt: 'Did that cover cleanup?', state: 'active', unavailableAt: null, firstSeenAt: '2026-12-17T10:20:00.000Z', lastSeenAt: '2026-12-17T10:30:00.000Z', updatedAt: '2026-12-17T10:20:00.000Z' }
          ],
          clarifyTargetMessageId: 'm2',
          clarifications: []
        }]
      }
    }))
    expect(threadMarkup).toContain('Verified existing thread')
    expect(threadMarkup).toContain('Incomplete read')
    expect(threadMarkup).toContain('The thread could not be reached. Accumulated replies are kept.')
    expect(threadMarkup).toContain('2 <span>messages in one story</span>')
    expect(threadMarkup).toContain('Own messages excluded')
    expect(threadMarkup).toContain('Clarification sending is disabled')
    presses.get('research-replies-refresh')![0]!()
    expect(onRefresh).toHaveBeenCalledOnce()

    const manualMarkup = renderToStaticMarkup(createElement(ManualLinkCard, {
      study,
      stopped: null,
      reload: () => {},
      view: {
        threads: [],
        manualChannels: [{ id: 'ig1', platform: 'instagram', target: '@vivaa', account: 'IG', readsComments: false }],
        manualLinks: [source('ml1', { origin: 'owner_link', summary: 'Manual IG story.', source: 'unverifiable', counts: false })],
        clarificationSuggestion: 'Did you pay?'
      }
    }))
    expect(manualMarkup).toContain('Manual verifiable links')
    expect(manualMarkup).toContain('Manual IG story.')
    expect(manualMarkup).toContain('No longer verifiable')
    expect(manualMarkup).not.toContain('Original deleted')
    expect(manualMarkup).toContain('Attach verifiable link')
    expect(manualMarkup).toContain('Enter a verifiable URL.')
    expect(manualMarkup).toMatch(/<button[^>]*disabled=""[^>]*data-testid="research-manual-attach"/)
  })

  it('shows removed linked originals in Questions and tracks previous clarification per actual message', async () => {
    const { ThreadLinks } = await import('../renderer/src/pages/research/QuestionsPanel')
    const { latestClarification, clarificationEditorKey, ClarificationEditor } = await import('../renderer/src/pages/research/RepliesPanel')
    const target: ResearchDraftTarget = {
      channelId: 'c1', platform: 'reddit', target: 'r/Miami', destination: 'https://www.reddit.com/r/Miami/',
      accountId: 'a1', author: 'maria', identity: 'maria', role: 'Founder', profileKind: 'personal',
      disclosure: 'Disclosure: I am affiliated with VIVAA.', key: 'k1'
    }
    const thread: ResearchLinkedThreadStatus = {
      id: 'lt1', questionVersion: 1, target, externalId: 't3_abc', url: 'https://reddit.com/comments/abc',
      provenance: 'owner_link', originalAuthorMatches: true, verifiedAt: '2026-12-17T10:00:00.000Z',
      threadState: 'removed', removedAt: '2026-12-18T10:00:00.000Z', lastRunAt: null, lastSuccessAt: null,
      lastError: null, lastErrorKind: null, incompleteLastRead: false, newReplies: 0, uniqueMessages: 0,
      activeMessages: 0, deletedMessages: 0, ownMessages: 0, storyCount: 0, authorCurrent: true, canClarify: true,
      canClarifyReason: null, stories: []
    }
    const markup = renderToStaticMarkup(createElement(ThreadLinks, {
      study: studyFixture, view: { questionVersion: 1, suggestion: { title: 'Question', text: 'Question text' },
        targets: [target], drafts: [], threads: [thread] }, reload: () => {}
    }))
    expect(markup).toContain('Original deleted · no longer verifiable')
    expect(markup).toContain('Last verified')
    expect(markup).not.toContain('Verified existing thread')

    const previous: ResearchClarificationDraft = {
      id: 'd1', linkedThreadId: 'lt1', evidenceId: 'e1', targetMessageId: 'm1', targetUrl: 'https://reddit.com/comments/abc/_/1',
      version: 1, author: target, text: 'Existing draft on m1', createdAt: '2026-12-17T10:00:00.000Z', rejectedAt: null,
      review: null, authorCurrent: true, targetActive: true
    }
    const base: ResearchReplyStory = {
      storyKey: 'story', evidenceId: 'e1', evidence: source('e1'), messages: [], context: [],
      clarifyTargetMessageId: 'm2', clarifications: [previous]
    }
    expect(latestClarification(base)).toBeUndefined()
    const earlier = { ...base, clarifyTargetMessageId: 'm1' }
    expect(latestClarification(earlier)?.id).toBe('d1')
    expect(clarificationEditorKey(base)).not.toBe(clarificationEditorKey(earlier))

    const editor = renderToStaticMarkup(createElement(ClarificationEditor, {
      study: studyFixture, thread: { ...thread, threadState: 'verifiable' }, story: base, suggestion: 'Question for m2', reload: () => {}
    }))
    expect(editor).toMatch(/<textarea[^>]*>Question for m2<\/textarea>/)
    const nextPrevious = { ...previous, id: 'd2', targetMessageId: 'm2', text: 'Current draft on m2' }
    expect(latestClarification({ ...base, clarifications: [previous, nextPrevious] })?.id).toBe('d2')
  })
})
