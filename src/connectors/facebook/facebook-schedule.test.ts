import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PAGE_ID } from './fake-facebook'
import { closeWorld, connected, picture } from './facebook-fixture'

afterEach(closeWorld)

describe('a post given to Facebook\'s own schedule (DEC-077)', () => {
  const HOUR = 3_600_000
  const later = (w: { core: { clock: { now(): Date } } }, ms: number) => new Date(w.core.clock.now().getTime() + ms).toISOString()
  const scheduledPost = async (w: Awaited<ReturnType<typeof connected>>, text: string, at: string, attachments: ReturnType<typeof picture>[] = []) => {
    const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text, attachments } as never })
    await w.call('publications.schedule', { id: opportunity.id, at })
    await w.call('opportunities.approve', { id: opportunity.id })
    return opportunity.id
  }
  const stateOf = (w: Awaited<ReturnType<typeof connected>>, id: string) => (w.core.db.prepare('SELECT state, reason FROM opportunities WHERE id = ?').get(id) as { state: string; reason: string })

  it('is made unpublished with its time in seconds; Facebook publishes it with this application doing nothing, and it is recorded with Facebook\'s address', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    const id = await scheduledPost(w, 'Venus enters Capricorn.', at)

    expect(await w.sending.keepOwnSchedules()).toBe(1)
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', path: `${PAGE_ID}/feed`, params: { message: 'Venus enters Capricorn.', published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(at) / 1000)) }, files: [] }
    ])
    expect(w.facebook.kept).toHaveLength(1)
    expect(stateOf(w, id)).toEqual({ state: 'ready', reason: 'Facebook keeps this post and publishes it at its time, even with this Mac off. Change or cancel it here and it is taken back first.' })

    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    w.facebook.runSchedule()
    expect(await w.sending.sendDuePublications()).toBe(0)
    await w.sending.keepOwnSchedules()

    expect(stateOf(w, id).state).toBe('confirmed')
    const action = w.core.db.prepare('SELECT state, attempted_at AS at, result_url AS url FROM send_actions').get() as { state: string; at: string; url: string }
    expect(action).toMatchObject({ state: 'confirmed', at, url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/natalmystic\/posts\/\d+$/) })
    expect(w.facebook.posts).toHaveLength(1)
  })

  it('is recorded from the Page\'s own posts when Facebook gave the published post another number', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'Venus enters Capricorn.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()
    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    w.facebook.runSchedule({ renumbered: true })

    await w.sending.keepOwnSchedules()

    expect(stateOf(w, id).state).toBe('confirmed')
    expect(w.facebook.posts).toHaveLength(1)
  })

  it('with a video: the post is not given to Facebook, and goes out from this application at its time', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    const folder = mkdtempSync(join(tmpdir(), 'facebook-test-'))
    // A draft's video is a real file: the application reads it when the draft is saved.
    writeFileSync(join(folder, 'a.mp4'), Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]))
    const id = await scheduledPost(w, 'A reel.', at, [{ name: 'a.mp4', path: join(folder, 'a.mp4'), mime: 'video/mp4', sha256: 'a.mp4' }])
    const asked = w.facebook.calls.length

    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.calls.length).toBe(asked)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM platform_schedules').get()).toEqual({ n: 0 })
    expect(stateOf(w, id).state).toBe('ready')

    w.clock.advance(3 * HOUR + 60_000)
    w.facebook.nowMs = w.core.clock.now().getTime()
    expect(await w.sending.sendDuePublications()).toBe(1)
    expect(stateOf(w, id).state).toBe('confirmed')
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'A reel.' }, files: ['source:a.mp4'] }])
  })

  it('with photos: each photo is uploaded as a temporary unpublished one, and the post names them as a scheduled post', async () => {
    const w = await connected()
    const at = later(w, 3 * HOUR)
    // A draft's pictures are real files: the application reads them when the draft is saved.
    const folder = mkdtempSync(join(tmpdir(), 'facebook-test-'))
    const file = (name: string) => {
      writeFileSync(join(folder, name), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(name)]))
      return { ...picture(name), path: join(folder, name), sha256: name }
    }
    await scheduledPost(w, 'Two charts.', at, [file('a.jpg'), file('b.jpg')])

    expect(await w.sending.keepOwnSchedules()).toBe(1)

    const made = w.facebook.calls.filter((c) => c.method === 'POST')
    expect(made.slice(0, 2).map((c) => ({ path: c.path, params: c.params }))).toEqual([
      { path: `${PAGE_ID}/photos`, params: { published: 'false', temporary: 'true' } },
      { path: `${PAGE_ID}/photos`, params: { published: 'false', temporary: 'true' } }
    ])
    expect(made[2]?.params).toMatchObject({ message: 'Two charts.', published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(at) / 1000)), unpublished_content_type: 'SCHEDULED' })
    expect(w.facebook.kept[0]?.photos).toBe(2)
  })

  it('is deleted on Facebook when the owner edits the post, so only the new words can go out', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'First words.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()

    await w.call('opportunities.saveDraft', { id, draft: { title: null, text: 'Second words.' } })
    await w.sending.keepOwnSchedules()
    expect(w.facebook.kept).toHaveLength(0)
    expect(w.facebook.calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)

    await w.call('opportunities.approve', { id })
    await w.sending.keepOwnSchedules()
    expect(w.facebook.kept.map((p) => p.message)).toEqual(['Second words.'])
  })

  it('that Facebook will not delete stays said on the item, and Send is refused: the post is never sent a second time', async () => {
    const w = await connected()
    const id = await scheduledPost(w, 'First words.', later(w, 3 * HOUR))
    await w.sending.keepOwnSchedules()
    w.facebook.refusesDelete = true

    const refused = await w.sending.send(id).catch((error: unknown) => error as { block?: { code: string; reasons: string[] } })

    expect((refused as { block?: { code: string } }).block?.code).toBe('kept_by_platform')
    expect(stateOf(w, id).reason).toMatch(/Facebook still keeps an earlier version of a post .* could not be taken back.*Delete it among Facebook's scheduled posts/)
    expect(w.facebook.posts.filter((p) => p.published)).toHaveLength(0)
    expect(w.facebook.kept).toHaveLength(1)
  })

  it('whose answer was lost is found among the Page\'s scheduled posts by its time and words, and not made twice', async () => {
    const w = await connected()
    await scheduledPost(w, 'Venus enters Capricorn.', later(w, 3 * HOUR))
    w.facebook.failNext = 'lost'
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.kept).toHaveLength(1)

    w.clock.advance(6 * 60_000)
    await w.sending.keepOwnSchedules()

    expect(w.core.db.prepare('SELECT external_id AS id, problem FROM platform_schedules').get()).toEqual({ id: `fb:${w.facebook.kept[0]?.id}`, problem: null })
    expect(w.facebook.kept).toHaveLength(1)
  })

  it('is not asked of Facebook for a post nearer than a quarter of an hour: that one goes out from this application at its time', async () => {
    const w = await connected()
    await scheduledPost(w, 'Soon.', later(w, 12 * 60_000))
    expect(await w.sending.keepOwnSchedules()).toBe(0)
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([])
    w.clock.advance(13 * 60_000)
    expect(await w.sending.sendDuePublications()).toBe(1)
    expect(w.facebook.posts.filter((p) => p.published).map((p) => p.message)).toEqual(['Soon.'])
  })
})
