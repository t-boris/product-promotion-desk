// The boundary a stranger's story crosses to become a research record (DEC-066; REQ-019 criteria 4 and 5).

import { inspect } from 'node:util'
import { describe, expect, it } from 'vitest'
import { EVIDENCE_LIMITS } from '../../shared/research'
import { QUOTE_SHARE, ResearchRead, canonicalAddress, holdsResearchRead, minimize, publicAddress, quotesTooMuch, refuseResearchRead } from './intake'
import { NAME } from './scrub'

describe('the canonical address', () => {
  it.each([
    ['https://www.reddit.com/r/Miami/comments/1AbC2/kids_party_help/?utm_source=share&utm_medium=web2x&context=3', 'https://reddit.com/comments/1abc2'],
    ['http://old.reddit.com/r/miami/comments/1abc2/another_title#top', 'https://reddit.com/comments/1abc2'],
    ['https://redd.it/1abc2', 'https://reddit.com/comments/1abc2'],
    ['https://reddit.com/comments/1abc2', 'https://reddit.com/comments/1abc2'],
    ['https://www.reddit.com/r/Miami/comments/1abc2/kids_party_help/K9zz1/', 'https://reddit.com/comments/1abc2/_/k9zz1'],
    ['https://np.reddit.com/r/Miami/', 'https://reddit.com/r/miami'],
    ['HTTP://WWW.Example.com/Blog/Post/?b=2&utm_campaign=x&a=1&fbclid=zz#c', 'https://example.com/Blog/Post?a=1&b=2'],
    ['https://user:secret@example.com/a/', 'https://example.com/a'],
    ['https://example.com:8443/a?id=7', 'https://example.com:8443/a?id=7']
  ])('%s', (raw, expected) => expect(canonicalAddress(raw)).toBe(expected))

  it.each(['', 'not an address', 'ftp://example.com/a', 'javascript:alert(1)', 'file:///etc/passwd', 'http://localhost/a', 'http://127.0.0.1/a', 'https://desk.local/a', 42, null])(
    'refuses %s', (raw) => expect(canonicalAddress(raw)).toBeNull()
  )

  it('keeps ordinary publication IDs but refuses numbers supplied as contacts', () => {
    expect(publicAddress('https://forum.test/topics/123456789')).toBe('https://forum.test/topics/123456789')
    expect(publicAddress('https://forum.test/view?thread_id=123456789')).toBe('https://forum.test/view?thread_id=123456789')
    expect(publicAddress('https://forum.test/view?phone=3055551234')).toBeNull()
    expect(publicAddress('https://forum.test/venue-305-555-1234')).toBeNull()
  })

  // R125: one Reddit thread is one address whatever host or path prefix it was opened under.
  it.each([
    'https://www.reddit.com/r/test/comments/abc/title/',
    'https://sh.reddit.com/r/test/comments/abc/title/',
    'https://de.reddit.com/r/test/comments/abc/title/',
    'https://amp.reddit.com/r/test/comments/abc/title/',
    'https://www.reddit.com/user/bob/comments/abc/title/',
    'https://www.reddit.com/u/bob/comments/abc/title/',
    'https://www.reddit.com/comments/abc',
    'https://www.google.com/amp/s/amp.reddit.com/r/test/comments/abc/title/',
    'https://www.google.de/amp/s/www.reddit.com/r/test/comments/abc/title/',
    'https://amp-reddit-com.cdn.ampproject.org/c/s/amp.reddit.com/r/test/comments/abc/title/'
  ])('knows the Reddit thread of %s by its id', (raw) => {
    expect(canonicalAddress(raw)).toBe('https://reddit.com/comments/abc')
    expect(publicAddress(raw)).toBe('https://reddit.com/comments/abc')
  })

  it('knows a Reddit comment under a profile prefix and keeps other wrapped pages as they are', () => {
    expect(canonicalAddress('https://sh.reddit.com/user/bob/comments/abc/title/K9zz1/')).toBe('https://reddit.com/comments/abc/_/k9zz1')
    expect(canonicalAddress('https://www.google.com/amp/s/forum.test/thread/5')).toBe('https://google.com/amp/s/forum.test/thread/5')
    expect(publicAddress('https://www.reddit.com/user/bob/')).toBeNull()
  })

  // R126: a site that routes by the fragment names the thread there.
  it('keeps a routed fragment in the identity and in the stored link, and drops an ordinary one', () => {
    expect(canonicalAddress('https://forum.test/#/thread/5')).toBe('https://forum.test#/thread/5')
    expect(canonicalAddress('https://forum.test/#/thread/6')).toBe('https://forum.test#/thread/6')
    expect(canonicalAddress('https://forum.test/#/thread/5/')).toBe(canonicalAddress('https://forum.test/#/thread/5'))
    expect(canonicalAddress('https://groups.test/forum/#!topic/party/abc?utm_source=x')).toBe('https://groups.test/forum#!topic/party/abc?utm_source=x')
    expect(publicAddress('https://forum.test/#/thread/5')).toBe('https://forum.test/#/thread/5')
    expect(publicAddress('https://forum.test/app/?utm_source=x#/thread/6')).toBe('https://forum.test/app/#/thread/6')
    expect(canonicalAddress('https://forum.test/page#comments')).toBe('https://forum.test/page')
    expect(publicAddress('https://forum.test/page#comments')).toBe('https://forum.test/page')
    expect(publicAddress('https://forum.test/#/user/mom@mail.test')).toBeNull()
  })

  // R55, R127: an address is judged as an address. An id, a slug or a handle inside a publication's address is not personal data.
  it.each([
    'https://stackoverflow.com/questions/12345678/how',
    'https://news.ycombinator.com/item?id=41234567',
    'https://www.mumsnet.com/talk/parties/4567890-party-cost',
    'https://www.mumsnet.com/talk/parties/4567890-how-much-did-you-pay',
    'https://forum.test/viewtopic.php?t=1234567',
    'https://forum.test/viewtopic.php?f=12&t=1234567&start=20',
    'https://forum.test/threads/birthday-party-ideas.1234567/',
    'https://forum.test/showthread.php?1234567-party-costs',
    'https://forum.test/t/party-costs-2024/123456789012',
    'https://forum.test/2024/05/17/what-we-paid-for-a-party',
    'https://forum.test/topic/my-son-loves-dinosaurs-party-ideas',
    'https://x.com/someuser/status/1789012345678901234',
    'https://twitter.com/someuser/status/1789012345678901234',
    'https://www.facebook.com/groups/123456789012/posts/987654321098/',
    'https://www.facebook.com/permalink.php?story_fbid=1234567890&id=100012345678',
    'https://medium.com/@some.writer/what-a-party-costs-1a2b3c4d5e6f',
    'https://www.threads.net/@someuser/post/C8abcDEF123',
    'https://www.tiktok.com/@someuser/video/7312345678901234567',
    'https://www.instagram.com/p/C8abcDEF123/',
    'https://t.me/somechannel/1234567',
    'https://mastodon.social/@someuser@other.social/112233445566778899',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  ])('accepts the public thread link %s', (raw) => expect(publicAddress(raw)).not.toBeNull())

  it.each([
    'https://user:secret@forum.test/thread/5',
    'https://forum.test/thread/5?token=abc',
    'https://forum.test/thread/5?access_token=abc',
    'https://forum.test/thread/5?api_key=abc',
    'https://forum.test/thread/5?email=mom%40mail.test',
    'https://forum.test/thread/5?phone=3055551234',
    'https://forum.test/members/mom@mail.test',
    'https://forum.test/mom%40mail.test',
    'https://forum.test/call-me-305-555-1234',
    'https://forum.test/call?n=%2B13055551234',
    'https://forum.test/go?to=instagram.com/someuser',
    'https://www.instagram.com/someuser/',
    'https://x.com/someuser',
    'https://www.facebook.com/profile.php?id=100012345678',
    'https://www.linkedin.com/in/some-person/',
    'https://t.me/someuser',
    'https://wa.me/13055551234',
    'https://discord.gg/abcdef'
  ])('refuses %s, which holds a credential or a contact', (raw) => expect(publicAddress(raw)).toBeNull())

  it('refuses an address that holds a name the reader flagged, and accepts it without the flag', () => {
    expect(publicAddress('https://forum.test/t/brunch-for-liam', ['Liam'])).toBeNull()
    expect(publicAddress('https://forum.test/t/brunch-for-liam')).toBe('https://forum.test/t/brunch-for-liam')
    expect(publicAddress('https://forum.test/t/william-street-venue', ['Liam'])).not.toBeNull()
  })
})

describe('what was read for research', () => {
  const body = 'My son Liam turned 5. Call me on 305-555-1234.'
  const read = ResearchRead.seal(body)

  it('cannot be printed, serialised or interpolated, and opens only on purpose', () => {
    expect([String(read), `${read}`, JSON.stringify({ read }), inspect(read), inspect({ deep: { read } }, { depth: 5 })].join(' ')).not.toContain('Liam')
    expect(Object.keys(read)).toEqual([])
    expect(JSON.stringify(read)).toBe('"[research read]"')
    expect(ResearchRead.open(read)).toBe(body)
  })

  it('is recognised alone, in a list and inside a record, and refused by the generic reader', () => {
    expect([read, [read], { body: read }, { comments: [read] }].map(holdsResearchRead)).toEqual([true, true, true, true])
    expect([body, [body], { body }, null, undefined].map(holdsResearchRead)).toEqual([false, false, false, false, false])
    expect(() => refuseResearchRead([{ externalId: 'x', body: read }])).toThrow(/kept only as summaries/)
    expect(() => refuseResearchRead([{ externalId: 'x', body }], undefined)).not.toThrow()
  })
})

describe('minimising one source', () => {
  const source = {
    url: 'https://www.reddit.com/r/Miami/comments/1abc2/party/?utm_source=share#x', origin: 'community', channel: 'r/Miami', title: "Liam's 5th birthday was chaos",
    publishedAt: '2024-03-16T10:00:00Z', region: 'Miami', summary: 'A parent hired a clown for their son Liam and paid for cleanup afterwards.',
    relevance: 'Describes paying for cleanup.', situation: 'Home party for 20 kids', difficulty: 'Cleanup took hours', action: 'Hired a cleaner',
    outcome: 'Would pay again', spending: 'Paid $150', quote: 'Call me on 305-555-1234, best $150 I spent'
  }

  it('keeps the fixed list of fields, scrubbed, and nothing else that came with the source', () => {
    const result = minimize({ ...source, body: 'THE WHOLE POST', text: 'THE WHOLE POST', comments: [{ body: 'A WHOLE COMMENT' }], author: 'party_mom', names: ['Zoe'], html: '<p>x</p>' })
    expect(result).toEqual({
      ok: true,
      record: {
        address: 'https://reddit.com/comments/1abc2', url: 'https://reddit.com/comments/1abc2', origin: 'community', channelId: null,
        channel: 'r/Miami', title: `${NAME}'s 5th birthday was chaos`, publishedAt: '2024-03-16T10:00:00.000Z', region: 'Miami',
        summary: `A parent hired a clown for their son ${NAME} and paid for cleanup afterwards.`, relevance: 'Describes paying for cleanup.',
        situation: 'Home party for 20 kids', difficulty: 'Cleanup took hours', action: 'Hired a cleaner', outcome: 'Would pay again', spending: 'Paid $150',
        quote: 'Call me on [contact], best $150 I spent'
      }
    })
    expect(JSON.stringify(result)).not.toMatch(/WHOLE|party_mom|Zoe|<p>/)
  })

  it('bounds every field, takes one quote only, and leaves what is unknown unknown', () => {
    const long = 'word '.repeat(400)
    const result = minimize({ url: 'https://example.com/a', origin: 'web_search', summary: long, quote: [long, 'a second quote'], spending: long, title: long, publishedAt: 'last spring', region: '' })
    if (!result.ok) throw new Error(result.reason)
    const { record } = result
    expect(record.summary.length).toBeLessThanOrEqual(EVIDENCE_LIMITS.summary)
    expect(record.quote.length).toBeLessThanOrEqual(EVIDENCE_LIMITS.quote)
    expect(record.quote).not.toContain('second')
    expect(record.spending.length).toBeLessThanOrEqual(EVIDENCE_LIMITS.field)
    expect(record.title.length).toBeLessThanOrEqual(EVIDENCE_LIMITS.title)
    expect(record).toMatchObject({ publishedAt: null, region: '', relevance: '', situation: '', channel: '' })
  })

  it('removes a name a reader noticed, or one field gave away, from every field', () => {
    const result = minimize({ ...source, title: 'Party', summary: 'Zoe and Liam loved it.', quote: 'my daughter Zoe said it was the best day', names: ['Liam'] })
    expect(result).toMatchObject({ ok: true, record: { summary: `${NAME} and ${NAME} loved it.`, quote: `my daughter ${NAME} said it was the best day` } })
  })

  it.each([
    ['no address', { ...source, url: 'javascript:alert(1)' }, /address/],
    ['no origin', { ...source, origin: 'somewhere' }, /where it was found/],
    ['no summary', { ...source, summary: '  ' }, /summary/],
    ['a credential', { ...source, summary: 'the password: hunter2 was posted' }, /password/],
    ['not a record', 'https://example.com', /record/]
  ])('refuses a source with %s', (_name, input, reason) => expect(minimize(input)).toEqual({ ok: false, reason: expect.stringMatching(reason) }))

  it('refuses a summary or a field that copies the source, and accepts a summary of it', () => {
    const body = `We threw a party at home for twenty kids and the cleanup took us four hours the next morning. ${'It was a long day and nobody helped us at all. '.repeat(6)}We paid a cleaner in the end.`
    const read = ResearchRead.seal(body)
    expect(minimize({ ...source, summary: body, source: read })).toEqual({ ok: false, reason: 'The summary copies the source text.' })
    expect(minimize({ ...source, situation: body.slice(0, 230).toUpperCase(), source: read })).toEqual({ ok: false, reason: 'The summary copies the source text.' })
    expect(minimize({ ...source, quote: body.slice(0, 180), source: read }).ok).toBe(true)
    expect(minimize({ ...source, source: read }).ok).toBe(true)
  })

  it('rejects copied portions below the quote size, including passages surrounded by new words', () => {
    const body = 'A family celebrated outside with rented tables and chairs. The cleaning crew charged three hundred dollars after the guests left, because the venue required a licensed contractor. They arranged payment the next morning.'
    const read = ResearchRead.seal(body)
    for (const field of ['summary', 'relevance', 'region', 'situation', 'difficulty', 'action', 'outcome', 'spending']) {
      const passage = body.slice(56, 152)
      expect(passage.length).toBeLessThan(EVIDENCE_LIMITS.quote)
      expect(minimize({ ...source, [field]: `The source states: ${passage.toUpperCase()}`, source: read })).toEqual({ ok: false, reason: 'The summary copies the source text.' })
    }
    expect(minimize({ ...source, action: 'Rented furniture', source: read }).ok).toBe(true)
  })

  it('drops a whole short source from the quote and a copied source passage from the theme', () => {
    const body = 'Paid $250 for a licensed cleaner after the party.'
    const labels = { payment: 'paid', price: '$250', scenario: 'purchase', theme: body, stances: [] }
    const result = minimize({ ...source, quote: body, labels, source: ResearchRead.seal(body) })
    expect(result).toMatchObject({ ok: true, record: { quote: '', labels: { theme: '', price: '$250', payment: 'paid' } } })
  })

  it('rejects a complete short source embedded in longer text and checks copied location fields', () => {
    expect(minimize({ ...source, summary: 'Parent says: I paid $150.', source: ResearchRead.seal('I paid $150.') })).toMatchObject({ ok: false, reason: 'The summary copies the source text.' })
    const body = 'A family held a celebration after months of planning.'
    expect(minimize({ ...source, region: body, source: ResearchRead.seal(body) })).toMatchObject({ ok: false, reason: 'The summary copies the source text.' })
    expect(minimize({ ...source, quote: 'Parent says: I paid $150.', source: ResearchRead.seal('I paid $150.') })).toMatchObject({ ok: true, record: { quote: '' } })
  })

  it('refuses a citation carrying a child name identified only in the transient source', () => {
    const url = 'https://forum.test/t/brunch-for-Liam'
    const text = ResearchRead.seal('My 5-year-old son Liam wanted brunch with everybody at the restaurant.')
    expect(minimize({ ...source, url, title: '', summary: 'A family preferred a restaurant.', source: text })).toMatchObject({ ok: false })
    expect(minimize({ ...source, url: 'https://reddit.com/r/test/comments/abc/brunch-for-Liam', title: '', summary: 'A family preferred a restaurant.', source: text })).toMatchObject({ ok: true, record: { url: 'https://reddit.com/comments/abc' } })
  })
})

// Review findings R110, R111 and R114: what `minimize` stores of personal data, of ordinary words, and of a message as its quote.
describe('minimize, personal data and the size of a quote', () => {
  const base = { url: 'https://forum.test/t/party', origin: 'web_search', channel: 'forum.test', title: 'Party', relevance: 'A payment' }

  it('removes names beside an age, spelled-out contacts and a birthday without a year before storing', () => {
    const result = minimize({
      ...base, summary: 'A mother says Emma, who is five, enjoyed an inflatable; contact given as jane at gmail dot com and insta: jane_doe',
      quote: 'Liam (5) and Noah (3) came too', situation: 'birthday 3/14', outcome: 'Emma liked it'
    })
    expect(result).toMatchObject({ ok: true, record: {
      summary: `A mother says ${NAME}, who is five, enjoyed an inflatable; contact given as [contact] and [contact]`,
      quote: `${NAME} (5) and ${NAME} (3) came too`, situation: 'birthday [date]', outcome: `${NAME} liked it`
    } })
    expect(JSON.stringify(result)).not.toMatch(/Emma|Liam|Noah|jane|3\/14/)
  })

  it.each([
    'kids menu was needed', 'my kids love pizza', "This year's birthday cost more than last year", 'Paid 1500-2000 per party', 'Reddit is full of ads', 'all 12 may come', 'сын очень рад'
  ])('stores an ordinary sentence unchanged in the summary, a field and the quote: %s', (sentence) => {
    expect(minimize({ ...base, summary: sentence, spending: sentence, quote: sentence })).toMatchObject({ ok: true, record: { summary: sentence, spending: sentence, quote: sentence } })
  })

  it('does not keep a value that announces personal data nothing could be removed from', () => {
    // A stranger's own words in lower case: a capital cannot tell "liam" from "loved".
    expect(minimize({ ...base, summary: 'A family liked the venue.', quote: 'my son liam loved it', title: 'My Son Liam Turned Five' }))
      .toMatchObject({ ok: true, record: { quote: '', title: '', summary: 'A family liked the venue.' } })
    expect(minimize({ ...base, summary: 'A family liked the venue.', outcome: 'my insta is the same as my name', quote: 'my number is five five five' }))
      .toMatchObject({ ok: true, record: { outcome: '', quote: '' } })
    expect(minimize({ ...base, summary: 'She wrote: my email is jane at gmail' })).toEqual({ ok: false, reason: 'The summary still gives personal details that could not be removed.' })
  })

  it('keeps a short excerpt of a message and drops a quote that is most of the message it comes from', () => {
    const message = 'We hired two helpers for the afternoon and it was the first birthday where I could sit down with the other parents and enjoy the cake too.'
    expect(message.length).toBeLessThan(EVIDENCE_LIMITS.quote)
    const read = ResearchRead.seal(`Party help\n${message}\nAnother parent only said thanks for the idea.`)
    const record = (quote: string) => minimize({ ...base, summary: 'A family paid for helpers.', quote, source: read })
    expect(record(message.slice(3))).toMatchObject({ ok: true, record: { quote: '' } })
    expect(record(message.slice(0, 90))).toMatchObject({ ok: true, record: { quote: '' } })
    expect(record('I could sit down with the other parents')).toMatchObject({ ok: true, record: { quote: 'I could sit down with the other parents' } })
    expect(quotesTooMuch('I could sit down with the other parents', message)).toBe(false)
    expect(quotesTooMuch(message.slice(0, Math.ceil(message.length * QUOTE_SHARE) + 8), message)).toBe(true)
    // A quote in other words is not an excerpt of anything.
    expect(quotesTooMuch('Helpers made the day easier', message)).toBe(false)
  })
})
