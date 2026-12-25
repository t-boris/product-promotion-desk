import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { FakeFacebook } from './fake-facebook'
import { FAKE_PAGE_TOKEN, PAGE_ID } from './fake-facebook'
import { closeWorld, connected, picture } from './facebook-fixture'

afterEach(closeWorld)

describe('the place of a post (DEC-004)', () => {
  const MIAMI = { id: '108000000000001', name: 'Miami, Florida', location: { city: 'Miami', state: 'FL', country: 'United States', latitude: 25.7743, longitude: -80.1937 } }
  const miami = { name: 'Miami, Florida', facebookId: MIAMI.id }
  const made = (w: { facebook: FakeFacebook }) => w.facebook.calls.filter((c) => c.method === 'POST')
  const reelFile = () => {
    const folder = mkdtempSync(join(tmpdir(), 'facebook-place-test-'))
    const path = join(folder, 'reel.mp4')
    writeFileSync(path, Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64)]))
    return { name: 'reel.mp4', path, mime: 'video/mp4', sha256: 'reel' }
  }

  it('is found by Pages Search: the Page of the same place that has a location, never a likeness or a Page without one, and only read', async () => {
    const w = await connected()
    w.facebook.places = [
      { id: '200', name: 'Miami Beach, Florida', location: { city: 'Miami Beach', latitude: 25.79, longitude: -80.13 } },
      // A Page with the place's name and no location is no place a post can have.
      { id: '300', name: 'Miami, Florida' },
      MIAMI
    ]
    const asked = w.facebook.calls.length
    expect(await w.connector.findPlace?.(w.ctx, 'miami,  florida')).toEqual({ id: MIAMI.id, name: 'Miami, Florida' })
    expect(w.facebook.calls.slice(asked)).toEqual([{ method: 'GET', path: 'pages/search', params: { q: 'miami,  florida', fields: 'id,name,location' }, files: [] }])
    expect(await w.connector.findPlace?.(w.ctx, 'Miami')).toEqual({ problem: 'Facebook has no place named "Miami".' })
    expect(await w.connector.findPlace?.(w.ctx, 'Kyiv, Ukraine')).toEqual({ problem: 'Facebook has no place named "Kyiv, Ukraine".' })
    expect(made(w).length).toBe(0)
    expect(await w.connector.findPlace?.({ ...w.ctx, apiKey: async () => null }, 'Miami, Florida')).toEqual({ problem: 'No Page access token is saved for this account, so Facebook was not asked.' })
  })

  it('says in Meta\'s own words why it could not be looked up, never with the token in them', async () => {
    const w = await connected()
    w.facebook.places = [MIAMI]
    w.facebook.searchRefusal = { code: 10, message: `(#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for ${FAKE_PAGE_TOKEN}` }
    expect(await w.connector.findPlace?.(w.ctx, 'Miami, Florida')).toEqual({
      problem: "Facebook refused to look the place up: (#10) This endpoint requires the 'Page Public Metadata Access' feature to be enabled for [token]."
    })
    w.facebook.token = 'EAAanotherTokenThatReplacedTheOldOne0123456789abcdefghijklmnopqrstuv'
    expect(await w.connector.findPlace?.(w.ctx, 'Miami, Florida')).toEqual({ problem: expect.stringMatching(/does not accept the Page access token/) })
  })

  it('goes with the request that publishes: the post with words or a link, the one photo, the post of several photos, a post Facebook keeps for its time', async () => {
    const w = await connected()
    expect(await w.send({ text: 'Full moon.', link: 'https://natalmystic.com', location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/feed`, params: { message: 'Full moon.\n\nhttps://natalmystic.com', link: 'https://natalmystic.com', place: MIAMI.id } })
    expect(w.facebook.posts[0]?.place).toBe(MIAMI.id)

    expect(await w.send({ text: 'Chart of the day.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/photos`, params: { caption: 'Chart of the day.', place: MIAMI.id }, files: ['source:a.jpg'] })
    expect(w.facebook.posts[0]?.place).toBe(MIAMI.id)

    let asked = made(w).length
    expect(await w.send({ text: 'Two charts.', attachments: [picture('a.jpg'), picture('b.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true } })
    // The photos are uploaded without it; the post that names them has it.
    expect(made(w).slice(asked).map((c) => [c.path, c.params.place])).toEqual([
      [`${PAGE_ID}/photos`, undefined],
      [`${PAGE_ID}/photos`, undefined],
      [`${PAGE_ID}/feed`, MIAMI.id]
    ])
    expect(w.facebook.posts[0]).toMatchObject({ photos: 2, place: MIAMI.id })

    const at = new Date(w.core.clock.now().getTime() + 3 * 3_600_000).toISOString()
    expect(await w.send({ text: 'Venus enters Capricorn.', publishAt: at, location: miami })).toMatchObject({ status: 'scheduled', location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).at(-1)?.params).toMatchObject({ published: 'false', place: MIAMI.id })
    expect(w.facebook.kept[0]?.place).toBe(MIAMI.id)

    // A post with no place asked has none, and its outcome says nothing of one.
    asked = made(w).length
    const plain = await w.send({ text: 'No place.' })
    expect(plain).not.toHaveProperty('location')
    expect(made(w).slice(asked).map((c) => c.params)).toEqual([{ message: 'No place.' }])
  })

  it('is not sent when its Facebook id is not known, and the outcome says why', async () => {
    const w = await connected()
    const unknown = await w.send({ text: 'A.', location: { name: 'Miami, Florida', facebookId: null, missing: 'Facebook refused to look the place up: (#10) Needs Page Public Metadata Access.' } })
    expect(unknown).toMatchObject({ status: 'confirmed', location: { attached: false, place: 'Miami, Florida', reason: 'Facebook refused to look the place up: (#10) Needs Page Public Metadata Access.' } })
    expect(made(w).at(-1)?.params).toEqual({ message: 'A.' })
    expect(await w.send({ text: 'B.', location: { name: 'Miami, Florida', facebookId: null } })).toMatchObject({ location: { attached: false, place: 'Miami, Florida', reason: 'no Facebook place is known for it.' } })
    expect(w.facebook.posts.map((p) => p.place)).toEqual([null, null])
  })

  it('is left off when Facebook refuses the post with it: the post goes once more without it, and Facebook\'s words say why; refused again, the post fails', async () => {
    const w = await connected()
    w.facebook.refusesPlace = { code: 100, message: '(#100) Param place must be a valid place tag ID' }
    let asked = made(w).length
    expect(await w.send({ text: 'A.', location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Facebook refused the post with this place: (#100) Param place must be a valid place tag ID.' }
    })
    expect(made(w).slice(asked).map((c) => c.params)).toEqual([{ message: 'A.', place: MIAMI.id }, { message: 'A.' }])
    expect(w.facebook.posts.map((p) => p.place)).toEqual([null])

    expect(await w.send({ text: 'B.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: false } })
    expect(w.facebook.posts).toHaveLength(2)

    // Refused without the place too: the post's own failure, and nothing more is asked.
    const orig = w.facebook.request.bind(w.facebook)
    w.facebook.request = async (req) => {
      if (req.method === 'POST' && req.form && req.form.place === undefined) w.facebook.failNext = { code: 200, message: '(#200) The user hasn\'t authorized the application to perform this action' }
      return orig(req)
    }
    asked = made(w).length
    const refused = await w.send({ text: 'C.', location: miami })
    expect(refused).toEqual({ status: 'failed', error: expect.stringMatching(/no permission for this.*Nothing was sent/) })
    expect(made(w).length).toBe(asked + 2)
    expect(w.facebook.posts).toHaveLength(2)
  })

  it('is never the reason for a second request after an answer that may follow a made post, a refused token or a request to wait', async () => {
    const w = await connected()
    let asked = made(w).length
    w.facebook.failNext = { status: 500, code: 2, message: 'An unexpected error has occurred. Please retry your request later.' }
    // The place went with the request: if Facebook made the post, the post has it.
    expect(await w.send({ text: 'A.', location: miami })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/error of its own/), location: { attached: true, place: 'Miami, Florida' } })
    expect(made(w).length).toBe(asked + 1)

    asked = made(w).length
    w.facebook.failNext = 'lost'
    expect(await w.send({ text: 'B.', location: miami })).toMatchObject({ status: 'unknown', location: { attached: true } })
    expect(made(w).length).toBe(asked + 1)
    expect(w.facebook.posts[0]).toMatchObject({ message: 'B.', place: MIAMI.id })

    asked = made(w).length
    w.facebook.failNext = { code: 4, message: '(#4) Application request limit reached' }
    expect(await w.send({ text: 'C.', location: miami })).toEqual({ status: 'failed', error: expect.stringMatching(/asks to wait/) })
    expect(made(w).length).toBe(asked + 1)
  })

  it('is not sent with a video, which says so, and goes on the last step of a Reel, once more without it when Facebook refuses it there', async () => {
    const w = await connected()
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    expect(await w.send({ text: 'A video.', attachments: [video], location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Facebook takes no place with a video through its API.' }
    })
    expect(made(w).at(-1)).toMatchObject({ path: `${PAGE_ID}/videos`, params: { description: 'A video.' } })
    expect(made(w).at(-1)?.params).not.toHaveProperty('place')

    const clip = reelFile()
    let asked = made(w).length
    expect(await w.send({ text: 'A Reel.', attachments: [clip], videoAs: 'reel', location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    const steps = made(w).slice(asked)
    expect(steps.map((c) => c.params.place)).toEqual([undefined, undefined, MIAMI.id])
    expect(steps.at(-1)?.params).toMatchObject({ upload_phase: 'finish', video_state: 'PUBLISHED', place: MIAMI.id })
    expect([...w.facebook.reels.values()].at(-1)?.place).toBe(MIAMI.id)

    w.facebook.refusesPlace = { code: 100, message: '(#100) Invalid place' }
    asked = made(w).length
    expect(await w.send({ text: 'Another Reel.', attachments: [clip], videoAs: 'reel', location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, reason: 'Facebook refused the post with this place: (#100) Invalid place.' }
    })
    expect(made(w).slice(asked).map((c) => [c.params.upload_phase ?? c.path, c.params.place])).toEqual([
      ['start', undefined],
      [expect.stringMatching(/^rupload\//), undefined],
      ['finish', MIAMI.id],
      ['finish', undefined]
    ])
    expect([...w.facebook.reels.values()].at(-1)).toMatchObject({ published: true, place: null })
  })

  it('never goes on a reply, whatever the request says', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const comment = w.facebook.comment(post.id, 'Does it need the birth time?', 'Ann Lee')
    const sent = await w.send({ kind: 'reply', parentExternalId: `fb:${comment.id}`, text: 'Yes, to the hour.', location: miami })
    expect(sent.status).toBe('confirmed')
    expect(sent).not.toHaveProperty('location')
    expect(made(w).at(-1)?.params).toEqual({ message: 'Yes, to the hour.' })
  })
})
