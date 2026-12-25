// The Feed's finding rows, cards and the finding detail are rendered to markup here (the renderer has no test runner of its own): what the AI
// wrote is text and never markup, a notice offers nothing to approve or send, a link only opens a web address, and the lists look the same for a
// row of either kind. Times depend on the machine's zone, so none is asserted.

// The fixture comes first: it sets the window the modules below read as they load.
import { NOW, finding, html } from './feed-render-fixture'
import { createElement } from 'react'
import { describe, expect, it } from 'vitest'
import type { Finding, FindingCard, OpportunityCard } from '../shared/types'
import { FeedList } from '../renderer/src/pages/feed/FeedList'
import { FindingDetail } from '../renderer/src/pages/feed/FindingDetail'
import { FindingStream } from '../renderer/src/pages/feed/FindingStream'
import { ThreadTree } from '../renderer/src/pages/feed/FindingThread'
import { buildFeedRows } from '../renderer/src/pages/feed/feed-filter'
import { findingRowOf } from '../renderer/src/pages/feed/finding-rows'
import { SegmentedControl } from '../renderer/src/ui'

const detail = (over: Partial<Finding> = {}): string => html(createElement(FindingDetail, { row: findingRowOf(finding(over)) }))

describe('FindingDetail', () => {
  it('shows the post, the channel and the AI\'s note, and how far the AI looked', () => {
    const out = detail()
    expect(out).toContain('data-testid="finding-detail"')
    expect(out).toContain('Best birth chart apps?')
    expect(out).toContain('r/astrology')
    expect(out).toContain('Reddit')
    expect(out).toContain('by poster')
    expect(out).toContain('Asks for tools like ours.')
    expect(out).toContain('The AI’s note on how it relates to your goal')
    expect(out).toContain('Opened and read by the AI')
    expect(out).toContain('Noted')
  })

  it('says a post judged by its title was judged by its title', () => {
    expect(detail({ stage: 'title', label: 'skip' })).toContain('Judged by its title')
    expect(detail({ stage: 'title', label: 'skip' })).toContain('Judged not relevant')
  })

  it('writes what the AI and the page wrote as text: markup in it is shown, never run', () => {
    const wild = '<img src=x onerror=alert(1)><script>alert(2)</script>'
    const out = detail({ title: wild, relation: wild, author: wild })
    expect(out).not.toContain('<img')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('onerror=alert(1)>')
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(out).toContain('&lt;script&gt;alert(2)&lt;/script&gt;')
  })

  it('says the AI gave no reason, and that a post has no title, rather than leave a gap', () => {
    const out = detail({ relation: '   ', title: '  ' })
    expect(out).toContain('The AI gave no reason.')
    expect(out).toContain('Untitled post')
  })

  it('offers nothing to approve, save or send: its only action is the link to the post', () => {
    const out = detail()
    expect(out).not.toContain('<button')
    expect(out).not.toContain('<textarea')
    expect(out).not.toMatch(/Approve|Send|Save|Skip|Reject/)
    expect(out).toContain('A notice has nothing to send. Star it to find it again, or answer it from here.')
    expect(out.match(/<a /g)).toHaveLength(1)
  })

  it('opens the post in the app\'s own browser, never in the system\'s: no "_blank" link', () => {
    expect(detail()).not.toContain('target="_blank"')
    expect(detail()).toContain('<a class="btn" href="https://www.reddit.com/r/astrology/comments/f1/" rel="noreferrer" data-testid="finding-open-post" aria-busy="false">Open post</a>')
  })

  it('shows nothing of a thread for a post nobody read, and the post, the thread, whom to answer and the comment for one the AI read', () => {
    expect(detail()).not.toContain('finding-read')
    const out = detail({ about: 'Asks which app draws a chart with houses.', thread: 'Two people suggest apps; nobody explains houses.', replyTo: 'The author: the question is still open.', suggestedComment: 'Houses depend on the birth time.\n\nTry a free chart first.' })
    expect(out).toContain('data-testid="finding-about"')
    expect(out).toContain('Asks which app draws a chart with houses.')
    expect(out).toContain('Two people suggest apps; nobody explains houses.')
    expect(out).toContain('The author: the question is still open.')
    expect(out).toContain('Houses depend on the birth time.')
    expect(out).toContain('data-testid="finding-comment-copy"')
    // nothing posts or sends from here: the only buttons are the copy of the text and the opening of the post
    expect(out).not.toMatch(/Approve|Send|Post it|Reject/)
  })

  it('shows the comments of a thread under the post, each as plain text and indented by its depth, and nothing for an empty thread', () => {
    expect(html(createElement(ThreadTree, { comments: [] }))).toBe('')
    const out = html(
      createElement(ThreadTree, {
        comments: [
          { position: 0, depth: 0, author: 'anna', text: 'Try a free chart', url: '' },
          { position: 1, depth: 1, author: '', text: '<img src=x onerror=alert(1)>', url: '' }
        ]
      })
    )
    expect(out).toContain('data-testid="finding-thread-list"')
    expect(out).toContain('anna')
    expect(out).toContain('Try a free chart')
    expect(out).toContain('Someone')
    expect(out).toContain('data-depth="1"')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;img')
  })

  it('shows the AI\'s words as text, never as markup', () => {
    const out = detail({ about: '<img src=x onerror=alert(1)>', thread: '<b>bold</b>', replyTo: '<script>x</script>', suggestedComment: '<a href="https://evil.example">x</a>' })
    expect(out).not.toContain('<img')
    expect(out).not.toContain('<script')
    expect(out).not.toContain('<b>')
    expect(out).not.toContain('href="https://evil.example"')
  })

  it('opens only a web address: any other address is not a link', () => {
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<b>x</b>', '', 'not an address']) {
      const out = detail({ url })
      expect(out).not.toContain('href=')
      expect(out).not.toContain('Open post')
      expect(out).toContain('No address for this post.')
    }
  })

  it('tags a post found by the first look, and only that one', () => {
    expect(detail({ firstLook: true })).toContain('First look')
    expect(detail({ firstLook: true })).toContain('by the first look at this channel')
    expect(detail({ firstLook: false })).not.toContain('First look')
  })

  it('says when the time of the post is not known', () => {
    expect(detail({ postedAt: null })).toContain('Posting time unknown')
    expect(detail()).toContain('Posted ')
  })
})

describe('FeedList with findings', () => {
  const rows = new Map([
    ['f1', findingRowOf(finding({ id: 'f1', firstLook: true }))],
    ['f2', findingRowOf(finding({ id: 'f2', seenAt: '2026-11-15T09:00:00.000Z', title: '<b>Mod announcement</b>', relation: '<i>not about us</i>' }))]
  ])
  const days = [{ day: '2026-11-14', label: 'Yesterday', ids: ['f1', 'f2'] }]
  const out = html(createElement(FeedList, { days, rows, selectedId: 'f1', onSelect: () => undefined, label: 'Noted posts', now: NOW }))

  it('is a listbox of options named for what it holds, grouped under the day', () => {
    expect(out).toContain('role="listbox"')
    expect(out).toContain('aria-label="Noted posts"')
    expect(out).toContain('aria-label="Yesterday"')
    expect(out.match(/role="option"/g)).toHaveLength(2)
  })

  it('marks the selected row, and only it, as selected and in the tab order', () => {
    expect(out).toMatch(/aria-selected="true" tabindex="0" class="inbox-row feed-row finding-row selected unseen" data-testid="finding-row-f1"/)
    expect(out).toMatch(/aria-selected="false" tabindex="-1" class="inbox-row feed-row finding-row" data-testid="finding-row-f2"/)
  })

  it('shows a row\'s channel, how long ago the post was written, its title and the AI\'s line', () => {
    expect(out).toContain('r/astrology')
    expect(out).toContain('1 d ago')
    expect(out).toContain('Best birth chart apps?')
    expect(out).toContain('Asks for tools like ours.')
  })

  it('says an unread post is unread, in words and in a bold title, and a read one is quiet', () => {
    expect(out).toContain('<span class="sr-only">Unread. </span><strong>Best birth chart apps?</strong>')
    expect(out).toContain('data-unseen="true"')
    expect(out).toContain('data-unseen="false"')
    expect(out).not.toContain('<strong>&lt;b&gt;Mod announcement')
  })

  it('tags only the post the first look found', () => {
    expect(out.match(/First look/g)).toHaveLength(1)
    expect(out.indexOf('First look')).toBeLessThan(out.indexOf('data-testid="finding-row-f2"'))
  })

  it('writes a title and a line that are markup as text', () => {
    expect(out).not.toContain('<b>')
    expect(out).not.toContain('<i>')
    expect(out).toContain('&lt;b&gt;Mod announcement&lt;/b&gt;')
    expect(out).toContain('&lt;i&gt;not about us&lt;/i&gt;')
  })

  it('keeps the list of opportunities as it was: the same list shows their rows', () => {
    const opportunity = {
      opportunity: { id: 'o1', channelId: 'c1', productId: 'p1', kind: 'reply', source: 'new_post', state: 'draft', createdAt: '2026-11-14T10:00:00.000Z', updatedAt: '2026-11-14T10:00:00.000Z' },
      channelTarget: 'r/astrology',
      comment: null,
      discussion: { author: 'poster', title: 'A post', body: '' },
      draft: { text: 'A reply' },
      lastAction: null
    } as unknown as OpportunityCard
    const [row] = buildFeedRows([opportunity])
    const opportunities = html(createElement(FeedList, { days: [{ day: '2026-11-14', label: 'Yesterday', ids: ['o1'] }], rows: new Map([['o1', row]]), selectedId: 'o1', onSelect: () => undefined }))
    expect(opportunities).toContain('aria-label="Items in the feed"')
    expect(opportunities).toContain('data-testid="feed-row-o1"')
    expect(opportunities).toContain('New post · Reply drafted')
    expect(opportunities).not.toContain('finding-row')
  })
})

describe('the Noted tab\'s count', () => {
  it('sits in the tab\'s label beside its words', () => {
    const out = html(
      createElement(SegmentedControl<'decide' | 'noted'>, {
        label: 'State',
        name: 'feed-state',
        testIdPrefix: 'feed-state-',
        value: 'noted',
        onChange: () => undefined,
        options: [
          { value: 'decide', label: 'To decide 4' },
          { value: 'noted', label: createElement('span', null, 'Noted 7', createElement('span', { className: 'count neutral' }, '3')) }
        ]
      })
    )
    expect(out).toContain('To decide 4')
    expect(out).toContain('Noted 7<span class="count neutral">3</span>')
    expect(out).toContain('data-testid="feed-state-noted"')
  })
})

describe('FindingStream: the Noted posts as cards', () => {
  const stream = (cards: FindingCard[]): string =>
    html(createElement(FindingStream, { rows: cards.map(findingRowOf), markSeen: async () => {}, setStarred: async () => {} }))

  it('puts a star on every post: empty while the post is not starred, filled and pressed when it is', () => {
    const plain = stream([finding()])
    expect(plain).toContain('data-testid="stream-star"')
    expect(plain).toContain('aria-pressed="false"')
    expect(plain).toContain('aria-label="Star this post"')
    const starred = stream([finding({ starredAt: '2026-11-15T09:00:00.000Z' })])
    expect(starred).toContain('aria-pressed="true"')
    expect(starred).toContain('aria-label="Take the star off this post"')
  })

  it('says the AI would answer a post it called worth a reply, and says nothing of it for a post it only noted', () => {
    expect(stream([finding({ relation: 'Worth a reply: asks for a tool like ours.' })])).toContain('The AI would answer it')
    expect(stream([finding({ relation: 'Relates to the goal.' })])).not.toContain('The AI would answer it')
  })

  it('marks the account\'s own post, and only that one', () => {
    const out = stream([finding({ id: 'own', own: true }), finding({ id: 'other' })])
    expect(out.match(/data-own="true"/g)).toHaveLength(1)
    expect(out.match(/Your post/g)).toHaveLength(1)
  })

  it('has no Worth a reply list of its own: the card names the feed Noted posts', () => {
    expect(stream([finding()])).toContain('aria-label="Noted posts"')
  })

  it('has a Check with AI button on every post: a post not read in full says so, and the button asks to read it', () => {
    const unread = stream([finding()])
    expect(unread).toContain('data-testid="stream-check-ai"')
    expect(unread).toContain('Check with AI')
    expect(unread).toContain('data-testid="stream-unread"')
    expect(unread).toContain('has not read this post in full yet')
    expect(unread).not.toContain('Check again with AI')
    expect(unread).not.toContain('data-testid="stream-insights"')
  })

  it('shows what the AI read: what the thread says and the topics it raises, each with an idea for the owner\'s own post, as text', () => {
    const out = stream([
      finding({
        about: 'The author asks for a chart tool.',
        thread: 'Two people name apps.',
        analysis: 'People recommend free sites. <b>Nobody</b> explained the houses.',
        topics: [
          { topic: 'What houses mean', idea: 'A short post on the twelve houses.' },
          { topic: 'Free chart sites', idea: '' }
        ],
        readAt: '2026-11-15T09:00:00.000Z'
      })
    ])
    expect(out).toContain('data-testid="stream-analysis"')
    expect(out).toContain('What the thread says')
    expect(out).toContain('People recommend free sites. &lt;b&gt;Nobody&lt;/b&gt; explained the houses.')
    expect(out).not.toContain('<b>Nobody</b>')
    expect(out.match(/data-testid="stream-topic"/g)).toHaveLength(2)
    expect(out).toContain('Idea for your post: A short post on the twelve houses.')
    expect(out.match(/Idea for your post/g)).toHaveLength(1)
    // A post the AI read has no "Check with AI" button on the card: "Check again with AI" is an entry of its menu.
    expect(out).not.toContain('data-testid="stream-unread"')
    expect(out).not.toContain('data-testid="stream-check-ai"')
  })

  it('shows no analysis block for a post read with nothing to say about it', () => {
    expect(stream([finding({ about: 'It asks.', thread: 'Nothing.', readAt: '2026-11-15T09:00:00.000Z' })])).not.toContain('data-testid="stream-insights"')
  })
})
