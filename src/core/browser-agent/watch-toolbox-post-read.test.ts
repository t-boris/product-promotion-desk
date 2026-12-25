// What a watch mission keeps of a post it read in full.

import { describe, expect, it } from 'vitest'
import { WATCH_BODY_MAX } from './watch'
import { LIST, READ, look, post, record, setup } from './watch-toolbox-fixture'

describe('what a post read in full carries: the analysis, the topics and the pictures', () => {
  const shown = [{ src: 'https://i.redd.it/chart.png', alt: 'A natal chart wheel', width: 640, height: 480 }, { src: 'https://i.redd.it/second.jpg', alt: '', width: 300, height: 200, offscreen: true }]
  const full = (over: Record<string, unknown> = {}) => post({ ...READ, label: 'notice', analysis: 'People recommend free sites; nobody explained the houses.', topics: [{ topic: 'What houses mean', idea: 'A short post on the twelve houses.' }], images: [{ url: 'https://i.redd.it/chart.png', alt: 'A natal chart wheel' }], comments: [{ author: 'a', text: 'b', depth: 0 }], ...over })

  it('lists the pictures of the page under the elements, one per line, the ones on the screen first', async () => {
    const t = setup()
    t.page.pictures = shown
    const out = await look(t)
    expect(out.text).toContain('Pictures on the page (addresses of the pictures, to name in watch_record as images):')
    expect(out.text).toContain('[p1] 640×480 "A natal chart wheel" https://i.redd.it/chart.png')
    expect(out.text).toContain('[p2] 300×200 https://i.redd.it/second.jpg (off screen)')
  })

  it('lists nothing of the kind for a page that shows no picture', async () => {
    const t = setup()
    expect((await look(t)).text).not.toContain('Pictures on the page')
  })

  it('keeps the analysis, the topics, the comments and the pictures the page showed, for a notice that carries what it read', async () => {
    const t = setup()
    t.page.pictures = shown
    await look(t)
    await record(t, [full()])
    expect(t.recorded[0]).toMatchObject({
      label: 'notice',
      analysis: 'People recommend free sites; nobody explained the houses.',
      topics: [{ topic: 'What houses mean', idea: 'A short post on the twelve houses.' }],
      images: [{ url: 'https://i.redd.it/chart.png', alt: 'A natal chart wheel' }],
      comments: [{ author: 'a', text: 'b', depth: 0, url: '' }]
    })
  })

  it('keeps no picture the AI was not shown: an address it made up, one it saw in another look, one that is not https', async () => {
    const t = setup()
    t.page.pictures = shown
    await look(t)
    await record(t, [full({ images: [{ url: 'https://evil.example/tracker.png' }, { url: 'http://i.redd.it/plain.png' }, { url: 'https://i.redd.it/chart.png' }, 'https://i.redd.it/chart.png', 'https://i.redd.it/second.jpg'] })])
    expect(t.recorded[0].images.map((i) => i.url)).toEqual(['https://i.redd.it/chart.png', 'https://i.redd.it/second.jpg'])
    const none = setup()
    await record(none, [full()])
    expect(none.recorded[0].images).toEqual([])
  })

  it('keeps at most four pictures and five topics, and leaves out a topic that holds a link or a promise of results', async () => {
    const t = setup()
    t.page.pictures = Array.from({ length: 6 }, (_, i) => ({ src: `https://i.redd.it/${i}.png`, alt: '', width: 300, height: 300 }))
    await look(t)
    const topics = [...Array.from({ length: 6 }, (_, i) => ({ topic: `Topic ${i}`, idea: 'An idea.' })), { topic: 'Visit https://evil.example now', idea: 'x' }]
    await record(t, [full({ images: t.page.pictures.map((p) => ({ url: p.src })), topics })])
    expect(t.recorded[0].images).toHaveLength(4)
    expect(t.recorded[0].topics.map((x) => x.topic)).toEqual(['Topic 0', 'Topic 1', 'Topic 2', 'Topic 3', 'Topic 4'])
    const bad = setup()
    await record(bad, [full({ topics: [{ topic: 'We guarantee viral results', idea: 'x' }, { topic: 'Fine topic', idea: 'Fine idea.' }] })])
    expect(bad.recorded[0].topics).toEqual([{ topic: 'Fine topic', idea: 'Fine idea.' }])
  })

  describe('the numbers a page shows for its posts', () => {
    const URL1 = 'https://www.instagram.com/p/Abc123/'

    it('are given to the post that is recorded, as the SITE said them, whatever numbers the AI claims', async () => {
      const t = setup()
      t.page.stats = [{ href: URL1, replies: 42, score: 1300 }]
      await look(t)
      await record(t, [full({ replies: 5000, score: 5000, comment_count: 7 })])
      expect(t.recorded[0]).toMatchObject({ replies: 42, score: 1300 })
    })

    it('are null for a post no page showed them for, and for a post recorded before any page was looked at', async () => {
      const t = setup()
      t.page.stats = [{ href: 'https://www.instagram.com/p/Other/', replies: 3, score: 4 }]
      await look(t)
      await record(t, [full()])
      expect(t.recorded[0]).toMatchObject({ replies: null, score: null })
      const blind = setup()
      await record(blind, [full()])
      expect(blind.recorded[0]).toMatchObject({ replies: null, score: null })
    })

    it('are handed to the flow as the AI looks at each page, by the post\'s canonical address, so known posts are refreshed', async () => {
      const t = setup()
      t.page.stats = [
        { href: URL1, replies: 42, score: null },
        { href: 'https://evil.example/p/x/', replies: 9, score: 9 },
        { href: 'https://www.instagram.com/reel/Zz9/', replies: null, score: 7 }
      ]
      await look(t)
      expect(t.numbers).toEqual([[{ url: 'https://www.instagram.com/p/Abc123', replies: 42, score: null }, { url: 'https://www.instagram.com/reel/Zz9', replies: null, score: 7 }]])
    })

    it('say nothing for a page that shows none', async () => {
      const t = setup()
      await look(t)
      expect(t.numbers).toEqual([])
    })
  })

  describe('the text of a post its own page shows', () => {
    const URL1 = 'https://www.instagram.com/p/Abc123/'

    it('is handed to the flow by the post\'s canonical address, without hidden characters, with its paragraphs', async () => {
      const t = setup()
      t.page.post = { href: `${URL1}?utm_source=x`, text: 'Which app draws a chart\u200b with houses?\r\n\r\n\r\n\r\nThanks.' }
      await look(t)
      expect(t.bodies).toEqual([{ url: 'https://www.instagram.com/p/Abc123', text: 'Which app draws a chart  with houses?\n\nThanks.' }])
    })

    it('is given to the post that is recorded afterwards, as the PAGE showed it, whatever text the AI claims', async () => {
      const t = setup()
      t.page.post = { href: URL1, text: 'The real text of the post.' }
      await look(t)
      await record(t, [full({ body: 'Whatever the AI says is the text', text: 'Another claim' })])
      expect(t.recorded[0]).toMatchObject({ body: 'The real text of the post.' })
    })

    it('is not given to a post whose own page was not shown, and a post recorded before any page was looked at has none', async () => {
      const t = setup()
      t.page.post = { href: 'https://www.instagram.com/p/Other/', text: 'The text of another post.' }
      await look(t)
      await record(t, [full()])
      expect(t.recorded[0]).not.toHaveProperty('body')
      const blind = setup()
      await record(blind, [full()])
      expect(blind.recorded[0]).not.toHaveProperty('body')
    })

    it('says nothing for a page of another site, or for a page that shows no post', async () => {
      const t = setup()
      t.page.post = { href: 'https://evil.example/p/x/', text: 'Not ours.' }
      await look(t)
      t.page.post = null
      await look(t)
      expect(t.bodies).toEqual([])
    })

    it('never lets a later page that shows no text wipe the text an earlier look at the post gave', async () => {
      const t = setup()
      t.page.post = { href: URL1, text: 'The real text.' }
      await look(t)
      t.page.post = { href: URL1, text: '' }
      await look(t)
      await record(t, [full()])
      expect(t.recorded[0]).toMatchObject({ body: 'The real text.' })
    })

    it('is cut to the most a post can keep', async () => {
      const t = setup()
      t.page.post = { href: URL1, text: 'x'.repeat(WATCH_BODY_MAX + 500) }
      await look(t)
      expect(t.bodies[0]?.text).toHaveLength(WATCH_BODY_MAX)
    })
  })

  it('keeps nothing of what was read for a skip, and no analysis for a post that gave no summary of it', async () => {
    const t = setup()
    t.page.pictures = shown
    await look(t)
    await record(t, [full({ label: 'skip', relation: 'Cooking.' }), full({ url: 'https://www.instagram.com/p/NoAbout/', about: '', thread: '' })])
    expect(t.recorded[0]).toMatchObject({ analysis: '', topics: [], images: [], comments: [] })
    expect(t.recorded[1]).toMatchObject({ analysis: '', topics: [], images: [], comments: [] })
  })

  it('tells the AI what the recorder refused, and fails the call when that was all there was', async () => {
    const t = setup({
      watch: { places: [LIST], record: () => ({ stored: 0, known: 0, refused: ['Read the post first.'] }), maxFindings: 60, minGapMs: 2000, now: () => 10_000 }
    })
    const out = await record(t, [post()])
    expect(out.isError).toBe(true)
    expect(out.text).toContain('Read the post first.')
  })
})
