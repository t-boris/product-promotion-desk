// How the screens name a post by its type (REQ-002): the review, the posts list and the inbox.

import { describe, expect, it } from 'vitest'
import { captionLabel } from '../shared/quick-post'
import type { Draft } from '../shared/types'
import { groupTitle } from '../renderer/src/pages/review/post-group'
import { rowSummary } from '../renderer/src/pages/inbox/inbox-groups'
import { buildPostRows, titleOf } from '../renderer/src/pages/posts/posts-filter'
import { headingOf, nameOf, ownPostSummary } from '../renderer/src/pages/review/quick/labels'
import type { OpportunityCard, PostGroupCard } from '../shared/types'
import { drawn, saved } from './quick-composer-fixture'

// ───────────────────────────── screens choose by the type of the post (REQ-002) ─────────────────────────────

describe('naming a post by its type', () => {
  const quick = { postType: 'quick' as const, title: null, text: 'Why does every astrology app ask for your birth time?\nIt changes your chart.' }
  const article = { postType: 'article' as const, title: 'Launch day', text: 'Body text of the article' }

  it('names a quick post by the first words of its caption, and an article by its title', () => {
    expect(nameOf(quick)).toBe('Why does every astrology app ask for your…')
    expect(nameOf(article)).toBe('Launch day')
    expect(nameOf({ postType: 'article', title: null, text: 'Just text here' })).toBe('Just text here')
  })

  it('never reads the title of a quick post, even when one is there', () => {
    expect(nameOf({ ...quick, title: 'A stray title' })).toBe(nameOf(quick))
  })

  it('gives a list the bold line of a post and says when the line already is all of the caption', () => {
    expect(headingOf(article)).toEqual({ heading: 'Launch day', repeats: false })
    expect(headingOf({ postType: 'article', title: null, text: 'No title' })).toEqual({ heading: null, repeats: false })
    expect(headingOf(quick)).toEqual({ heading: 'Why does every astrology app ask for your…', repeats: false })
    expect(headingOf({ postType: 'quick', title: null, text: 'Short caption' })).toEqual({ heading: 'Short caption', repeats: true })
    expect(headingOf({ postType: 'quick', title: null, text: '   ' })).toEqual({ heading: null, repeats: false })
  })

  it('gives a closed review card its one line, with the old fallbacks for an article', () => {
    expect(ownPostSummary(null)).toBe('New publication')
    expect(ownPostSummary(quick)).toBe(nameOf(quick))
    expect(ownPostSummary(article)).toBe('Launch day')
    expect(ownPostSummary({ postType: 'article', title: null, text: 'Body only' })).toBe('Body only')
    expect(ownPostSummary({ postType: 'article', title: null, text: '' })).toBe('New publication')
    expect(ownPostSummary({ postType: 'quick', title: null, text: '' })).toBe('New publication')
  })
})

function cardOf(draft: Partial<Draft> | null, over: Partial<{ id: string; kind: string; state: string }> = {}): OpportunityCard {
  return {
    opportunity: { id: over.id ?? 'o1', channelId: 'ig', productId: 'p1', kind: over.kind ?? 'standalone', state: over.state ?? 'draft', scheduledAt: null, updatedAt: '2026-11-01T00:00:00.000Z', reason: '', groupId: null },
    channelTarget: '@astro_daily',
    channelPlatform: 'instagram',
    draft: draft === null ? null : { ...saved(), ...draft },
    comment: null,
    discussion: null,
    lastAction: null
  } as unknown as OpportunityCard
}

describe('the posts list names a post by its type', () => {
  it('names a quick post by its caption and never as an empty draft, whatever its title says', () => {
    expect(titleOf(cardOf({ title: null, text: 'Mercury is in retrograde again' }))).toBe('Mercury is in retrograde again')
    expect(titleOf(cardOf({ title: null, text: '', attachments: [drawn] }))).toBe('Picture post')
    // A video with no caption is named by what it shows.
    expect(titleOf(cardOf({ title: null, text: '', card: null, attachments: [{ name: 'reel.mp4', path: '/m/v.mp4', mime: 'video/mp4', sha256: 'v', mediaId: 'v' }] }))).toBe('Video post')
    expect(titleOf(cardOf({ title: 'A stray title', text: 'The real caption' }))).toBe('The real caption')
  })

  it('names an article exactly as before: its title, else the first line, else its fallbacks', () => {
    const article = (over: Partial<Draft>) => cardOf({ postType: 'article', card: null, attachments: [], ...over })
    expect(titleOf(article({ title: '  Launch day  ', text: 'x' }))).toBe('Launch day')
    expect(titleOf(article({ title: null, text: '\n  First line\nSecond' }))).toBe('First line')
    expect(titleOf(article({ title: null, text: '' }))).toBe('Empty draft')
    expect(titleOf(article({ title: null, text: '', attachments: [drawn] }))).toBe('Picture post')
  })

  it('finds a quick post by the headline on its card as well as by its caption', () => {
    const rows = buildPostRows([cardOf({ text: 'Caption words', card: { style: 'bold', colour: 'indigo', shape: 'square', headline: 'Zodiac secrets', headlineEdited: true } })], [])
    expect(rows).toHaveLength(1)
    expect(rows[0].haystack).toContain('zodiac secrets')
    expect(rows[0].haystack).toContain('caption words')
  })

  it('names a group of quick posts by its caption', () => {
    const version = cardOf({ text: 'One caption for all', title: null }, { id: 'v1' })
    const group = { group: { id: 'g1', productId: 'p1', master: { title: null, text: 'One caption for all', link: null, attachments: [drawn], markup: 'legacy', postType: 'quick', card: saved().card }, createdAt: '2026-11-01T00:00:00.000Z' }, versions: [{ card: version, problems: [], edited: false, way: 'connector' }] } as unknown as PostGroupCard
    expect(groupTitle(group.group)).toBe('One caption for all')
    // A quick post has no title: one that is there by accident is never what names it.
    expect(groupTitle({ ...group.group, master: { ...group.group.master, title: 'A stray title' } })).toBe('One caption for all')
    expect(buildPostRows([], [group])[0].title).toBe('One caption for all')
    expect(groupTitle({ ...group.group, master: { ...group.group.master, postType: 'article', card: null, title: null, text: '' } })).toBe('Post for several channels')
  })
})

describe('a row of the inbox names a post by its type', () => {
  it('shows a quick post by its caption, and an article by its title, with the old fallback', () => {
    expect(rowSummary(cardOf({ title: null, text: 'Mercury is in retrograde again and again and again' })).who).toBe('Mercury is in retrograde again and again and…')
    expect(rowSummary(cardOf({ title: null, text: '' })).who).toBe('Picture post')
    expect(rowSummary(cardOf({ title: null, text: '', card: null, attachments: [{ name: 'reel.mp4', path: '/m/v.mp4', mime: 'video/mp4', sha256: 'v', mediaId: 'v' }] })).who).toBe('Video post')
    expect(rowSummary(cardOf({ postType: 'article', card: null, title: 'Launch day', text: 'x' })).who).toBe('Launch day')
    expect(rowSummary(cardOf({ postType: 'article', card: null, title: null, text: 'x' })).who).toBe('New post')
  })

  it('keeps the author of a comment for a reply', () => {
    const reply = { ...cardOf({ postType: 'article', card: null }, { kind: 'reply' }), comment: { author: 'ann', body: 'Nice' } } as unknown as OpportunityCard
    expect(rowSummary(reply).who).toBe('ann')
  })
})

describe('a label is short even without spaces to cut at', () => {
  it('cuts a caption of one long word and leaves a short one whole', () => {
    const label = captionLabel('x'.repeat(300))
    expect([...label]).toHaveLength(81)
    expect(label.endsWith('…')).toBe(true)
    expect(captionLabel('short label')).toBe('short label')
    expect(captionLabel('a'.repeat(80))).toBe('a'.repeat(80))
  })
})
