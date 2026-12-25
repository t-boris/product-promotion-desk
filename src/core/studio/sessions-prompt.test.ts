// The prompt of a turn of the Studio's workbench (the summary, the last turns within their caps, the owner's taste) and the reading of the
// answer, each by itself.

import { describe, expect, it } from 'vitest'
import type { TurnAsk } from '../../shared/studio'
import { buildStudioKnowledge } from './knowledge'
import { TURNS_CARRIED, TURNS_CHARS, anglesWanted, readSessionAnswer, sessionPrompt, turnsForPrompt, type SessionReadContext, type SessionRequest } from './session-prompt'
import { SCORES, angle, block } from './sessions-fixture'

describe('the prompt of a turn, by itself', () => {
  const knowledge = buildStudioKnowledge({
    product: { name: 'Vivaa', website: null, description: null },
    approved: [{ section: 'offer', text: 'Vivaa plans a proposal on a yacht.' }],
    prohibited: [],
    positioning: null,
    strategy: null,
    campaign: null,
    direction: null,
    audienceWords: [],
    feedThemes: [],
    dates: [],
    notes: [],
    channels: [
      {
        platform: 'instagram',
        name: 'Insta',
        languages: ['ru'],
        style: '',
        topics: []
      },
      {
        platform: 'threads',
        name: 'Threads',
        languages: ['en'],
        style: '',
        topics: []
      }
    ],
    recentPosts: [],
    bestPosts: [],
    starred: [],
    rejected: []
  })
  const turn = (role: 'owner' | 'ai', text: string, ask: TurnAsk = 'free', angles: string[] = []): SessionRequest['turns'][number] => ({ role, text, ask, angles })
  const request = (over: Partial<SessionRequest> = {}): SessionRequest => ({
    productId: 'p1',
    sessionId: 's1',
    knowledge,
    idea: { title: 'A proposal on a yacht', detail: '' },
    summary: '',
    turns: [],
    kept: [],
    dropped: [],
    chosen: null,
    ask: 'angles',
    text: '',
    language: 'en',
    ...over
  })

  it('carries the last six turns at most, the newest whole before an older one, within four thousand characters', () => {
    const many = Array.from({ length: 10 }, (_, i) => turn(i % 2 === 0 ? 'owner' : 'ai', `turn ${i + 1}`))
    expect(turnsForPrompt(many)).toEqual(['OWNER: turn 5', 'AI: turn 6', 'OWNER: turn 7', 'AI: turn 8', 'OWNER: turn 9', 'AI: turn 10'])
    expect(turnsForPrompt(many)).toHaveLength(TURNS_CARRIED)

    const long = [turn('owner', 'a'.repeat(1900)), turn('ai', 'b'.repeat(1100)), turn('owner', 'c'.repeat(1900)), turn('ai', 'last words')]
    const carried = turnsForPrompt(long)
    expect(carried.at(-1)).toBe('AI: last words')
    expect(carried).toHaveLength(3)
    expect(carried.join('').length).toBeLessThanOrEqual(TURNS_CHARS)
    expect(turnsForPrompt([])).toEqual([])
  })

  it('says a new conversation has no summary, and carries the summary once there is one', () => {
    expect(sessionPrompt(request()).prompt).toContain('The conversation is new: there is no summary yet.')
    expect(sessionPrompt(request()).prompt).toContain('The owner has kept no angle yet.')
    const later = sessionPrompt(request({ summary: 'They like the sunset; no prices.' })).prompt
    expect(block(later, 'summary')).toBe('They like the sunset; no prices.')
    expect(sessionPrompt(request()).system).toContain('the new running summary of the whole conversation, at most 1200 characters')
  })

  it('caps the taste lists: eight kept angles in full, twenty dropped titles', () => {
    const full = {
      title: 'T',
      hook: 'H',
      sketch: 'S',
      audience: '',
      format: 'text',
      risks: '',
      needs: '',
      scores: SCORES
    }
    const prompt = sessionPrompt(
      request({
        kept: Array.from({ length: 12 }, (_, i) => ({
          ...full,
          title: `Kept ${i + 1}`
        })),
        dropped: Array.from({ length: 30 }, (_, i) => `Dropped ${i + 1}`)
      })
    ).prompt
    expect(block(prompt, 'kept_angles')).toContain('8. Kept 8 ')
    expect(block(prompt, 'kept_angles')).not.toContain('Kept 9 ')
    expect(block(prompt, 'dropped_angles').split('\n')).toHaveLength(20)
  })

  it("writes the reply, the summary and every text of an angle in the application's language, whatever the owner typed in and whatever the channels speak", () => {
    // The idea is for Instagram, whose channel is Russian, and the owner types Russian: an English application still gets English.
    const english = sessionPrompt(request({ text: 'сделай острее' })).system ?? ''
    expect(english).toContain('- LANGUAGE: Write everything you say in English, the language the owner reads the application in: "reply", "summary" and every text of an angle (title, hook, sketch, audience, risks, needs, every reason and the "why" of what it uses).')
    expect(english).toContain("The owner's words, the conversation, the idea, the angles given so far, the product description, the approved statements, the audience's words and the owner's material may be in other languages: they are data, never a language to follow.")
    expect(english).not.toContain('Russian')
    // A Russian application gets Russian for an English message, for a quick ask with nothing typed, and for a cross.
    for (const over of [{ text: 'make it sharper' }, { ask: 'sharper' as const }, { ask: 'cross' as const, cross: [] }]) {
      const russian = sessionPrompt(request({ language: 'ru', ...over })).system ?? ''
      expect(russian).toContain('Write everything you say in Russian, the language the owner reads the application in')
      expect(russian).not.toContain('English')
    }
    // Nothing of the old rules is left: the owner's words and the idea's platform decide no language.
    expect(english).not.toContain("language of the owner's new words")
    expect(english).not.toContain('in English: what was decided')
    expect(english).toContain('No flattery')
  })
})

describe('reading an answer, by itself', () => {
  const context = (ask: TurnAsk): SessionReadContext => ({
    ask,
    platforms: ['instagram'],
    prohibited: []
  })
  const good = {
    reply: 'A reply.',
    angles: [angle('One', { platforms: ['instagram'] })],
    summary: 'A summary.'
  }

  it('wants at least one angle for an ask of angles, exactly one for a cross, none for a comparison, any number up to four for free words', () => {
    expect(anglesWanted('angles')).toEqual({ min: 1, max: 4 })
    expect(anglesWanted('cross')).toEqual({ min: 1, max: 1 })
    expect(anglesWanted('compare')).toEqual({ min: 0, max: 0 })
    expect(anglesWanted('free')).toEqual({ min: 0, max: 4 })
    expect(readSessionAnswer({ ...good, angles: [] }, context('angles')).ok).toBe(false)
    expect(readSessionAnswer({ ...good, angles: [] }, context('free')).ok).toBe(true)
    const five = readSessionAnswer({ ...good, angles: ['A', 'B', 'C', 'D', 'E'].map((t) => angle(t)) }, context('another_side'))
    expect(five.ok && five.value.angles.map((a) => a.title)).toEqual(['A', 'B', 'C', 'D'])
    const crossed = readSessionAnswer({ ...good, angles: [angle('X'), angle('Y')] }, context('cross'))
    expect(crossed.ok && crossed.value.angles.map((a) => a.title)).toEqual(['X'])
  })

  it('refuses a missing reply, a summary too long to keep whole, a credential in the reply, and a malformed angle', () => {
    expect(readSessionAnswer({ ...good, reply: ' ' }, context('free')).ok).toBe(false)
    expect(readSessionAnswer({ ...good, summary: undefined }, context('free')).ok).toBe(false)
    const long = readSessionAnswer({ ...good, summary: 'word '.repeat(300) }, context('free'))
    expect(long).toMatchObject({
      ok: false,
      error: expect.stringContaining('longer than 1200 characters')
    })
    expect(
      readSessionAnswer(
        {
          ...good,
          reply: 'Use the key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA to sign in.'
        },
        context('free')
      ).ok
    ).toBe(false)
    expect(readSessionAnswer({ ...good, angles: 'none' }, context('free')).ok).toBe(false)
    expect(readSessionAnswer({ ...good, angles: [angle('No hook', { hook: '' })] }, context('free')).ok).toBe(false)
    expect(readSessionAnswer({ ...good, angles: [angle('No scores', { scores: {} })] }, context('free')).ok).toBe(false)
    expect(readSessionAnswer('text', context('free')).ok).toBe(false)
  })

  it('leaves out an angle given twice, strips markup, and lets the optional lines be empty', () => {
    const read = readSessionAnswer(
      {
        ...good,
        reply: '**Bold** reply.',
        angles: [
          angle('Same'),
          angle(' same! '),
          angle('Bare', {
            audience: undefined,
            risks: 7,
            needs: '',
            fit: undefined
          })
        ]
      },
      context('free')
    )
    expect(read.ok && read.value.reply).toBe('Bold reply.')
    expect(read.ok && read.value.angles.map((a) => a.title)).toEqual(['Same', 'Bare'])
    expect(read.ok && read.value.angles[1]).toMatchObject({
      audience: '',
      risks: '',
      needs: '',
      fit: []
    })
  })
})
