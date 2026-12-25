import { describe, expect, it, vi } from 'vitest'
import { AiError } from '../ports'
import { FakeEngine } from '../testing/fakes'
import { suggestChannels } from './ai-help'
import { suggestInput, json, suggestEngine } from './ai-help-fixture'

const idea = (platform: string, target: string, reason = 'Active community on the topic. Check the rules first.') => ({ platform, target, reason })

describe('suggestChannels', () => {
  it('returns the ideas from a good answer and gives the engine the passport, platforms and connected channels', async () => {
    const engine = suggestEngine(json({ suggestions: [idea('reddit', 'r/tarot'), idea('other', 'https://forum.example.com/', 'A forum for chart readers.')] }))
    const result = await suggestChannels(engine, suggestInput)
    expect(result).toEqual([
      { platform: 'reddit', target: 'r/tarot', reason: 'Active community on the topic. Check the rules first.' },
      { platform: 'other', target: 'https://forum.example.com/', reason: 'A forum for chart readers.' }
    ])
    expect(engine.calls).toHaveLength(1)
    const { prompt, system } = engine.calls[0]
    expect(prompt).toContain('Natal Mystic')
    expect(prompt).toContain('offer: Calculates a natal chart from birth data')
    expect(prompt).toContain('- reddit: Reddit')
    expect(prompt).toContain('- r/astrology')
    // The rules the owner relies on.
    expect(prompt).toMatch(/Do NOT invent addresses/)
    expect(prompt).toMatch(/leave that idea out/)
    expect(prompt).toMatch(/never a description or a sentence/)
    expect(prompt).toMatch(/rules need checking/)
    expect(prompt).toMatch(/at most 8/)
    expect(system).toMatch(/single JSON object/)
  })

  it('reads JSON inside a code fence or surrounded by chatter', async () => {
    const body = json({ suggestions: [idea('reddit', 'r/tarot')] })
    expect(await suggestChannels(suggestEngine('```json\n' + body + '\n```'), suggestInput)).toHaveLength(1)
    expect(await suggestChannels(suggestEngine(`Sure, here are my ideas:\n${body}\nGood luck!`), suggestInput)).toHaveLength(1)
  })

  it('accepts an empty list of ideas', async () => {
    const engine = suggestEngine(json({ suggestions: [] }))
    expect(await suggestChannels(engine, suggestInput)).toEqual([])
    expect(engine.calls).toHaveLength(1)
  })

  it('drops duplicates, channels that are already connected, and platforms it does not know', async () => {
    const engine = suggestEngine(
      json({
        suggestions: [
          idea('reddit', 'r/Tarot'),
          idea('REDDIT', '/r/tarot/'),
          idea('reddit', 'https://www.reddit.com/r/tarot'),
          idea('reddit', 'R/Astrology'), // already connected, other case
          idea('reddit', 'https://old.reddit.com/r/astrology/'), // already connected, as an address
          idea('facebook', 'Astrology Lovers'), // not a platform the application can connect
          idea('other', 'https://forum.example.com/'),
          idea('other', 'HTTP://WWW.FORUM.EXAMPLE.COM')
        ]
      })
    )
    const result = await suggestChannels(engine, suggestInput)
    expect(result.map((r) => [r.platform, r.target])).toEqual([
      ['reddit', 'r/Tarot'],
      ['other', 'https://forum.example.com/']
    ])
  })

  it('treats a connected entry written with a platform label as the same channel', async () => {
    const engine = suggestEngine(json({ suggestions: [idea('reddit', 'r/tarot'), idea('reddit', 'r/synastry')] }))
    const result = await suggestChannels(engine, { ...suggestInput, connected: ['reddit: r/Tarot'] })
    expect(result.map((r) => r.target)).toEqual(['r/synastry'])
  })

  it('keeps the platform key spelled as the application knows it', async () => {
    const result = await suggestChannels(suggestEngine(json({ suggestions: [idea(' Universal ', 'https://forum.example.com/')] })), suggestInput)
    expect(result[0].platform).toBe('universal')
  })

  it('caps the list at 8, the target at 200 characters and the reason at 200 plain characters', async () => {
    const many = Array.from({ length: 12 }, (_, i) => idea('reddit', `r/community${i}`))
    expect(await suggestChannels(suggestEngine(json({ suggestions: many })), suggestInput)).toHaveLength(8)

    const long = 'word '.repeat(80)
    const result = await suggestChannels(
      suggestEngine(
        json({
          suggestions: [
            idea('other', 'https://x.example/' + 'a'.repeat(200)), // too long to be an address: dropped
            idea('other', '   '), // empty
            idea('other', 'https://ok.example/', `**Great** place\n\n[see](https://x.example) <b>now</b> ${long}`)
          ]
        })
      ),
      suggestInput
    )
    expect(result).toHaveLength(1)
    expect(result[0].reason.length).toBeLessThanOrEqual(200)
    expect(result[0].reason).toBe(result[0].reason.trim())
    expect(result[0].reason).not.toMatch(/[*<>\n[\]]/)
    expect(result[0].reason.startsWith('Great place see now')).toBe(true)
  })

  it('never passes on credentials, instructions to automate, promises or non-web schemes', async () => {
    const engine = suggestEngine(
      json({
        suggestions: [
          idea('other', 'javascript:alert(1)'),
          idea('other', 'file:///etc/passwd'),
          idea('other', 'https://user:hunter2@forum.example.com/'),
          idea('other', 'https://a.example/', 'Log in with password: hunter2 and post.'),
          idea('other', 'https://b.example/', 'Use a bot to post replies every hour.'),
          idea('other', 'https://c.example/', 'Automatically reply to every new thread.'),
          idea('other', 'https://d.example/', 'Guaranteed to bring hundreds of users.'),
          idea('other', 'https://e.example/', 'Key sk-abcdefghijklmnopqrstuvwxyz123456 works here.'),
          idea('other', 'https://home.example/', 'Home automation fans discuss gadgets here. Check the rules first.')
        ]
      })
    )
    expect((await suggestChannels(engine, suggestInput)).map((r) => r.target)).toEqual(['https://home.example/'])
  })

  it('asks once more when the answer is not JSON, handing the problem back, and uses the second answer', async () => {
    const engine = suggestEngine((n) => (n === 1 ? 'I think Reddit is great for this.' : json({ suggestions: [idea('reddit', 'r/tarot')] })))
    const progress = vi.fn()
    const result = await suggestChannels(engine, suggestInput, { onProgress: progress })
    expect(result).toHaveLength(1)
    expect(engine.calls.map((c) => c.label)).toEqual(['channels.suggest', 'channels.suggest.repair'])
    expect(engine.calls[1].prompt).toContain(engine.calls[0].prompt)
    expect(engine.calls[1].prompt).toContain('I think Reddit is great')
    expect(engine.calls[1].prompt).toMatch(/no JSON object/)
    expect(progress).toHaveBeenCalled()
  })

  it('treats a wrong overall shape as unusable and asks once more', async () => {
    const engine = suggestEngine((n) => (n === 1 ? json({ suggestions: 'reddit' }) : json({ suggestions: [idea('reddit', 'r/tarot')] })))
    expect(await suggestChannels(engine, suggestInput)).toHaveLength(1)
    expect(engine.calls[1].prompt).toMatch(/"suggestions" must be an array/)
  })

  it('repairs once after the engine itself reports an unusable (empty) output', async () => {
    let calls = 0
    const engine = new FakeEngine().on('channels.suggest', () => {
      throw new AiError('invalid_output', 'empty answer')
    })
    engine.on('channels.suggest.repair', () => {
      calls++
      return json({ suggestions: [idea('reddit', 'r/tarot')] })
    })
    expect(await suggestChannels(engine, suggestInput)).toHaveLength(1)
    expect(calls).toBe(1)
  })

  it('fails with invalid_output after a second unusable answer, without a third attempt', async () => {
    const engine = suggestEngine('still not json')
    const error = await suggestChannels(engine, suggestInput).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect(error).toMatchObject({ kind: 'invalid_output' })
    expect(engine.calls).toHaveLength(2)
  })

  it('propagates a cancel and other engine failures untouched', async () => {
    const controller = new AbortController()
    controller.abort()
    const engine = suggestEngine(json({ suggestions: [] }))
    await expect(suggestChannels(engine, suggestInput, { signal: controller.signal })).rejects.toMatchObject({ kind: 'cancelled' })

    const unavailable = suggestEngine(json({ suggestions: [] }))
    unavailable.installed = false
    await expect(suggestChannels(unavailable, suggestInput)).rejects.toMatchObject({ kind: 'unavailable' })
    expect(unavailable.calls).toHaveLength(1)

    const timeout = new FakeEngine().on('channels.suggest', () => {
      throw new AiError('timeout', 'too slow')
    })
    await expect(suggestChannels(timeout, suggestInput)).rejects.toMatchObject({ kind: 'timeout' })
  })
})

describe('suggestChannels: an idea must be an address, not a description', () => {
  it('for an unknown site the target must be a full web address', async () => {
    const engine = suggestEngine(
      json({
        suggestions: [
          idea('other', 'forum.example.com'),
          idea('other', 'A forum for astrology readers'),
          idea('other', 'www.forum.example.com/astrology'),
          idea('other', 'https://forum.example.com/ sign up here'),
          idea('other', 'ftp://forum.example.com/'),
          idea('other', 'HTTP://forum.example.com/astrology'),
          idea('other', 'https://other.example.com/')
        ]
      })
    )
    expect((await suggestChannels(engine, suggestInput)).map((r) => r.target)).toEqual(['HTTP://forum.example.com/astrology', 'https://other.example.com/'])
  })

  it('for a known platform the target may not be a sentence (more than 3 words)', async () => {
    const engine = suggestEngine(
      json({
        suggestions: [
          idea('reddit', 'Reddit: a subreddit for beginner birth chart readings'),
          idea('reddit', 'a subreddit for beginners'),
          idea('reddit', 'one two three four'),
          idea('reddit', 'r/tarot'),
          idea('reddit', 'r/tarot readers club'), // three words: still allowed, the connector decides later
          idea('universal', 'https://forum.example.com/c/astrology'),
          idea('universal', 'Some forum about astrology and charts')
        ]
      })
    )
    expect((await suggestChannels(engine, suggestInput)).map((r) => r.target)).toEqual(['r/tarot', 'r/tarot readers club', 'https://forum.example.com/c/astrology'])
  })

  it('asks for addresses only and leaves unsure ideas out', async () => {
    const engine = suggestEngine(json({ suggestions: [] }))
    await suggestChannels(engine, suggestInput)
    expect(engine.calls[0].prompt).toMatch(/never a description or a sentence/)
    expect(engine.calls[0].prompt).toMatch(/leave that idea out/)
  })
})
