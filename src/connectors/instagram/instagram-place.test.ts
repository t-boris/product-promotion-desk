import { afterEach, describe, expect, it } from 'vitest'
import { closeWorld, connected, picture, video, made } from './instagram-fixture'

afterEach(closeWorld)

describe('the place of a post (DEC-004)', () => {
  const PLACE_ID = '108000000000001'
  const miami = { name: 'Miami, Florida', facebookId: PLACE_ID }

  it('cannot be looked up with an Instagram Login token, which talks to Instagram only; nothing is asked', async () => {
    const w = await connected()
    const asked = w.instagram.calls.length
    expect(await w.connector.findPlace?.(w.ctx, 'Miami, Florida')).toEqual({ problem: 'The access token of this account is an Instagram Login token, which talks to Instagram only and cannot look up Facebook places.' })
    expect(await w.connector.findPlace?.({ ...w.ctx, apiKey: async () => null }, 'Miami, Florida')).toEqual({ problem: 'No Instagram access token is saved for this account, so Facebook was not asked.' })
    expect(w.instagram.calls.length).toBe(asked)
  })

  it('goes on the container that is published: one picture, a reel, a carousel and not its items; a Story takes none and says so', async () => {
    const w = await connected()
    expect(await w.send({ text: 'A chart.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true, place: 'Miami, Florida' } })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ image_url: expect.any(String), caption: 'A chart.', location_id: PLACE_ID })
    expect(w.instagram.media[0]?.locationId).toBe(PLACE_ID)

    expect(await w.send({ text: 'A reel.', attachments: [video('a.mp4')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true } })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'REELS', location_id: PLACE_ID })
    expect(w.instagram.media[0]).toMatchObject({ kind: 'VIDEO', locationId: PLACE_ID })

    const before = w.instagram.containers.length
    expect(await w.send({ text: 'Two.', attachments: [picture('1.jpg'), video('2.mp4')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: true } })
    expect(w.instagram.containers.slice(before).map((c) => [c.body.media_type ?? 'IMAGE', c.body.location_id])).toEqual([
      ['IMAGE', undefined],
      ['VIDEO', undefined],
      ['CAROUSEL', PLACE_ID]
    ])
    expect(w.instagram.media[0]).toMatchObject({ kind: 'CAROUSEL_ALBUM', locationId: PLACE_ID })

    expect(await w.send({ attachments: [picture('sky.jpg')], postForm: 'story', location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Instagram takes no place on a Story through its API.' }
    })
    expect(w.instagram.containers.at(-1)?.body).toMatchObject({ media_type: 'STORIES' })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('location_id')

    // A post with no place asked has none, and its outcome says nothing of one.
    const plain = await w.send({ text: 'No place.', attachments: [picture('b.jpg')] })
    expect(plain).not.toHaveProperty('location')
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('location_id')
  })

  it('is not sent when its Facebook id is not known, and the outcome says why', async () => {
    const w = await connected()
    expect(await w.send({ text: 'A.', attachments: [picture('a.jpg')], location: { name: 'Miami, Florida', facebookId: null, missing: 'Facebook has no place named "Miami, Florida".' } })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Facebook has no place named "Miami, Florida".' }
    })
    expect(w.instagram.containers.at(-1)?.body).not.toHaveProperty('location_id')
    expect(await w.send({ text: 'B.', attachments: [picture('b.jpg')], location: { name: 'Miami, Florida', facebookId: null } })).toMatchObject({
      location: { attached: false, reason: 'no Facebook place is known for it.' }
    })
  })

  it('is left off when Instagram refuses the container with it: the same container is made once more without it, published once, and Instagram\'s words say why', async () => {
    const w = await connected()
    w.instagram.refusesLocation = { code: 100, message: 'Invalid parameter', userMessage: 'The location you tagged is not valid' }
    expect(await w.send({ text: 'A.', attachments: [picture('a.jpg')], location: miami })).toMatchObject({
      status: 'confirmed',
      location: { attached: false, place: 'Miami, Florida', reason: 'Instagram refused the post with this place: The location you tagged is not valid.' }
    })
    expect(made(w).filter((c) => c.path.endsWith('/media')).map((c) => c.params.location_id)).toEqual([PLACE_ID, undefined])
    expect(made(w).filter((c) => c.path.endsWith('/media_publish'))).toHaveLength(1)
    expect(w.instagram.media).toHaveLength(1)
    expect(w.instagram.media[0]).not.toHaveProperty('locationId')

    // In a carousel only the container that names the items is made again.
    const before = made(w).length
    expect(await w.send({ text: 'Two.', attachments: [picture('1.jpg'), picture('2.jpg')], location: miami })).toMatchObject({ status: 'confirmed', location: { attached: false } })
    expect(made(w).slice(before).map((c) => [c.path.split('/')[1], c.params.media_type ?? 'IMAGE', c.params.location_id])).toEqual([
      ['media', 'IMAGE', undefined],
      ['media', 'IMAGE', undefined],
      ['media', 'CAROUSEL', PLACE_ID],
      ['media', 'CAROUSEL', undefined],
      ['media_publish', 'IMAGE', undefined]
    ])
    expect(w.instagram.media).toHaveLength(2)
  })

  it('is never the reason for a second container after a refused token; a post refused without it too fails; a lost answer keeps it on the post', async () => {
    const w = await connected()
    // The token ends: the container is refused for that, not for the place, and is not made again.
    const kept = new Map(w.instagram.tokens)
    w.instagram.tokens.clear()
    expect(await w.send({ text: 'Ended.', attachments: [picture('e.jpg')], location: miami })).toEqual({ status: 'failed', error: expect.stringMatching(/does not accept the access token/) })
    expect(made(w).map((c) => c.params.location_id)).toEqual([PLACE_ID])
    for (const [token, times] of kept) w.instagram.tokens.set(token, times)
    w.instagram.calls.length = 0

    const orig = w.instagram.request.bind(w.instagram)
    w.instagram.request = async (req) => {
      const body = (req.json ?? {}) as Record<string, unknown>
      if (req.method === 'POST' && req.url.endsWith('/media') && body.location_id === undefined) w.instagram.failNext = { code: 10, message: 'Application does not have permission for this action' }
      return orig(req)
    }
    w.instagram.refusesLocation = { code: 100, message: 'Invalid parameter' }
    expect(await w.send({ text: 'A.', attachments: [picture('a.jpg')], location: miami })).toEqual({ status: 'failed', error: expect.stringMatching(/Instagram refused it: Application does not have permission.*Nothing was sent/) })
    expect(made(w).map((c) => c.params.location_id)).toEqual([PLACE_ID, undefined])
    w.instagram.request = orig
    w.instagram.refusesLocation = null

    // The place went with the container: a post whose publishing answer was lost has it, if Instagram made it.
    w.instagram.failNext = 'lost'
    expect(await w.send({ text: 'B.', attachments: [picture('b.jpg')], location: miami })).toMatchObject({ status: 'unknown', location: { attached: true, place: 'Miami, Florida' } })
    expect(w.instagram.media[0]).toMatchObject({ caption: 'B.', locationId: PLACE_ID })
  })

  it('never goes on a reply, whatever the request says', async () => {
    const w = await connected()
    const post = w.instagram.ownerPosts('What does a natal chart show?')
    const comment = w.instagram.comment(post.id, 'Does it need the birth time?', 'ann')
    const sent = await w.send({ kind: 'reply', parentExternalId: `ig:c:${comment.id}`, text: 'Yes, to the hour.', location: miami })
    expect(sent.status).toBe('confirmed')
    expect(sent).not.toHaveProperty('location')
    expect(made(w).at(-1)?.params).toEqual({ message: 'Yes, to the hour.' })
  })
})
