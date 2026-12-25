// The AI triage inside the monitor's cycle (DEC-040): which posts are looked at and when, how the AI is asked, what is done with its answers, and, above
// all, what it can never do: approve or send anything, answer a post of the account's own logins, or get round one voice per discussion.

import { afterEach, describe, expect, it } from 'vitest'
import { AiError, TakeoverError } from '../ports'
import type { FakeConnector } from '../testing/fake-connector'
import { FindingStore } from './findings'
import { ABOUT_CHARTS, DAY, HOUR, blockOf, isoOf, numbered, readsBy, titlesBy, triageHelpers } from './triage-fixture'
import { makeWorld, closeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { ago, aiSays, calls, cycle, finding, findings, labelsOf, post } = triageHelpers(() => world)

describe('which posts are read, and when', () => {
  it('the first check looks back lookBackDays, marks what it finds as the first look and remembers it was made', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('in', { postedAt: ago(3 * DAY) })
    post('out', { postedAt: ago(10 * DAY) })
    aiSays(titlesBy(() => false))

    await cycle()

    expect(world.connector.listPostsRequests).toEqual([{ since: ago(7 * DAY), max: 1000 }])
    expect(findings().map((f) => [f.externalId, f.firstLook])).toEqual([['in', true]])
    expect(world.refresh().lookedBackAt).toBe(world.clock.now().toISOString())
  })

  it('a post the connector lists although it is older than the look-back is not judged', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.connector.listPosts = async () => [{ externalId: 'old', url: 'https://fake.test/old', title: 'Old', author: 'x', body: '', postedAt: ago(40 * DAY), comments: [] }]
    await cycle()
    expect(findings()).toEqual([])
    expect(world.refresh().lookedBackAt).not.toBeNull()
  })

  it('a look-back of 0 days reads nothing at all, and the next check reads what is new since the last one', async () => {
    world = makeWorld({ mode: 'approval', settings: { lookBackDays: 0 } })
    post('before', { postedAt: ago(5 * HOUR) })
    aiSays()

    const first = await cycle()

    expect(world.refresh().lookedBackAt).toBe(world.clock.now().toISOString())
    expect(world.connector.listPostsRequests).toEqual([])
    expect(findings()).toEqual([])
    expect(world.engine.calls).toEqual([])
    expect(first.summary).not.toMatch(/triage/)

    const firstAt = world.clock.now().getTime()
    world.clock.advance(3 * HOUR)
    post('after', { postedAt: ago(HOUR) })
    await cycle()
    expect(world.connector.listPostsRequests).toEqual([{ since: isoOf(firstAt - HOUR), max: 1000 }])
    expect(findings().map((f) => f.externalId)).toEqual(['after'])
    expect(finding('after').firstLook).toBe(false)
  })

  it('later checks read from the last successful check less an hour, and a post is judged once however often it is listed', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('first', { postedAt: ago(2 * HOUR) })
    aiSays(titlesBy(() => false))
    await cycle()
    const firstAt = world.clock.now().getTime()
    expect(calls('triage.titles')).toHaveLength(1)

    world.clock.advance(3 * HOUR)
    post('second', { postedAt: ago(30 * 60_000) })
    const outcome = await cycle()

    expect(world.connector.listPostsRequests[1]).toEqual({ since: isoOf(firstAt - HOUR), max: 1000 })
    // `first` is listed again (the overlap) and costs nothing: only the new post was sent to the AI.
    expect(calls('triage.titles')).toHaveLength(2)
    expect(numbered(calls('triage.titles')[1]).map((t) => t.title)).toEqual(['Which natal chart app is best? (second)'])
    expect(findings().map((f) => [f.externalId, f.firstLook])).toEqual([['first', true], ['second', false]])
    expect(outcome.summary).toContain('triage: 1 judged')

    world.clock.advance(3 * HOUR)
    await cycle()
    expect(calls('triage.titles')).toHaveLength(2)
  })

  it('never reaches back further than a month, however long the app was closed', async () => {
    world = makeWorld(ABOUT_CHARTS)
    aiSays()
    await cycle()
    world.clock.advance(90 * DAY)
    await cycle()
    expect(world.connector.listPostsRequests[1].since).toBe(ago(30 * DAY))
  })

  it('a listing that fails changes nothing: the look-back is not marked as made, and the check still succeeds', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays()
    world.connector.listPostsError = new Error('Reddit answered 500')

    const outcome = await cycle()

    expect(world.refresh().lookedBackAt).toBeNull()
    expect(findings()).toEqual([])
    expect(world.refresh().lastSuccessAt).not.toBeNull()
    expect(outcome.status).toBe('ok')
    expect(outcome.summary).toContain('triage: posts not listed')

    world.connector.listPostsError = null
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(world.refresh().lookedBackAt).not.toBeNull()
    expect(findings().map((f) => f.externalId)).toEqual(['p1'])
    expect(finding('p1').firstLook).toBe(true)
  })

  it.each([
    ['fails', new Error('Reddit answered 500')],
    ['is taken over by the owner', new TakeoverError()]
  ])('a listing that %s leaves the cursor where it was: the post written meanwhile is listed and judged by the next pass', async (_name, error) => {
    world = makeWorld(ABOUT_CHARTS)
    aiSays(titlesBy(() => false))
    const store = new FindingStore(world.core)
    await cycle()
    const firstAt = world.clock.now().getTime()
    expect(store.listedThrough(world.channel.id)).toBe(isoOf(firstAt))

    // The second pass cannot list (and the check itself still succeeds, so its own time moves on); a post is written in between.
    world.clock.advance(3 * HOUR)
    post('between', { postedAt: ago(2 * HOUR) })
    world.connector.listPostsError = error
    await cycle()
    expect(store.listedThrough(world.channel.id)).toBe(isoOf(firstAt))
    expect(findings()).toEqual([])

    // The third lists from the cursor, not from the second check: the post is found, judged once, and the cursor moves on.
    world.connector.listPostsError = null
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(world.connector.listPostsRequests.at(-1)).toEqual({ since: isoOf(firstAt - HOUR), max: 1000 })
    expect(findings().map((f) => [f.externalId, f.firstLook])).toEqual([['between', false]])
    expect(calls('triage.titles')).toHaveLength(1)
    expect(store.listedThrough(world.channel.id)).toBe(world.clock.now().toISOString())
    // The mark that the first look was made is set once, by the first listing, and not moved.
    expect(world.refresh().lookedBackAt).toBe(isoOf(firstAt))
  })

  it('the cursor is the moment the listing STARTED, so a post written while a long listing ran is listed by the next pass', async () => {
    world = makeWorld(ABOUT_CHARTS)
    aiSays(titlesBy(() => false))
    const real = world.connector.listPosts!
    const startedAt = world.clock.now().getTime()
    // A listing that takes two hours (longer than the overlap) and does not show the post written during it.
    world.connector.listPosts = async (ctx, options) => {
      world.clock.advance(2 * HOUR)
      return real(ctx, options)
    }
    await cycle()
    expect(new FindingStore(world.core).listedThrough(world.channel.id)).toBe(isoOf(startedAt))
    expect(world.refresh().lookedBackAt).toBe(isoOf(startedAt))

    world.connector.listPosts = real
    post('during', { postedAt: isoOf(startedAt + 30 * 60_000) })
    world.clock.advance(HOUR)
    await cycle()
    expect(world.connector.listPostsRequests.at(-1)?.since).toBe(isoOf(startedAt - HOUR))
    expect(findings().map((f) => f.externalId)).toEqual(['during'])
  })

  it('a look-back longer than a month is cut to a month, whatever the settings hold', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.core.db.prepare("UPDATE channels SET settings_json = json_set(settings_json, '$.lookBackDays', 90) WHERE id = ?").run(world.channel.id)
    expect(world.refresh().settings.lookBackDays).toBe(90)
    post('month', { postedAt: ago(29 * DAY) })
    post('beyond', { postedAt: ago(40 * DAY) })
    aiSays(titlesBy(() => false))

    await cycle()

    expect(world.connector.listPostsRequests).toEqual([{ since: ago(30 * DAY), max: 1000 }])
    expect(findings().map((f) => f.externalId)).toEqual(['month'])
  })

  it('does nothing for a connector that cannot list posts, and leaves the look-back for one that can', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.connector.listPosts = undefined
    post('p1')
    const outcome = await cycle()
    expect(findings()).toEqual([])
    expect(world.refresh().lookedBackAt).toBeNull()
    expect(outcome.summary).not.toMatch(/triage/)
    expect(world.engine.calls).toEqual([])
  })

  it('never judges a post of the account itself, of another login of the product, or one the app published', async () => {
    world = makeWorld(ABOUT_CHARTS)
    world.addAccount({ label: 'Developer', identity: 'dev_dan' })
    // A comment the app published and confirmed has a platform id; a listing that shows it as a post is our own as well.
    world.connector.addDiscussion({ externalId: 'd1' })
    const opp = await world.newOpportunity({ discussionId: 'd1' })
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Thanks for asking!' } })
    await world.core.router.call('opportunities.approve', { id: opp.id })
    await world.sending.send(opp.id)
    world.clock.advance(3 * HOUR)
    post('mine', { author: 'u/Brand_Account' })
    post('colleague', { author: 'DEV_DAN' })
    post('fake-pub-1', { author: 'display name that matches nobody' })
    post('theirs', { author: 'curious_user' })
    aiSays(titlesBy(() => false))

    await cycle()

    expect(findings().map((f) => f.externalId)).toEqual(['theirs'])
    expect(numbered(calls('triage.titles')[0])).toHaveLength(1)
  })

  it('is not made for a paused channel, nor through the connector for one the app does not read (it is watched in the browser, DEC-045)', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays()
    world.core.db.prepare("UPDATE channels SET status = 'paused' WHERE id = ?").run(world.channel.id)
    expect((await world.monitor.runChannel(world.channel.id)).status).toBe('skipped')
    world.core.db.prepare("UPDATE channels SET status = 'active', reads = 0 WHERE id = ?").run(world.channel.id)
    await world.monitor.runChannel(world.channel.id)
    expect(world.connector.calls).not.toContain('listPosts')
    expect(findings()).toEqual([])
  })
})

describe('step 1: the titles', () => {
  it('judges 40 titles to a call, the newest first, and a post that does not bear on the goal is a skip for good', async () => {
    world = makeWorld(ABOUT_CHARTS)
    for (let i = 1; i <= 95; i++) post(`p${i}`, { title: `Post number ${i}`, postedAt: ago(i * 60_000) })
    aiSays(titlesBy((title) => title.endsWith('number 1')), readsBy(() => ({ label: 'skip' })))

    const outcome = await cycle()

    const titleCalls = calls('triage.titles')
    expect(titleCalls.map((c) => numbered(c).length)).toEqual([40, 40, 15])
    expect(numbered(titleCalls[0])[0]).toEqual({ n: 1, title: 'Post number 1' })
    expect(numbered(titleCalls[1])[0].title).toBe('Post number 41')
    expect(findings()).toHaveLength(95)
    expect(findings().every((f) => f.stage !== 'pending')).toBe(true)
    expect(findings().filter((f) => f.label === 'skip' && f.stage === 'title')).toHaveLength(94)
    expect(finding('p2')).toMatchObject({ stage: 'title', label: 'skip', relation: 'About something else' })
    // The relevant one was read at once, in the same pass.
    expect(finding('p1')).toMatchObject({ stage: 'read', label: 'skip' })
    expect(outcome.summary).toContain('triage: 95 judged')
  })

  it('a title the AI finds relevant has no label until the post is read', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    world.engine.on('triage.titles', titlesBy())
    world.engine.on('triage.read', () => {
      throw new AiError('failed', 'the engine stopped')
    })
    await cycle()
    expect(finding('p1')).toMatchObject({ stage: 'title', label: null, relation: 'Bears on the goal' })
  })

  it('tells the AI the goals, the channel and the voice, and gives it no tools', async () => {
    world = makeWorld({ mode: 'approval', settings: { lookBackDays: 7, topics: ['natal chart'], queries: ['birth chart app'], style: 'friendly' } })
    world.core.db
      .prepare('UPDATE products SET goals_json = ? WHERE id = ?')
      .run(JSON.stringify([{ id: 'g1', targetAction: 'People try a free natal chart', successMetrics: ['signups'], notes: '' }]), world.product.id)
    world.setRole(world.account.id, { name: 'developer', voice: 'The maker, plain words.' })
    post('p1')
    aiSays()

    await cycle()

    const task = calls('triage.titles')[0]
    expect(Object.keys(task).sort()).toEqual(['label', 'prompt', 'system', 'timeoutMs'])
    expect(blockOf(task.prompt, 'goals')).toBe('- People try a free natal chart (judged by: signups)')
    expect(blockOf(task.prompt, 'product_data')).toContain('Natal Mystic')
    expect(blockOf(task.prompt, 'channel')).toContain('- natal chart')
    expect(blockOf(task.prompt, 'channel')).toContain('- birth chart app')
    expect(blockOf(task.prompt, 'voice')).toContain('developer')
    expect(calls('triage.read')[0].prompt).toContain('People try a free natal chart')
  })

  it('shows the runs by name in the activity panel', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays()
    await cycle()
    const titles = world.core.aiActivity.list().map((run) => run.title)
    expect(titles).toContain('Judging the titles of new posts')
    expect(titles).toContain('Reading a post')
  })
})

describe('when the AI cannot be used', () => {
  it('an engine that is not ready leaves the posts pending, and the next check judges them without losing one', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    post('p2', { postedAt: ago(3 * HOUR) })
    world.engine.installed = false

    const outcome = await cycle()

    expect(world.engine.calls).toEqual([])
    expect(findings().map((f) => [f.externalId, f.stage, f.label])).toEqual([['p1', 'pending', null], ['p2', 'pending', null]])
    expect(outcome.summary).toMatch(/triage: 2 waiting/)
    expect(world.refresh().lookedBackAt).not.toBeNull()

    world.engine.installed = true
    aiSays(titlesBy(), readsBy(() => ({ label: 'notice' })))
    world.clock.advance(3 * HOUR)
    await cycle()

    expect(findings()).toHaveLength(2)
    expect(labelsOf()).toEqual({ p1: 'notice', p2: 'notice' })
    expect(findings().every((f) => f.stage === 'read' && f.firstLook)).toBe(true)
  })

  it('an engine that can use tools on this computer is never shown the posts of strangers', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    aiSays()
    world.engine.toolFree = false

    const outcome = await cycle()

    expect(world.engine.calls).toEqual([])
    expect(finding('p1').stage).toBe('pending')
    expect(outcome.status).toBe('ok')
    expect(world.core.log.list(50)).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'triage', level: 'warn' })]))
  })

  it('a failing engine ends the pass quietly: nothing is judged, nothing is lost, the check succeeds', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    post('p2', { postedAt: ago(3 * HOUR) })
    // Nothing is scripted: the engine fails like a crashed process.

    const outcome = await cycle()

    expect(outcome.status).toBe('ok')
    expect(findings().map((f) => f.stage)).toEqual(['pending', 'pending'])
    expect(world.refresh().lastSuccessAt).toBe(world.clock.now().toISOString())

    aiSays(titlesBy(() => false))
    world.clock.advance(3 * HOUR)
    await cycle()
    expect(findings().map((f) => f.label)).toEqual(['skip', 'skip'])
  })

  it('a timeout, a stop and a missing engine all leave the posts as they are', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    for (const kind of ['timeout', 'cancelled', 'unavailable'] as const) {
      world.engine.on('triage.titles', () => {
        throw new AiError(kind, kind)
      })
      world.clock.advance(HOUR)
      await cycle()
      expect(finding('p1').stage).toBe('pending')
    }
  })
})

describe('the cycle', () => {
  it('names what the triage did in its summary', async () => {
    world = makeWorld(ABOUT_CHARTS)
    for (let i = 1; i <= 7; i++) post(`p${i}`, { postedAt: ago(i * 60_000) })
    // Seven judged: p1 is a reply, p2 and p3 are noticed, the rest are not about the goal.
    aiSays(titlesBy((title) => /\(p[123]\)/.test(title)), readsBy((title) => ({ label: title.includes('(p1)') ? 'reply' : 'notice' })))

    const outcome = await cycle()

    expect(outcome.summary).toMatch(/; triage: 7 judged, 1 reply, 2 noticed$/)
  })

  it('never fails because the triage could not do its work', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    world.connector.listPostsError = new Error('Reddit answered 500')
    expect((await cycle()).status).toBe('ok')
    world.connector.listPostsError = null
    expect((await cycle()).status).toBe('ok') // the engine has no script: it fails like a crashed process
    aiSays()
    world.connector.fetchThreadError = new Error('no network')
    expect((await cycle()).status).toBe('ok')
    expect(world.refresh()).toMatchObject({ status: 'active', lastSuccessAt: world.clock.now().toISOString() })
  })

  it('never fails the cycle, even when its own storage is broken or the engine raises something unexpected', async () => {
    world = makeWorld(ABOUT_CHARTS)
    post('p1')
    world.engine.on('triage.titles', () => {
      throw new TypeError('something unexpected')
    })
    expect((await cycle()).status).toBe('ok')

    aiSays()
    world.core.db.exec('DROP TABLE findings')
    world.clock.advance(3 * HOUR)
    const outcome = await cycle()

    expect(outcome.summary).toContain('triage stopped unexpectedly')
    expect(world.refresh()).toMatchObject({ status: 'active', lastSuccessAt: world.clock.now().toISOString() })
    expect(world.core.log.list(50)).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'triage', level: 'error' })]))
  })

  it('forgets the posts judged not relevant after 60 days, and nothing else', async () => {
    world = makeWorld(ABOUT_CHARTS)
    aiSays()
    const row = (id: string, label: string | null, createdAt: string) =>
      world.core.db
        .prepare(
          `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, first_look, opportunity_id, seen_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 't', 'u', '', NULL, 'read', ?, '', 0, NULL, NULL, ?, ?)`
        )
        .run(id, world.product.id, world.channel.id, id, label, createdAt, createdAt)
    row('skip-old', 'skip', ago(61 * DAY))
    row('skip-new', 'skip', ago(59 * DAY))
    row('notice-old', 'notice', ago(90 * DAY))
    row('reply-old', 'reply', ago(90 * DAY))

    await cycle()

    expect(findings().map((f) => f.externalId).sort()).toEqual(['notice-old', 'reply-old', 'skip-new'])
  })

  it('judges the posts of every channel of the product on its own', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const second = world.addChannel({ target: 'r/other' })
    post('p1')
    aiSays(titlesBy(() => false))
    await cycle()
    await cycle(second)
    // The same post of the same community, in another channel: each has its finding, each was judged.
    expect(findings(world.channel).map((f) => f.externalId)).toEqual(['p1'])
    expect(findings(second).map((f) => f.externalId)).toEqual(['p1'])
    expect(calls('triage.titles')).toHaveLength(2)
  })
})

// Kept here so the fake is checked against the ports it stands in for.
describe('the fake connector', () => {
  it('lists posts newest first, without comments, from the time asked for, at most max', async () => {
    world = makeWorld(ABOUT_CHARTS)
    const c: FakeConnector = world.connector
    c.addPost({ externalId: 'a', postedAt: '2026-11-01T00:00:00.000Z' })
    c.addPost({ externalId: 'b', postedAt: '2026-11-03T00:00:00.000Z' })
    c.addPost({ externalId: 'c', postedAt: '2026-11-02T00:00:00.000Z' })
    c.addComment('b', { externalId: 'x' })
    const ctx = world.core.connectorContext(world.channel.id).ctx
    const listed = await c.listPosts!(ctx, { since: '2026-11-02T00:00:00.000Z', max: 5 })
    expect(listed.map((p) => p.externalId)).toEqual(['b', 'c'])
    expect(listed.every((p) => p.comments.length === 0)).toBe(true)
    expect((await c.listPosts!(ctx, { since: '2026-01-01T00:00:00.000Z', max: 1 })).map((p) => p.externalId)).toEqual(['b'])
    expect((await c.fetchThread(ctx, 'b'))?.comments).toHaveLength(1)
  })
})
