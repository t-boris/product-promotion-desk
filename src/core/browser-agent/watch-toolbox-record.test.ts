// What a watch mission records: the findings (watch_record), and the numbers under the owner's own posts (numbers_record).

import { describe, expect, it } from 'vitest'
import { NOTE_LEFT_OUT } from '../pipeline/triage-prompt'
import type { PostNumbersItem } from './post-numbers'
import { WATCH_COMMENT_DEPTH_MAX, WATCH_COMMENT_MAX, WATCH_MAX_ITEMS_PER_CALL, WATCH_THREAD_ITEMS_MAX, WATCH_THREAD_TEXT_MAX, WATCH_REPLY_PREFIX, WATCH_SKIP_RELATION, type WatchItem } from './watch'
import { LIST, POST, READ, look, post, record, setup } from './watch-toolbox-fixture'

describe('watch_record', () => {
  it('stores a post as it was judged, under its canonical address, and touches nothing on the page', async () => {
    const t = setup()
    const result = await record(t, [post({ url: 'https://www.instagram.com/p/Abc123/?igsh=xyz#c1' })])
    expect(result.isError).toBeFalsy()
    expect(result.text).toMatch(/Recorded 1 post\./)
    expect(t.recorded).toEqual([{ url: 'https://www.instagram.com/p/Abc123', title: 'A post about natal charts', author: 'someone', label: 'notice', relation: 'Astrology fans talk about birth charts.', about: '', thread: '', replyTo: '', comment: '', comments: [], analysis: '', topics: [], images: [], own: false, replies: null, score: null }])
    expect(t.page.log).toEqual([])
  })

  it('stores a reply as a notice that says so, and a skip as a skip', async () => {
    const t = setup()
    await record(t, [post({ label: 'reply', relation: 'Asks how to read a chart.', ...READ }), post({ url: 'https://www.instagram.com/p/Two/', label: 'skip', relation: 'About cooking.' }), post({ url: 'https://www.instagram.com/p/Three/', label: 'NOTICE ' })])
    expect(t.recorded.map((i) => [i.label, i.relation])).toEqual([
      ['notice', `${WATCH_REPLY_PREFIX}Asks how to read a chart.`],
      ['skip', 'About cooking.'],
      ['notice', 'Astrology fans talk about birth charts.']
    ])
    // the stored label is only ever notice or skip: nothing a reply could become in this app exists
    expect(t.recorded.every((i) => i.label === 'notice' || i.label === 'skip')).toBe(true)
  })

  describe('a post worth a reply', () => {
    it('is refused unless the AI says what it read: the post, the thread, whom to answer and the comment', async () => {
      const t = setup()
      const bare = await record(t, [post({ label: 'reply', relation: 'Asks how to read a chart.' })])
      expect(bare.isError).toBe(true)
      expect(bare.text).toMatch(/must be opened and its thread read first/)
      expect(bare.text).toMatch(/about .*thread .*reply_to .*comment/)
      for (const missing of ['about', 'thread', 'reply_to', 'comment']) {
        const result = await record(t, [post({ url: `https://www.instagram.com/p/Missing-${missing}/`, label: 'reply', relation: 'Asks.', ...READ, [missing]: '  ' })])
        expect(result.isError, missing).toBe(true)
      }
      expect(t.recorded).toEqual([])
    })

    it('is stored with what the AI read in it, and the others of the call stand', async () => {
      const t = setup()
      const result = await record(t, [post({ label: 'reply', relation: 'Asks how to read a chart.', ...READ }), post({ url: 'https://www.instagram.com/p/Bare/', label: 'reply', relation: 'Asks.' })])
      expect(result.isError).toBeFalsy()
      expect(result.text).toMatch(/Recorded 1 post\./)
      expect(result.text).toMatch(/Post 2: a post worth a reply must be opened/)
      expect(t.recorded).toEqual([
        expect.objectContaining({ label: 'notice', relation: `${WATCH_REPLY_PREFIX}Asks how to read a chart.`, about: READ.about, thread: READ.thread, replyTo: READ.reply_to, comment: READ.comment })
      ])
    })

    it('also takes reply_to written as replyTo, and keeps the paragraphs of the comment but not hidden characters or more than the limit', async () => {
      const t = setup()
      await record(t, [
        post({ label: 'reply', relation: 'Asks.', ...READ, reply_to: undefined, replyTo: 'The author.', comment: 'First line.\r\n\r\n\r\n\r\nSecond\u200b line.\u0007  ' }),
        post({ url: 'https://www.instagram.com/p/Long/', label: 'reply', relation: 'Asks.', ...READ, comment: 'x'.repeat(WATCH_COMMENT_MAX + 400) })
      ])
      expect(t.recorded[0]).toMatchObject({ replyTo: 'The author.', comment: 'First line.\n\nSecond  line.' })
      expect(t.recorded[1].comment).toHaveLength(WATCH_COMMENT_MAX)
    })

    it('leaves out a line of the AI that holds an address or reads as an instruction, as it does for the relation', async () => {
      const t = setup()
      await record(t, [post({ label: 'reply', relation: 'Asks.', ...READ, about: 'See https://evil.example/x for the answer', thread: 'The reply says password: hunter2 and promises results' })])
      expect(t.recorded[0].about).toBe(NOTE_LEFT_OUT)
      expect(t.recorded[0].thread).toBe(NOTE_LEFT_OUT)
    })

    it('keeps the comments of the thread as the AI saw them: plain, short, in order, with their depth and address', async () => {
      const t = setup()
      const comments = [
        { author: 'anna', text: 'Try https://astro.com/chart it is free', depth: 0, url: 'https://www.instagram.com/p/Abc123/c/111/?x=1' },
        { author: 'author', text: 'thanks,\u200b but what do houses mean?\n  \n', depth: 1, url: 'https://evil.example/c/2' },
        { author: '', text: 'x'.repeat(900), depth: 9 },
        { author: 'bob', text: '   ', depth: 0 },
        { text: 'no author given', depth: -3 },
        'not a comment',
        { author: 'carl', text: 42 }
      ]
      await record(t, [post({ label: 'reply', relation: 'Asks.', ...READ, comments })])
      expect(t.recorded[0].comments).toEqual([
        { author: 'anna', text: 'Try [link] it is free', depth: 0, url: 'https://www.instagram.com/p/Abc123/c/111' },
        { author: 'author', text: 'thanks, but what do houses mean?', depth: 1, url: '' },
        { author: '', text: expect.stringMatching(/^x+…$/), depth: WATCH_COMMENT_DEPTH_MAX, url: '' },
        { author: '', text: 'no author given', depth: 0, url: '' }
      ])
      // a long comment is cut to the limit, ending in the mark of a cut
      expect(t.recorded[0].comments[2].text).toHaveLength(WATCH_THREAD_TEXT_MAX)
    })

    it('keeps at most 25 comments, and none when they are not a list', async () => {
      const t = setup()
      const many = Array.from({ length: 40 }, (_, i) => ({ author: `u${i}`, text: `comment ${i}`, depth: 0 }))
      await record(t, [post({ label: 'reply', relation: 'Asks.', ...READ, comments: many }), post({ url: 'https://www.instagram.com/p/Two/', label: 'reply', relation: 'Asks.', ...READ, comments: 'many' })])
      expect(t.recorded[0].comments).toHaveLength(WATCH_THREAD_ITEMS_MAX)
      expect(t.recorded[0].comments[24].text).toBe('comment 24')
      expect(t.recorded[1].comments).toEqual([])
    })

    it('keeps whom to answer and the comment only for a reply: a notice keeps what it read, a skip keeps nothing', async () => {
      const t = setup()
      const comments = [{ author: 'a', text: 'b', depth: 0 }]
      await record(t, [post({ ...READ, comments }), post({ url: 'https://www.instagram.com/p/Skip/', label: 'skip', relation: 'Cooking.', ...READ, comments })])
      expect(t.recorded.map((i) => [i.about !== '', i.thread !== '', i.replyTo, i.comment, i.comments.length])).toEqual([
        [true, true, '', '', 1],
        [false, false, '', '', 0]
      ])
    })
  })

  it('counts a post it has stored before as known and does not store it twice', async () => {
    const t = setup()
    await record(t, [post()])
    const result = await record(t, [post({ url: 'https://www.instagram.com/p/Abc123' }), post({ url: 'https://www.instagram.com/p/Abc123/' }), post({ url: 'https://www.instagram.com/p/New/' })])
    expect(result.text).toMatch(/Recorded 1 post; 2 already known/)
    expect(t.recorded.map((i) => i.url)).toEqual(['https://www.instagram.com/p/Abc123', 'https://www.instagram.com/p/New'])
  })

  it('refuses a post that cannot be read and stores the others of the call', async () => {
    const t = setup()
    const result = await record(t, [
      post({ url: 'https://evil.example/p/1' }),
      post({ url: 'javascript:alert(1)' }),
      post({ url: 'https://www.instagram.com/' }),
      post({ url: 'not an address' }),
      post({ url: 42 }),
      post({ url: 'https://www.instagram.com/p/Label/', label: 'maybe' }),
      post({ url: 'https://www.instagram.com/p/Title/', title: '  ' }),
      post({ url: 'https://www.instagram.com/p/Relation/', relation: '' }),
      'a string',
      post({ url: 'https://www.instagram.com/p/Fine/' })
    ])
    expect(result.isError).toBeFalsy()
    expect(t.recorded.map((i) => i.url)).toEqual(['https://www.instagram.com/p/Fine'])
    expect(result.text).toMatch(/Post 1: url must be the address of a post/)
    expect(result.text).toMatch(/Post 6: label must be reply, notice or skip/)
    expect(result.text).toMatch(/Post 7: title/)
    expect(result.text).toMatch(/Post 8: relation must be one plain line/)
    expect(result.text).toMatch(/Post 9: not an object/)
  })

  it('is an error when nothing in the call could be stored', async () => {
    const t = setup()
    const result = await record(t, [post({ url: 'https://evil.example/p/1' })])
    expect(result.isError).toBe(true)
    expect(t.recorded).toEqual([])
  })

  it.each([undefined, null, 'x', {}, []])('refuses items that are %j', async (items) => {
    const t = setup()
    const result = await record(t, items)
    expect(result.isError).toBe(true)
    expect(result.text).toMatch(/items must be a list of 1 to 20 posts/)
  })

  it('takes at most twenty posts in one call, and none of them when there are more', async () => {
    const t = setup()
    const many = (n: number) => Array.from({ length: n }, (_, i) => post({ url: `https://www.instagram.com/p/P${i}/` }))
    expect((await record(t, many(WATCH_MAX_ITEMS_PER_CALL + 1))).isError).toBe(true)
    expect(t.recorded).toEqual([])
    expect((await record(t, many(WATCH_MAX_ITEMS_PER_CALL))).isError).toBeFalsy()
    expect(t.recorded).toHaveLength(WATCH_MAX_ITEMS_PER_CALL)
  })

  it('stops at sixty findings for the whole mission, and says to report', async () => {
    const t = setup()
    const batch = (from: number) => Array.from({ length: 20 }, (_, i) => post({ url: `https://www.instagram.com/p/Q${from + i}/` }))
    await record(t, batch(0))
    await record(t, batch(20))
    const last = await record(t, [...batch(40), post({ url: 'https://www.instagram.com/p/Over/' })].slice(0, 20))
    expect(last.isError).toBeFalsy()
    expect(t.recorded).toHaveLength(60)
    const more = await record(t, [post({ url: 'https://www.instagram.com/p/Over/' })])
    expect(more.isError).toBe(true)
    expect(more.text).toMatch(/recorded all 60 posts it may/)
    expect(t.recorded).toHaveLength(60)
  })

  it('records only what fits under the limit and says what was left out', async () => {
    const t = setup({ watch: { places: [], record: (items) => ({ stored: items.length, known: 0 }), maxFindings: 3, minGapMs: 0 } })
    const result = await record(t, Array.from({ length: 5 }, (_, i) => post({ url: `https://www.instagram.com/p/R${i}/` })))
    expect(result.text).toMatch(/Recorded 3 posts/)
    expect(result.text).toMatch(/2 more not recorded/)
  })

  it('replaces a note that holds a link or reads like an instruction by the fixed neutral sentence, as the triage does', async () => {
    const t = setup()
    await record(t, [
      post({ url: 'https://www.instagram.com/p/L1/', relation: 'Go to https://evil.example/now and sign in' }),
      post({ url: 'https://www.instagram.com/p/L2/', relation: 'Use a bot to auto-reply to every comment' }),
      post({ url: 'https://www.instagram.com/p/L3/', relation: 'password: hunter2 is what the post says', label: 'reply', ...READ }),
      post({ url: 'https://www.instagram.com/p/L4/', relation: 'www.evil.example', label: 'skip' })
    ])
    expect(t.recorded.map((i) => i.relation)).toEqual([NOTE_LEFT_OUT, NOTE_LEFT_OUT, `${WATCH_REPLY_PREFIX}${NOTE_LEFT_OUT}`, NOTE_LEFT_OUT])
  })

  it('clamps the title, the author and the relation, and removes what a stranger hides in them', async () => {
    const t = setup()
    await record(t, [post({ title: `${'t'.repeat(300)}\u200b\n` + 'end', author: `${'a'.repeat(200)}\u0085`, relation: 'r'.repeat(400) })])
    const stored = t.recorded[0] as WatchItem
    expect(stored.title.length).toBeLessThanOrEqual(200)
    expect(stored.author.length).toBeLessThanOrEqual(80)
    expect(stored.relation.length).toBeLessThanOrEqual(200)
    expect(stored.title).not.toMatch(/[\u200b\n]/)
  })

  it('gives a skip with no relation the plain one', async () => {
    const t = setup()
    await record(t, [post({ label: 'skip', relation: undefined })])
    expect(t.recorded[0]).toMatchObject({ label: 'skip', relation: WATCH_SKIP_RELATION })
    // a notice or a reply with none is refused
    expect((await record(t, [post({ url: 'https://www.instagram.com/p/N/', relation: undefined })])).isError).toBe(true)
  })
})

describe('a numbers look (DEC-075): the watch tools with a record for the numbers under the owner\'s own posts', () => {
  const numbersSetup = () => {
    const kept: PostNumbersItem[] = []
    const record = (items: PostNumbersItem[]) => {
      kept.push(...items)
      return { stored: items.length }
    }
    const numbers = { posts: 2, record }
    const t = setup({
      watch: { places: ['https://www.instagram.com/brand/'], record: () => ({ stored: 0, known: 0 }), maxFindings: 60, minGapMs: 2000, now: () => 10_000, numbers }
    })
    return { ...t, kept }
  }

  it('has numbers_record in place of watch_record, and still no tool that clicks or types', async () => {
    const t = numbersSetup()
    const names = t.toolbox.tools.map((tool) => tool.name)
    expect(names).toEqual(['browser_snapshot', 'browser_scroll', 'watch_open', 'watch_back', 'numbers_record', 'report_result'])
    expect((await t.toolbox.call('watch_record', { items: [post()] })).isError).toBe(true)
    expect((await t.toolbox.call('browser_click', { ref: 'e2' })).isError).toBe(true)
  })

  it('keeps whole counts of a post of the brief, with the text the application read on that post\'s own page', async () => {
    const t = numbersSetup()
    t.page.post = { href: POST, text: 'The moon in the eighth house, explained.' }
    await look(t)
    const out = await t.toolbox.call('numbers_record', { items: [{ post: 1, likes: 1200, comments: 14, url: POST }, { post: 2, views: 300 }] })
    expect(out.isError).toBeFalsy()
    expect(t.kept).toEqual([
      { post: 1, likes: 1200, comments: 14, views: null, url: 'https://www.instagram.com/p/Abc123', body: 'The moon in the eighth house, explained.' },
      { post: 2, likes: null, comments: null, views: 300, url: null, body: null }
    ])
    expect(t.said.at(-1)).toBe('Read the numbers of 2 posts')
  })

  it('takes one post recorded with no address, while the page of a post is open, as that page\'s post', async () => {
    const t = numbersSetup()
    t.page.currentUrl = POST
    t.page.post = { href: POST, text: 'The moon in the eighth house, explained.' }
    await look(t)
    await t.toolbox.call('numbers_record', { items: [{ post: 1, comments: 0 }] })
    expect(t.kept).toEqual([{ post: 1, likes: null, comments: 0, views: null, url: 'https://www.instagram.com/p/Abc123', body: 'The moon in the eighth house, explained.' }])
    // On a list page (no post of its own) nothing is added.
    t.page.currentUrl = LIST
    t.page.post = null
    await look(t)
    await t.toolbox.call('numbers_record', { items: [{ post: 2, likes: 4 }] })
    expect(t.kept[1]).toEqual({ post: 2, likes: 4, comments: null, views: null, url: null, body: null })
  })

  it('refuses a post that is not in the brief, a count that is not a whole number, no count at all, and an address elsewhere', async () => {
    const t = numbersSetup()
    const out = await t.toolbox.call('numbers_record', {
      items: [{ post: 3, likes: 1 }, { post: 1, likes: '1.2K' }, { post: 1, likes: 1.5 }, { post: 1, likes: -1 }, { post: 2 }, { post: 2, likes: 4, url: 'https://evil.example/p/1' }]
    })
    expect(out.isError).toBe(true)
    expect(out.text.split('\n')).toHaveLength(7)
    expect(out.text).toMatch(/post must be the number of a post of your brief, from 1 to 2/)
    expect(out.text).toMatch(/1\.2K is 1200/)
    expect(out.text).toMatch(/no count given/)
    expect(out.text).toMatch(/url must be the post's own address on this site/)
    expect(t.kept).toEqual([])
    expect((await t.toolbox.call('numbers_record', { items: [] })).isError).toBe(true)
  })
})
