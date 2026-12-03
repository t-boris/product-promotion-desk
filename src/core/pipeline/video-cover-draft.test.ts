// The cover of a post's video: the frame the owner chose is stored with the draft (its moment and the frame as a picture of the library), stays with
// the video across rewrites of the words, is part of what an approval binds, goes to the connector with the post, and keeps its picture in the library.

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Draft, MediaItem, Opportunity, PostGroupCard } from '../../shared/types'
import { mp4Bytes } from '../testing/fakes'
import { contentHash } from './hash'
import { buildPublishRequest } from './request'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const call = (method: string, args: unknown) => (world.core.router.call as (m: string, a: unknown) => Promise<never>)(method, args)
const refusal = async (method: string, args: unknown): Promise<{ code: string; message: string } | null> => {
  try {
    await call(method, args)
  } catch (error) {
    return error as { code: string; message: string }
  }
  return null
}
/** A frame of a video as the window keeps it: a picture added with the origin `frame`. */
async function frame(tag = 'f'): Promise<MediaItem> {
  const header = Buffer.alloc(24)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header)
  return (await call('media.add', { productId: world.product.id, name: `cover-${tag}.png`, base64: Buffer.concat([header, Buffer.from(tag)]).toString('base64'), origin: 'frame' })) as MediaItem
}
async function video(tag = 'clip'): Promise<MediaItem> {
  const clip = join(mkdtempSync(join(tmpdir(), 'ppd-cover-video-')), `${tag}.mp4`)
  writeFileSync(clip, mp4Bytes(tag))
  return (await call('media.addPath', { productId: world.product.id, path: clip, origin: 'dropped' })) as MediaItem
}
const attach = (m: MediaItem) => ({ name: m.name, path: m.path, mime: '', sha256: '', mediaId: m.id })
const coverOf = (m: MediaItem, atMs = 3000) => ({ atMs, picture: attach(m) })
const latest = (oppId: string): Draft => world.core.repos.latestDraft(oppId) as Draft
const makeQuickWorld = (platform = 'instagram'): World => {
  const w = makeWorld()
  w.core.db.prepare('UPDATE channels SET platform = ? WHERE id = ?').run(platform, w.channel.id)
  return w
}
const post = async (draft: Record<string, unknown>): Promise<Opportunity> =>
  ((await call('publications.create', { channelId: world.channel.id, draft: { postType: 'quick', text: 'A clip', card: null, ...draft } })) as { opportunity: Opportunity }).opportunity

describe('the cover of a post\'s video is stored with the draft', () => {
  it('keeps the moment and the frame as the library holds it', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const shot = await frame()
    const opp = await post({ attachments: [attach(clip)], videoCover: coverOf(shot, 3000) })
    expect(latest(opp.id).videoCover).toEqual({ atMs: 3000, picture: { name: shot.name, path: shot.path, mime: 'image/png', sha256: shot.sha256, mediaId: shot.id } })
  })

  it('is null for a post that was given none', async () => {
    world = makeQuickWorld()
    const opp = await post({ attachments: [attach(await video())] })
    expect(latest(opp.id).videoCover).toBeNull()
  })

  it('refuses a cover on a post with no video, a moment that is none, and a frame that is no picture of the library', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const shot = await frame()
    const create = (draft: Record<string, unknown>) => refusal('publications.create', { channelId: world.channel.id, draft: { postType: 'quick', text: 'x', card: null, ...draft } })
    expect((await create({ attachments: [attach(shot)], videoCover: coverOf(shot) }))?.message).toBe('A cover is chosen for a post that is one video and nothing else.')
    expect((await refusal('publications.create', { channelId: world.channel.id, draft: { text: 'x', markup: 'markdown', attachments: [attach(clip), attach(shot)], videoCover: coverOf(shot) } }))?.message).toBe('A cover is chosen for a post that is one video and nothing else.')
    for (const atMs of [-1, 1.5, Number.NaN, 25 * 60 * 60 * 1000, '3000']) {
      expect((await create({ attachments: [attach(clip)], videoCover: { atMs, picture: attach(shot) } }))?.message).toBe('The moment of the cover is not a moment of the video.')
    }
    expect((await create({ attachments: [attach(clip)], videoCover: { atMs: 0, picture: { ...attach(shot), mediaId: 'nope' } } }))?.message).toMatch(/is not in this product's library/)
    expect((await create({ attachments: [attach(clip)], videoCover: { atMs: 0, picture: attach(clip) } }))?.message).toBe('The cover of a video is a JPEG or PNG picture.')
  })

  it('takes the frame from the library by its id, never from the path the caller names', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const shot = await frame()
    const opp = await post({ attachments: [attach(clip)], videoCover: { atMs: 10, picture: { ...attach(shot), path: '/etc/hosts', sha256: 'made-up', name: 'other' } } })
    expect(latest(opp.id).videoCover?.picture).toMatchObject({ path: shot.path, sha256: shot.sha256, name: shot.name })
  })
})

describe('the cover stays with the video', () => {
  it('is kept when the words are rewritten without saying it, and taken off by null', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const shot = await frame()
    const opp = await post({ attachments: [attach(clip)], videoCover: coverOf(shot) })
    await call('opportunities.saveDraft', { id: opp.id, draft: { text: 'New words', attachments: [attach(clip)] } })
    expect(latest(opp.id)).toMatchObject({ text: 'New words', videoCover: { atMs: 3000, picture: { mediaId: shot.id } } })
    await call('opportunities.saveDraft', { id: opp.id, draft: { text: 'New words', attachments: [attach(clip)], videoCover: null } })
    expect(latest(opp.id).videoCover).toBeNull()
  })

  it('is dropped when another video takes the place of the one it is a frame of', async () => {
    world = makeQuickWorld()
    const shot = await frame()
    const opp = await post({ attachments: [attach(await video('one'))], videoCover: coverOf(shot) })
    await call('opportunities.saveDraft', { id: opp.id, draft: { text: 'Another clip', attachments: [attach(await video('two'))] } })
    expect(latest(opp.id).videoCover).toBeNull()
  })

  it('goes to every version of a post written for several channels, and to a channel added later', async () => {
    world = makeQuickWorld()
    const second = world.addChannel({ accountId: world.addAccount({ label: 'FB', identity: 'fb_page' }).id, target: 'fb-page', platform: 'facebook' })
    const third = world.addChannel({ accountId: world.addAccount({ label: 'TH', identity: 'th_user' }).id, target: 'th-user', platform: 'threads' })
    const clip = await video()
    const shot = await frame()
    const group = (await call('postGroups.create', { productId: world.product.id, channelIds: [world.channel.id, second.id], draft: { postType: 'quick', text: 'One clip', attachments: [attach(clip)], card: null, videoCover: coverOf(shot, 1200) } })) as PostGroupCard
    for (const version of group.versions) expect(latest(version.card.opportunity.id).videoCover).toMatchObject({ atMs: 1200, picture: { mediaId: shot.id } })
    const single = await post({ attachments: [attach(clip)], videoCover: coverOf(shot, 700) })
    const extended = (await call('postGroups.extend', { opportunityId: single.id, channelIds: [third.id] })) as PostGroupCard
    expect(extended.versions).toHaveLength(2)
    for (const version of extended.versions) expect(latest(version.card.opportunity.id).videoCover).toMatchObject({ atMs: 700, picture: { mediaId: shot.id } })
  })
})

describe('the cover is part of what is approved and sent', () => {
  const account = { id: 'a1', identity: 'me' }
  const hashOf = (draft: Draft): string => contentHash(draft, account, 'https://example.com/x', 'instagram')

  it('changes the approval hash by its moment and by its picture, and leaves the hash of a post without one as it was', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const opp = await post({ attachments: [attach(clip)], videoCover: coverOf(await frame('a'), 3000) })
    const covered = latest(opp.id)
    const bare: Draft = { ...covered, videoCover: null }
    const { videoCover: _none, ...before } = bare
    // A post with no cover hashes exactly as it did before covers existed.
    expect(hashOf(bare)).toBe(contentHash(before as Draft, account, 'https://example.com/x', 'instagram'))
    expect(hashOf(covered)).not.toBe(hashOf(bare))
    expect(hashOf({ ...covered, videoCover: { ...covered.videoCover!, atMs: 3001 } })).not.toBe(hashOf(covered))
    expect(hashOf({ ...covered, videoCover: { ...covered.videoCover!, picture: { ...covered.videoCover!.picture, sha256: 'other' } } })).not.toBe(hashOf(covered))
  })

  it('an approval given before the cover was chosen no longer applies once it is', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const opp = await post({ attachments: [attach(clip)] })
    const before = hashOf(latest(opp.id))
    await call('opportunities.saveDraft', { id: opp.id, draft: { text: 'A clip', attachments: [attach(clip)], videoCover: coverOf(await frame()) } })
    expect(hashOf(latest(opp.id))).not.toBe(before)
  })

  it('is given to the connector with the post', async () => {
    world = makeQuickWorld()
    const shot = await frame()
    const opp = await post({ attachments: [attach(await video())], videoCover: coverOf(shot, 4200) })
    const request = buildPublishRequest(world.core.repos.opportunity(opp.id), latest(opp.id), null, 'https://example.com/x', 'instagram')
    expect(request.videoCover).toEqual({ atMs: 4200, picture: expect.objectContaining({ path: shot.path, mime: 'image/png', mediaId: shot.id }) })
  })
})

describe('the frame is read again like every file of the post', () => {
  it('an approval is refused when the frame\'s file changed after it was chosen', async () => {
    world = makeQuickWorld()
    const shot = await frame()
    const opp = await post({ attachments: [attach(await video())], videoCover: coverOf(shot) })
    writeFileSync(shot.path, Buffer.from('not the frame any more'))
    expect((await refusal('opportunities.approve', { id: opp.id }))?.message).toMatch(new RegExp(shot.name.replace(/[.]/g, '\\.')))
  })
})

describe('the frame is kept in the library while a post uses it', () => {
  it('cannot be removed while it is the cover of a post, and can once the cover is taken off', async () => {
    world = makeQuickWorld()
    const clip = await video()
    const shot = await frame()
    const opp = await post({ attachments: [attach(clip)], videoCover: coverOf(shot) })
    expect((await refusal('media.remove', { id: shot.id }))?.code).toBe('in_use')
    expect(world.core.services.media!.store.unusedOlderThan('9999-01-01T00:00:00.000Z').map((m) => m.id)).not.toContain(shot.id)
    await call('opportunities.saveDraft', { id: opp.id, draft: { text: 'A clip', attachments: [attach(clip)], videoCover: null } })
    expect(await refusal('media.remove', { id: shot.id })).toBeNull()
  })
})
