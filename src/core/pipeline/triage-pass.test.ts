// The AI triage (DEC-040): how much one pass does, and where it stops.

import { afterEach, describe, expect, it } from 'vitest'
import { ABOUT_CHARTS, DAY, garbage, isoOf, numbered, readsBy, titlesBy, triageHelpers } from './triage-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { ago, aiSays, attemptsOf, calls, count, cycle, fetched, findings, many, nextCheck } = triageHelpers(() => world)

describe('how much one pass does', () => {
  it('asks the listing for what Reddit can give, 1000 posts, and says how far back a full listing really looked', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(1100)
    aiSays(titlesBy(() => false))

    const first = await cycle()

    expect(world.connector.listPostsRequests).toEqual([{ since: ago(7 * DAY), max: 1000 }])
    expect(count('SELECT COUNT(*) c FROM findings')).toBe(1000)
    // The 1000 newest posts were listed (p1 to p1000); the oldest of them was written 1000 minutes ago.
    const oldest = isoOf(world.clock.now().getTime() - 1000 * 60_000).slice(0, 10)
    expect(first.summary).toContain(`looked back only to ${oldest}`)
    expect(world.core.log.list(50)).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'triage', level: 'warn', message: expect.stringContaining('cut at 1000') })]))

    // Judging is paced: five batches of 40 a pass, the newest first; the rest wait, uncharged.
    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 40, 40, 40, 40])
    expect(first.summary).toContain('triage: 200 judged, 800 waiting')
    expect(findings().filter((f) => f.stage === 'pending')).toHaveLength(800)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(numbered(calls('triage.titles')[0])[0].title).toBe('Post number 1')

    // The next pass lists only what is new (not full: no note) and works the waiting posts off, the newest first, each title asked once.
    nextCheck()
    const second = await cycle()
    expect(second.summary).not.toContain('looked back only')
    expect(calls('triage.titles')).toHaveLength(10)
    expect(numbered(calls('triage.titles')[5])[0].title).toBe('Post number 201')
    expect(new Set(calls('triage.titles').flatMap((c) => numbered(c).map((t) => t.title))).size).toBe(400)
  })

  it('a listing that is not full says nothing about how far back it looked', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(999)
    aiSays(titlesBy(() => false))
    const outcome = await cycle()
    expect(count('SELECT COUNT(*) c FROM findings')).toBe(999)
    expect(outcome.summary).not.toContain('looked back only')
  })

  it('an engine that answers nothing usable costs one batch of calls a pass inside the 24-hour window, charges at most 40 posts, and asks no later batch', async () => {
    world = makeWorld(ABOUT_CHARTS)
    // Something was judged an hour ago, so the engine counts as proven for a day.
    const now = world.clock.now().toISOString()
    world.core.db
      .prepare(
        `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, first_look, attempts, opportunity_id, seen_at, created_at, updated_at)
         VALUES ('judged-before', ?, ?, 'judged-before', 't', 'u', '', NULL, 'read', 'skip', 'Not about the goal', 0, 0, NULL, NULL, ?, ?)`
      )
      .run(world.product.id, world.channel.id, now, now)
    many(199)
    world.engine.on('triage.titles', garbage)
    world.engine.on('triage.titles.repair', garbage)

    for (let pass = 1; pass <= 3; pass++) {
      const before = world.engine.calls.length
      await cycle()
      const made = world.engine.calls.slice(before)
      // The batch of 40, its halves and theirs down to pieces of five: 15 pieces, each asked and handed back once. No second batch.
      expect(made).toHaveLength(30)
      expect(made.filter((c) => c.label === 'triage.titles').map((c) => numbered(c).length).sort((a, b) => b - a)).toEqual([40, 20, 20, 10, 10, 10, 10, 5, 5, 5, 5, 5, 5, 5, 5])
      expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBeLessThanOrEqual(40)
      // The same newest 40 are the ones asked about each pass; the other 159 are never asked about, so never charged.
      expect(count("SELECT COUNT(*) c FROM findings WHERE stage = 'pending' AND attempts = 0")).toBe(159)
      nextCheck()
    }
    // After the third pass the 40 posts that were charged each pass are settled as notices (the tradeoff of the 24-hour rule); nothing else was touched.
    expect(count("SELECT COUNT(*) c FROM findings WHERE label = 'notice'")).toBe(40)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0 AND label IS NULL')).toBe(0)
    expect(count("SELECT COUNT(*) c FROM findings WHERE stage = 'pending'")).toBe(159)
  })

  it('stops starting calls when the time of the pass is up: the rest stays pending and uncharged, and the next pass goes on', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(199)
    // Every call takes two minutes of the clock; the pass has six.
    world.engine.on('triage.titles', (task) => {
      world.clock.advance(2 * 60_000)
      return titlesBy(() => false)(task)
    })

    const first = await cycle()

    expect(calls('triage.titles')).toHaveLength(3)
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(120)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(first.summary).toContain('triage: 120 judged, 79 waiting (time budget)')
    expect(first.summary).not.toContain('will retry')

    nextCheck()
    const second = await cycle()
    expect(calls('triage.titles')).toHaveLength(5)
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(199)
    expect(second.summary).not.toContain('time budget')
  })

  it('a thread fetched after the time was up is not asked about: the post waits, uncharged', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(2)
    aiSays()
    // Reading the first thread takes the rest of the pass (and more).
    world.connector.onFetchThread = () => world.clock.advance(7 * 60_000)

    const first = await cycle()

    expect(fetched()).toEqual(['p1'])
    expect(calls('triage.read')).toEqual([])
    expect(first.summary).toContain('2 waiting (time budget)')
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
  })

  it('does not start reading threads once the time is up, and does not charge the posts it left', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(8)
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', (task) => {
      world.clock.advance(2 * 60_000)
      return readsBy()(task)
    })

    const first = await cycle()

    expect(fetched()).toEqual(['p1', 'p2', 'p3'])
    expect(calls('triage.read')).toHaveLength(3)
    expect(first.summary).toContain('5 waiting (time budget)')
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(attemptsOf('p4')).toBe(0)

    // Each pass has its own time: the next reads three more, the newest first, and the one after the rest.
    nextCheck()
    await cycle()
    expect(fetched().slice(3)).toEqual(['p4', 'p5', 'p6'])
    nextCheck()
    const third = await cycle()
    expect(fetched().slice(6)).toEqual(['p7', 'p8'])
    expect(third.summary).not.toContain('time budget')
    expect(findings().every((f) => f.stage === 'read' && f.label === 'notice')).toBe(true)
  })
})
