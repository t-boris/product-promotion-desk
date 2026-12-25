// The AI triage (DEC-040): how a batch the AI gets wrong is cut into pieces, and whose fault an unusable answer is.

import { afterEach, describe, expect, it } from 'vitest'
import { AiError, type AiTask } from '../ports'
import { FindingStore } from './findings'
import { ABOUT_CHARTS, HOUR, UNJUDGED, garbage, numbered, poisonTitles, readsBy, titleOf, titlesBy, unusableRead, triageHelpers } from './triage-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { ago, aiSays, attemptsOf, calls, count, counts, cycle, finding, findings, fresh, many, nextCheck, nothingOfTheOwners, post } = triageHelpers(() => world)

describe('a post the AI keeps getting wrong', () => {
  /** The number of a post made by `many`, from its title. */
  const numberOf = (title: string): number => Number(/(\d+)$/.exec(title)![1])

  it('does not blame the posts for an engine that answers nothing usable: no attempt, at most three pieces tried, the pass ends and the next step is not tried', async () => {
    world = makeWorld(ABOUT_CHARTS)
    // A post judged relevant earlier, whose read timed out, so it waits: the pass that ends early must not read it.
    post('w1', { title: 'Waiting post', postedAt: ago(10 * HOUR) })
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', () => {
      throw new AiError('timeout', 'too slow')
    })
    await cycle()
    expect(finding('w1')).toMatchObject({ stage: 'title', label: null })
    const readsBefore = world.connector.calls.filter((c) => c === 'fetchThread w1').length

    nextCheck()
    many(90)
    world.engine.on('triage.titles', garbage)
    world.engine.on('triage.titles.repair', garbage)
    world.engine.on('triage.read', readsBy())

    for (let pass = 1; pass <= 5; pass++) {
      const before = world.engine.calls.length
      const outcome = await cycle()
      const made = world.engine.calls.slice(before)
      // The batch of 40, then its two halves: three pieces, each asked about and handed back once. No second batch, no read.
      expect(made.map((c) => c.label)).toEqual(['triage.titles', 'triage.titles.repair', 'triage.titles', 'triage.titles.repair', 'triage.titles', 'triage.titles.repair'])
      expect(made.filter((c) => c.label === 'triage.titles').map((c) => numbered(c).length)).toEqual([40, 20, 20])
      expect(outcome.summary).toContain("triage: 91 waiting, the AI's answers could not be used; will retry") // the 90 titles and the post waiting to be read
      expect(world.connector.calls.filter((c) => c === 'fetchThread w1')).toHaveLength(readsBefore)
      nextCheck()
    }

    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(findings().filter((f) => f.stage === 'pending')).toHaveLength(90)
    expect(findings().filter((f) => f.label !== null)).toEqual([])
    expect(await counts()).toEqual({ unseenNotices: 0, notices: 0, skipped: 0, pending: 91 })
    nothingOfTheOwners()

    // The engine recovers: everything is judged, and nobody was settled meanwhile.
    world.engine.on('triage.titles', titlesBy(() => false))
    await cycle()
    expect(findings().filter((f) => f.stage === 'pending')).toHaveLength(0)
    expect(findings().filter((f) => f.label === 'notice')).toHaveLength(1) // the waiting post, read now
  })

  it('a single batch the engine cannot answer in either half ends the pass too: the post waiting to be read is not read', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('w1', { title: 'Waiting post', postedAt: ago(10 * HOUR) })
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', () => {
      throw new AiError('timeout', 'too slow')
    })
    await cycle()
    expect(finding('w1')).toMatchObject({ stage: 'title', label: null })
    const readsBefore = world.connector.calls.filter((c) => c === 'fetchThread w1').length

    nextCheck()
    many(10)
    world.engine.on('triage.titles', garbage)
    world.engine.on('triage.titles.repair', garbage)
    world.engine.on('triage.read', readsBy())
    const outcome = await cycle()

    expect(outcome.summary).toContain("the AI's answers could not be used; will retry")
    expect(world.connector.calls.filter((c) => c === 'fetchThread w1')).toHaveLength(readsBefore)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
  })

  it('does not ask a later batch when the first one failed in both halves, even though a good answer was to come', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(90)
    // Only the newest 40 cannot be answered for (all the posts 1 to 40, so both of their halves fail too); the other batches would be answered properly.
    const script = (task: AiTask): string => (numbered(task).every((t) => numberOf(t.title) <= 40) ? garbage : titlesBy(() => false)(task))
    world.engine.on('triage.titles', script)
    world.engine.on('triage.titles.repair', script)

    const outcome = await cycle()

    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 20, 20])
    expect(calls('triage.titles').flatMap((c) => numbered(c)).some((t) => numberOf(t.title) > 40)).toBe(false)
    expect(findings().filter((f) => f.stage === 'pending')).toHaveLength(90)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(outcome.summary).toContain("the AI's answers could not be used; will retry")
  })

  it('once something was judged in the pass, a batch that fails in both halves is cut down to its bad pieces, which are counted, and the later batches are still asked', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(90)
    // The first batch (1 to 40) is judged, which shows that the engine works. In the second (41 to 80) no piece is answered for, however it is cut; the third
    // (81 to 90) is answered properly.
    const script = (task: AiTask): string => (numbered(task).every((t) => numberOf(t.title) > 40 && numberOf(t.title) <= 80) ? garbage : titlesBy(() => false)(task))
    world.engine.on('triage.titles', script)
    world.engine.on('triage.titles.repair', script)

    const outcome = await cycle()

    // 40; then 40 and its halves (20, 20), each of which is cut again (10, 10), and again (5, 5) down to the depth limit; then the third batch (10).
    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 40, 20, 20, 10, 10, 5, 5, 5, 5, 10, 10, 5, 5, 5, 5, 10])
    expect(calls('triage.titles').flatMap((c) => numbered(c)).some((t) => numberOf(t.title) > 80)).toBe(true)
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(50)
    expect(findings().filter((f) => f.stage === 'pending').map((f) => numberOf(f.title))).toHaveLength(40)
    // Each member of a piece that still failed at the end has one attempt; nobody else has.
    expect(findings().filter((f) => attemptsOf(f.externalId) === 1).map((f) => numberOf(f.title)).sort((x, y) => x - y)).toEqual(Array.from({ length: 40 }, (_, i) => i + 41))
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 1')).toBe(0)
    expect(outcome.summary).toContain('triage: 50 judged, 40 waiting')
    expect(outcome.summary).not.toContain('will retry')
  })

  it('isolates and counts two bad titles in different halves of a batch that comes after a good batch', async () => {
    world = makeWorld(ABOUT_CHARTS)
    many(80)
    // The first batch (1 to 40) is answered properly. In the second, the posts 45 (first half) and 75 (second half) cannot be answered for, and neither can a piece that holds one of them.
    const script = (task: AiTask): string => (numbered(task).some((t) => [45, 75].includes(numberOf(t.title))) ? garbage : titlesBy(() => false)(task))
    world.engine.on('triage.titles', script)
    world.engine.on('triage.titles.repair', script)

    const first = await cycle()

    // The batch (40) fails; both halves fail (20, 20); each is cut until the bad title is isolated in a piece of five.
    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 40, 20, 20, 10, 10, 5, 5, 10, 10, 5, 5])
    const stuck = findings().filter((f) => f.stage === 'pending').map((f) => numberOf(f.title)).sort((x, y) => x - y)
    expect(stuck).toEqual([41, 42, 43, 44, 45, 71, 72, 73, 74, 75])
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(70)
    expect(findings().filter((f) => attemptsOf(f.externalId) > 0).map((f) => numberOf(f.title)).sort((x, y) => x - y)).toEqual(stuck)
    expect(first.summary).toContain('triage: 70 judged, 10 waiting')
    expect(first.summary).not.toContain('will retry')
    expect(await counts()).toMatchObject({ skipped: 70, pending: 10 })
  })

  /** The bad pair of `many(80)`: the posts 45 and 75, in different halves of the second batch. Leaves ten posts pending after the first pass. */
  const badPair = (): void => {
    many(80)
    const script = (task: AiTask): string => (numbered(task).some((t) => [45, 75].includes(numberOf(t.title))) ? garbage : titlesBy(() => false)(task))
    world.engine.on('triage.titles', script)
    world.engine.on('triage.titles.repair', script)
  }
  const pendingNumbers = (): number[] =>
    findings()
      .filter((f) => f.stage === 'pending')
      .map((f) => numberOf(f.title))
      .sort((x, y) => x - y)

  it('settles the ten posts a pass left stuck after three passes, while something was judged within the last day', async () => {
    world = makeWorld(ABOUT_CHARTS)
    badPair()
    await cycle()
    expect(pendingNumbers()).toEqual([41, 42, 43, 44, 45, 71, 72, 73, 74, 75])

    // Nothing is judged first in the second pass, but the first pass labelled 70 posts three hours ago: the engine works, so the pair is isolated.
    nextCheck()
    const second = await cycle()
    expect(pendingNumbers()).toEqual([45, 75])
    expect(attemptsOf('p45')).toBe(2)
    expect(attemptsOf('p75')).toBe(2)
    expect(second.summary).not.toContain('will retry')

    nextCheck()
    await cycle()
    expect(pendingNumbers()).toEqual([])
    for (const id of ['p45', 'p75']) {
      expect(attemptsOf(id)).toBe(3)
      expect(finding(id)).toMatchObject({ stage: 'title', label: 'notice', relation: UNJUDGED, opportunityId: null })
    }
    expect(await counts()).toEqual({ unseenNotices: 2, notices: 2, skipped: 78, pending: 0 })
    nothingOfTheOwners()
  })

  it('leaves them stuck when the last judgment is more than a day old: the pass ends, nothing is counted', async () => {
    world = makeWorld(ABOUT_CHARTS)
    badPair()
    await cycle()
    const stuck = pendingNumbers()
    expect(stuck).toHaveLength(10)

    world.clock.advance(25 * HOUR)
    for (let pass = 1; pass <= 3; pass++) {
      const before = world.engine.calls.length
      const outcome = await cycle()
      expect(world.engine.calls.slice(before).filter((c) => c.label === 'triage.titles').map((c) => numbered(c).length)).toEqual([10, 5, 5])
      expect(outcome.summary).toContain("triage: 10 waiting, the AI's answers could not be used; will retry")
      expect(pendingNumbers()).toEqual(stuck)
      expect(findings().every((f) => attemptsOf(f.externalId) === (f.stage === 'pending' ? 1 : 0))).toBe(true)
      nextCheck()
    }
  })

  it('does not take a post settled by the attempts rule for proof that the engine works, and does take a real judgment', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const seeded = world.core.db
      .prepare(
        `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, first_look, attempts, opportunity_id, seen_at, created_at, updated_at)
         VALUES ('given-up', ?, ?, 'given-up', 't', 'u', '', NULL, 'title', 'notice', ?, 0, 3, NULL, NULL, ?, ?)`
      )
      .run(world.product.id, world.channel.id, UNJUDGED, world.clock.now().toISOString(), world.clock.now().toISOString())
    expect(seeded.changes).toBe(1)
    many(10)
    world.engine.on('triage.titles', garbage)
    world.engine.on('triage.titles.repair', garbage)

    const stopped = await cycle()
    expect(stopped.summary).toContain('will retry')
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0 AND id != ?', 'given-up')).toBe(0)
    expect(pendingNumbers()).toHaveLength(10)

    // The same row, labelled by the AI's own relation, is proof: this is the tradeoff, an engine that broke within a day is charged to the posts.
    world.core.db.prepare("UPDATE findings SET relation = 'Bears on the goal' WHERE id = 'given-up'").run()
    nextCheck()
    const charged = await cycle()
    expect(charged.summary).not.toContain('will retry')
    expect(pendingNumbers()).toHaveLength(10)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts = 1 AND id != ?', 'given-up')).toBe(10)
  })

  it('settles a lone bad title in an otherwise quiet channel after three passes when something was judged lately', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.engine.on('triage.titles', poisonTitles)
    world.engine.on('triage.titles.repair', poisonTitles)
    fresh('g0')
    await cycle() // judged: a post labelled just now
    nextCheck()
    post('bad', { title: 'POISON title', postedAt: ago(HOUR) })

    for (const expected of [1, 2]) {
      const outcome = await cycle()
      expect(attemptsOf('bad')).toBe(expected)
      expect(finding('bad')).toMatchObject({ stage: 'pending', label: null })
      expect(outcome.summary).not.toContain('will retry')
      nextCheck()
    }
    await cycle()
    expect(attemptsOf('bad')).toBe(3)
    expect(finding('bad')).toMatchObject({ stage: 'title', label: 'notice', relation: UNJUDGED, opportunityId: null })
    expect(await counts()).toEqual({ unseenNotices: 1, notices: 1, skipped: 1, pending: 0 })
    nothingOfTheOwners()
  })

  it('never settles a lone bad title when nothing was judged within the last day: it waits, the pass goes on, nobody is blamed', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.engine.on('triage.titles', poisonTitles)
    world.engine.on('triage.titles.repair', poisonTitles)
    fresh('g0')
    await cycle()
    world.clock.advance(25 * HOUR)
    post('bad', { title: 'POISON title', postedAt: ago(HOUR) })

    for (let pass = 1; pass <= 6; pass++) {
      const outcome = await cycle()
      expect(attemptsOf('bad')).toBe(0)
      expect(finding('bad')).toMatchObject({ stage: 'pending', label: null })
      expect(outcome.status).toBe('ok')
      expect(outcome.summary).not.toContain('will retry')
      nextCheck()
    }
    expect(await counts()).toEqual({ unseenNotices: 0, notices: 0, skipped: 1, pending: 1 })
  })

  it('counts a post that cannot be answered for only when the engine judged some other post in the same pass, whichever step that was', async () => {
    world = makeWorld(ABOUT_CHARTS)
    // A post judged relevant earlier, whose read timed out: its read in a later pass is the proof that the engine works.
    post('w1', { title: 'Waiting post', postedAt: ago(10 * HOUR) })
    // Every title is relevant, except that the answer for the bad one (and for whatever is asked with it) is unusable.
    const poisonOrRelevant = (task: AiTask): string => (numbered(task).some((t) => t.title.includes('POISON')) ? garbage : titlesBy()(task))
    world.engine.on('triage.titles', poisonOrRelevant)
    world.engine.on('triage.titles.repair', poisonOrRelevant)
    world.engine.on('triage.read', () => {
      throw new AiError('timeout', 'too slow')
    })
    await cycle()
    expect(finding('w1')).toMatchObject({ stage: 'title', label: null })

    // The only post that is judged is the bad one, and it cannot be: nothing shows that the post, not the engine, is at fault, and the pass goes on.
    nextCheck()
    post('bad', { title: 'POISON title', postedAt: ago(HOUR) })
    world.engine.on('triage.read', () => {
      throw new AiError('timeout', 'too slow')
    })
    const alone = await cycle()
    expect(attemptsOf('bad')).toBe(0)
    expect(alone.summary).not.toContain('will retry')
    expect(finding('bad').stage).toBe('pending')

    // The waiting post is read in a later step of a pass: that is the proof, and the bad post is counted for it.
    nextCheck()
    world.engine.on('triage.read', readsBy())
    await cycle()
    expect(finding('w1')).toMatchObject({ stage: 'read', label: 'notice' })
    expect(attemptsOf('bad')).toBe(1)
    expect(finding('bad').stage).toBe('pending')

    // And in a pass in which nothing else is judged, a day after the last judgment, it is not counted again.
    world.clock.advance(25 * HOUR)
    await cycle()
    expect(attemptsOf('bad')).toBe(1)
  })

  it('counts a post that cannot be read only when some other post was judged in the same pass', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays(titlesBy(), (task) => (titleOf(task).includes('(p1)') ? unusableRead : readsBy()(task)))
    world.engine.on('triage.read.repair', unusableRead)

    await cycle() // its title was judged in this pass
    expect(attemptsOf('p1')).toBe(1)

    nextCheck()
    await cycle() // nothing else is judged: it is asked again, and not counted
    expect(calls('triage.read')).toHaveLength(2)
    expect(attemptsOf('p1')).toBe(1)

    nextCheck()
    post('w2', { postedAt: ago(30 * 60_000) }) // judged and read properly in this pass
    await cycle()
    expect(finding('w2')).toMatchObject({ stage: 'read', label: 'notice' })
    expect(attemptsOf('p1')).toBe(2)
  })

  it('does not cut a batch the engine failed on, and stops, as before', async () => {
    world = makeWorld(ABOUT_CHARTS)
    for (let i = 1; i <= 10; i++) post(`p${i}`, { postedAt: ago(i * 60_000) })
    world.engine.on('triage.titles', () => {
      throw new AiError('timeout', 'too slow')
    })

    await cycle()

    expect(calls('triage.titles')).toHaveLength(1)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
  })

  it('a finding that has a label is never counted: only a post without one can be given up on', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays(titlesBy(() => false))
    await cycle()
    const store = new FindingStore(world.core)
    expect(store.recordUnusable([finding('p1').id])).toEqual([])
    expect(attemptsOf('p1')).toBe(0)
    expect(store.recordUnusable([])).toEqual([])
  })
})
