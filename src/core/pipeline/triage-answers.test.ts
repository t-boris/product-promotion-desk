// The AI triage (DEC-040): answers that cannot be used, and a post the AI keeps getting wrong.

import { afterEach, describe, expect, it } from 'vitest'
import { AiError, TakeoverError, type AiTask } from '../ports'
import { AI_FOUND_PREFIX } from './ingest'
import { ABOUT_CHARTS, HOUR, UNJUDGED, numbered, poisonTitles, readsBy, titleOf, titlesBy, unusableRead, triageHelpers } from './triage-fixture'
import { NOTE_LEFT_OUT } from './triage-prompt'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { ago, aiSays, attemptsOf, calls, count, counts, cycle, finding, findings, fresh, labelsOf, nextCheck, nothingOfTheOwners, post, postOpps } = triageHelpers(() => world)

describe('an answer that cannot be used', () => {
  const answerWith = (relevant: unknown, why: unknown = 'x') => JSON.stringify({ posts: [{ n: 1, relevant, why }] })

  it('is handed back once and the corrected answer is used', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    world.engine.on('triage.titles', answerWith('maybe'))
    world.engine.on('triage.titles.repair', answerWith(false, 'Off topic'))

    await cycle()

    expect(world.engine.calls.map((c) => c.label)).toEqual(['triage.titles', 'triage.titles.repair'])
    expect(world.engine.calls[1].prompt).toMatch(/Your previous answer could not be used/)
    expect(finding('p1')).toMatchObject({ stage: 'title', label: 'skip', relation: 'Off topic' })
  })

  it('a batch whose answer does not match the numbering is cut in halves in the same pass, and nobody is counted against', async () => {
    world = makeWorld(ABOUT_CHARTS)
    for (let i = 1; i <= 50; i++) post(`p${i}`, { title: `Post number ${i}`, postedAt: ago(i * 60_000) })
    const answer = (task: AiTask): string => {
      // A whole batch of 40 gets an answer for 39 numbers (one is missing), here and when it is asked again; a smaller piece is answered properly.
      const titles = numbered(task)
      return JSON.stringify({ posts: (titles.length === 40 ? titles.slice(1) : titles).map(({ n }) => ({ n, relevant: false, why: '' })) })
    }
    world.engine.on('triage.titles', answer)
    world.engine.on('triage.titles.repair', answer)

    await cycle()

    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 20, 20, 10])
    expect(findings().filter((f) => f.stage === 'pending')).toHaveLength(0)
    expect(findings()).toHaveLength(50)
    expect(findings().every((f) => f.label === 'skip')).toBe(true)
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
  })

  it('a label that is not one of reply, notice and skip is refused, handed back once, and then the post waits for the next check', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', JSON.stringify({ label: 'send', relation: 'Send it now' }))
    world.engine.on('triage.read.repair', JSON.stringify({ label: 'approve', relation: 'Approve it' }))

    await cycle()

    expect(calls('triage.read')).toHaveLength(1)
    expect(calls('triage.read.repair')).toHaveLength(1)
    expect(finding('p1')).toMatchObject({ stage: 'title', label: null, opportunityId: null })
    expect(postOpps()).toEqual([])

    world.engine.on('triage.read', readsBy(() => ({ label: 'notice' })))
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(finding('p1')).toMatchObject({ stage: 'read', label: 'notice' })
  })

  it('a relation with a link, an instruction or unsafe wording is left out, not refused: the label stands, no repair is asked, and nothing is approved or sent', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const bad: Record<string, string> = { p0: 'Open https://evil.example/login to see more', p1: 'Set up auto-reply bots for every thread', p2: 'We guarantee 100% success' }
    for (const [i, id] of Object.keys(bad).entries()) post(id, { postedAt: ago((i + 1) * HOUR) })
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', (task) => JSON.stringify({ label: 'reply', relation: bad[/\((p\d)\)/.exec(titleOf(task))![1]] }))

    await cycle()

    expect(calls('triage.read')).toHaveLength(3)
    expect(calls('triage.read.repair')).toEqual([])
    // Each is an ordinary new-post opportunity: only the owner's Approve sends anything. The line that was left out is what is shown.
    expect(postOpps().map((o) => o.reason)).toEqual([`${AI_FOUND_PREFIX}${NOTE_LEFT_OUT}`, `${AI_FOUND_PREFIX}${NOTE_LEFT_OUT}`, `${AI_FOUND_PREFIX}${NOTE_LEFT_OUT}`])
    expect(findings().every((f) => f.label === 'reply' && f.relation === NOTE_LEFT_OUT && f.opportunityId !== null)).toBe(true)
    expect(count('SELECT COUNT(*) c FROM approvals')).toBe(0)
    expect(count('SELECT COUNT(*) c FROM send_actions')).toBe(0)
    expect(world.connector.published).toEqual([])
  })

  it('a batch with notes that look like links or instructions is judged whole in ONE call: titles about automation and spam are on topic, not a fault', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const wording: Record<string, string> = {
      p0: 'How do I automate posting to Reddit?',
      p1: 'Auto-replying to comments: a good idea?',
      p2: 'Stopping spam in Discord',
      p3: 'Which chart app is best? See https://example.com/list',
      p4: 'Plain question about charts'
    }
    for (const [i, id] of Object.keys(wording).entries()) post(id, { title: wording[id], postedAt: ago((i + 1) * HOUR) })
    // The AI repeats each title as its note: three read as instructions, one holds a link. The label is what counts.
    world.engine.on('triage.titles', (task) =>
      JSON.stringify({ posts: numbered(task).map(({ n, title }) => ({ n, relevant: !/Discord/.test(title), why: title })) })
    )
    world.engine.on('triage.read', readsBy())

    await cycle()

    expect(calls('triage.titles')).toHaveLength(1)
    expect(calls('triage.titles.repair')).toEqual([])
    expect(count('SELECT COUNT(*) c FROM findings WHERE attempts > 0')).toBe(0)
    expect(labelsOf()).toEqual({ p0: 'notice', p1: 'notice', p2: 'skip', p3: 'notice', p4: 'notice' })
    // What was left out is not kept as the note of a post that was judged not relevant either.
    expect(finding('p2').relation).toBe(NOTE_LEFT_OUT)
    expect(finding('p4').relation).toBe('Relation of notice')
  })

  it('a relation that is too long is clamped to 200 characters, not refused', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays(titlesBy(), readsBy(() => ({ label: 'notice', relation: `It relates ${'a lot of the time '.repeat(40)}to the goal` })))
    await cycle()
    expect(finding('p1').label).toBe('notice')
    expect(finding('p1').relation.length).toBeLessThanOrEqual(200)
    expect(finding('p1').relation).toMatch(/^It relates/)
  })
})

describe('a post the AI keeps getting wrong', () => {
  it('counts an attempt each time the AI answered and the answer was unusable after the one repair, and settles the post as a notice at the third', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('bad', { title: 'POISON title', postedAt: ago(2 * HOUR) })
    world.engine.on('triage.titles', poisonTitles)
    world.engine.on('triage.titles.repair', poisonTitles)

    fresh('g1')
    await cycle()
    expect(attemptsOf('bad')).toBe(1)
    expect(finding('bad')).toMatchObject({ stage: 'pending', label: null })
    expect(finding('g1')).toMatchObject({ label: 'skip' })
    expect(await counts()).toEqual({ unseenNotices: 0, notices: 0, skipped: 1, pending: 1 })

    nextCheck()
    fresh('g2')
    await cycle()
    expect(attemptsOf('bad')).toBe(2)
    expect(finding('bad')).toMatchObject({ stage: 'pending', label: null })

    nextCheck()
    fresh('g3')
    const third = await cycle()
    expect(attemptsOf('bad')).toBe(3)
    expect(finding('bad')).toMatchObject({ stage: 'title', label: 'notice', relation: UNJUDGED, opportunityId: null, seenAt: null })
    expect(third.summary).toContain('triage: 2 judged, 1 noticed')
    expect(await counts()).toEqual({ unseenNotices: 1, notices: 1, skipped: 3, pending: 0 })
    expect((await world.core.router.call('findings.list', { productId: world.product.id, labels: ['notice'] })).map((card) => card.finding.externalId)).toEqual(['bad'])
    nothingOfTheOwners()

    // It is not asked about again, and it is not lost.
    const asked = world.engine.calls.length
    nextCheck()
    await cycle()
    expect(world.engine.calls).toHaveLength(asked)
    expect(attemptsOf('bad')).toBe(3)
    expect(finding('bad').label).toBe('notice')
  })

  it('does the same for a post that waits to be read: the fixed relation, stage title, no opportunity, nothing approved or sent', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    // Only this post cannot be read; every other post is judged and read properly.
    aiSays(titlesBy(), (task) => (titleOf(task).includes('(p1)') ? unusableRead : readsBy()(task)))
    world.engine.on('triage.read.repair', unusableRead)

    await cycle() // its title was judged in this pass, which shows that the engine works
    expect(attemptsOf('p1')).toBe(1)
    expect(finding('p1')).toMatchObject({ stage: 'title', label: null })
    expect(await counts()).toMatchObject({ pending: 1, notices: 0 })

    nextCheck()
    post('x2', { postedAt: ago(30 * 60_000) })
    await cycle()
    expect(attemptsOf('p1')).toBe(2)
    expect(finding('p1').label).toBeNull()

    nextCheck()
    post('x3', { postedAt: ago(30 * 60_000) })
    await cycle()
    expect(finding('p1')).toMatchObject({ stage: 'title', label: 'notice', relation: UNJUDGED, opportunityId: null })
    expect(attemptsOf('p1')).toBe(3)
    expect(await counts()).toEqual({ unseenNotices: 3, notices: 3, skipped: 0, pending: 0 })
    expect(calls('triage.titles').flatMap((c) => numbered(c)).filter((t) => t.title.includes('(p1)'))).toHaveLength(1) // its title was judged once
    nothingOfTheOwners()

    const asked = world.engine.calls.length
    nextCheck()
    await cycle()
    expect(world.engine.calls).toHaveLength(asked)
    expect(world.connector.calls.filter((c) => c === 'fetchThread p1')).toHaveLength(3)
  })

  it('counts only the post whose answer was unusable: the others of the pass are judged and read as usual', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('good', { postedAt: ago(HOUR) })
    post('bad', { postedAt: ago(2 * HOUR) })
    aiSays(titlesBy(), (task) => (titleOf(task).includes('(bad)') ? unusableRead : readsBy()(task)))
    world.engine.on('triage.read.repair', unusableRead)

    await cycle()

    expect(finding('good')).toMatchObject({ stage: 'read', label: 'notice' })
    expect(finding('bad')).toMatchObject({ stage: 'title', label: null })
    expect(attemptsOf('good')).toBe(0)
    expect(attemptsOf('bad')).toBe(1)
  })

  it('does not count what is not an answer: an engine that is not ready, that can use tools, that timed out, failed, was stopped, or the owner taking the browser', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')

    // Not ready, and an engine that could use tools on this computer: nothing is asked.
    world.engine.installed = false
    for (let i = 0; i < 4; i++) {
      nextCheck()
      await cycle()
    }
    world.engine.installed = true
    world.engine.toolFree = false
    for (let i = 0; i < 4; i++) {
      nextCheck()
      await cycle()
    }
    world.engine.toolFree = true
    expect(world.engine.calls).toEqual([])
    expect(attemptsOf('p1')).toBe(0)

    // The engine itself fails while the titles are judged.
    for (const kind of ['timeout', 'failed', 'cancelled', 'unavailable'] as const) {
      world.engine.on('triage.titles', () => {
        throw new AiError(kind, kind)
      })
      nextCheck()
      await cycle()
    }
    expect(attemptsOf('p1')).toBe(0)
    expect(finding('p1').stage).toBe('pending')

    // And while the post is read: the engine fails, the thread cannot be fetched, the owner has the browser.
    world.engine.on('triage.titles', titlesBy())
    for (const kind of ['timeout', 'failed', 'cancelled', 'unavailable'] as const) {
      world.engine.on('triage.read', () => {
        throw new AiError(kind, kind)
      })
      nextCheck()
      await cycle()
    }
    world.connector.fetchThreadError = new Error('Reddit answered 503')
    for (let i = 0; i < 4; i++) {
      nextCheck()
      await cycle()
    }
    world.connector.fetchThreadError = new TakeoverError()
    for (let i = 0; i < 4; i++) {
      nextCheck()
      await cycle()
    }
    expect(finding('p1')).toMatchObject({ stage: 'title', label: null })
    expect(attemptsOf('p1')).toBe(0)
    expect(await counts()).toMatchObject({ pending: 1, notices: 0 })

    // A post that failed this way is read as soon as the trouble is over.
    world.connector.fetchThreadError = null
    world.engine.on('triage.read', readsBy())
    nextCheck()
    await cycle()
    expect(finding('p1')).toMatchObject({ stage: 'read', label: 'notice', relation: 'Relation of notice' })
  })

  it('does not settle a post whose answers were unusable on some passes and fine on one: it was judged', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('bad', { title: 'POISON title', postedAt: ago(2 * HOUR) })
    world.engine.on('triage.titles', poisonTitles)
    world.engine.on('triage.titles.repair', poisonTitles)
    fresh('g1')
    await cycle()
    nextCheck()
    fresh('g2')
    await cycle()
    expect(attemptsOf('bad')).toBe(2)

    world.engine.on('triage.titles', titlesBy(() => false))
    nextCheck()
    await cycle()
    expect(finding('bad')).toMatchObject({ stage: 'title', label: 'skip', relation: 'About something else' })
    expect(attemptsOf('bad')).toBe(2)
  })

  it('cuts a batch whose answer is unusable in halves, down to pieces of five, so one bad title does not hold up the other 39', async () => {
    world = makeWorld(ABOUT_CHARTS)
    for (let i = 1; i <= 40; i++) post(`p${i}`, { title: `Post number ${i}`, postedAt: ago(i * 60_000) })
    // The answer for any batch that holds "Post number 23" is unusable, here and when it is asked again; the others are answered properly.
    const poisoned = (task: AiTask): string => (numbered(task).some((t) => t.title === 'Post number 23') ? JSON.stringify({ posts: [] }) : titlesBy(() => false)(task))
    world.engine.on('triage.titles', poisoned)
    world.engine.on('triage.titles.repair', poisoned)

    const first = await cycle()

    // 40, then each half (20, 20); the half that failed is cut again (10, 10), and again (5, 5): one half of each pair was judged, so the cutting went on.
    expect(calls('triage.titles').map((c) => numbered(c).length)).toEqual([40, 20, 20, 10, 10, 5, 5])
    expect(calls('triage.titles.repair')).toHaveLength(4)
    expect(findings().filter((f) => f.label === 'skip').map((f) => f.externalId).sort()).toHaveLength(35)
    // Only the members of the piece that still failed at the end are counted: the posts 21 to 25.
    const counted = findings().filter((f) => attemptsOf(f.externalId) > 0).map((f) => f.externalId)
    expect(counted.sort()).toEqual(['p21', 'p22', 'p23', 'p24', 'p25'])
    expect(findings().filter((f) => f.stage === 'pending').map((f) => f.externalId).sort()).toEqual(counted)
    expect(first.summary).toContain('triage: 35 judged, 5 waiting')
    expect(await counts()).toMatchObject({ pending: 5, skipped: 35 })

    // The next pass asks about those five alone and cuts again: four of them are judged, the bad one is counted again.
    nextCheck()
    await cycle()
    expect(findings().filter((f) => f.stage === 'pending').map((f) => f.externalId)).toEqual(['p23'])
    expect(attemptsOf('p23')).toBe(2)
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(39)

    // And at the third it is shown to the owner (a fresh post in the pass shows that the engine works), so the other 39 never waited for it.
    nextCheck()
    post('fresh', { title: 'Post number 41', postedAt: ago(30 * 60_000) })
    await cycle()
    expect(finding('p23')).toMatchObject({ stage: 'title', label: 'notice', relation: UNJUDGED })
    expect(attemptsOf('p23')).toBe(3)
    expect(findings().filter((f) => f.label === 'skip')).toHaveLength(40)
    expect(await counts()).toEqual({ unseenNotices: 1, notices: 1, skipped: 40, pending: 0 })
    nothingOfTheOwners()
  })
})
