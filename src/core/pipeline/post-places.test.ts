// The place of a published post (feature default-location-on-published-posts-miami-fl): which place a send carries, resolved when it is sent, and
// the Facebook place the Instagram and Facebook APIs take for it (DEC-004), found once and kept, or given by the owner.

import { afterEach, describe, expect, it } from 'vitest'
import type { Channel } from '../../shared/types'
import type { ConnectorContext, PublishOutcome, PublishRequest, SendTicket } from '../ports'
import { FakeConnector } from '../testing/fake-connector'
import { SendGate } from './gate'
import { PLACE_LOST, PLACE_RETRY_MS, PostPlaces } from './post-places'
import type { SendingFlow } from './sending'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const call = (method: string, args?: unknown) => (world.core.router.call as (m: string, a?: unknown) => Promise<unknown>)(method, args)
const sending = (): SendingFlow => world.sending as SendingFlow

/** The outcome of a post that went out, with what the real connectors say about its place: put on when its id was given, and why not otherwise. */
function withPlace(outcome: PublishOutcome, place: PublishRequest['location']): PublishOutcome {
  if (!place || outcome.status === 'failed') return outcome
  const location = place.facebookId ? { attached: true, place: place.name } : { attached: false, place: place.name, reason: place.missing ?? 'no Facebook place is known for it.' }
  return { ...outcome, location } as PublishOutcome
}

/**
 * A Facebook Page connector of the test: works through an API, finds places as `answer` says (counting the questions), and says the place was put on
 * a post when it was given the id of one, as the real connectors do.
 */
function pageConnector(answer: (name: string) => { id: string; name: string } | { problem: string }) {
  const page = new FakeConnector({ id: 'page-api', platform: 'facebook' })
  const asked: string[] = []
  const publish = page.publish.bind(page)
  Object.assign(page, {
    api: { accountKind: 'Page', keyLabel: 'Page access token', steps: [] },
    findPlace: async (_ctx: ConnectorContext, name: string) => {
      asked.push(name)
      return answer(name)
    },
    publish: async (ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> => {
      const outcome = await publish(ctx, ticket, request)
      return withPlace(outcome, request.location)
    }
  })
  world.core.connectors.register(page)
  return { page, asked }
}

const pageChannel = (settings: Partial<Channel['settings']> = {}): Channel =>
  world.addChannel({ platform: 'facebook', connectorId: 'page-api', target: 'Vivaa', settings: { limits: { perHour: 10, perDay: 50 }, ...settings } })

async function sendPost(channel: Channel, text = 'We are open late tonight.') {
  const { opportunity } = (await call('publications.create', { channelId: channel.id, draft: { text } })) as { opportunity: { id: string } }
  await call('opportunities.approve', { id: opportunity.id })
  return { id: opportunity.id, approved: () => sending().send(opportunity.id) }
}

describe('which place a send carries (REQ-002, DEC-002, DEC-003)', () => {
  it('is Miami, Florida for a post on Facebook or Instagram when nothing is set, and nothing for a reply or another platform', async () => {
    world = makeWorld()
    const places = new PostPlaces(world.core)
    const facebook = world.addChannel({ platform: 'facebook' })
    const instagram = world.addChannel({ platform: 'instagram' })
    expect(places.forSend(facebook, 'post')).toEqual({ name: 'Miami, Florida', facebookId: null, missing: null })
    expect(places.forSend(instagram, 'post')?.name).toBe('Miami, Florida')
    expect(places.forSend(facebook, 'reply')).toBeNull()
    for (const platform of ['threads', 'reddit', 'fake']) expect(places.forSend(world.addChannel({ platform }), 'post'), platform).toBeNull()
  })

  it('gives a reply no place at the gate, even on Facebook', async () => {
    world = makeWorld()
    const facebook = world.addChannel({ platform: 'facebook' })
    const reply = await world.readyReply({ channel: facebook })
    const grant = await new SendGate(world.core, world.store).authorize({ opportunityId: reply.id, automatic: false })
    expect(grant.allowed && grant.request.location).toBeNull()
  })

  it('takes the place at the moment of sending: a change made after the approval counts, the channel’s over the product’s over Settings', async () => {
    world = makeWorld()
    const { page } = pageConnector((name) => ({ id: `id-${name}`, name }))
    const channel = pageChannel()
    const first = await sendPost(channel, 'First.')
    await call('app.settings.update', { postLocation: 'Austin, Texas' })
    await first.approved()
    expect(page.published[0]!.request.location?.name).toBe('Austin, Texas')

    const second = await sendPost(channel, 'Second.')
    await call('products.update', { id: world.product.id, location: 'Boston, Massachusetts' })
    await second.approved()
    expect(page.published[1]!.request.location?.name).toBe('Boston, Massachusetts')

    const third = await sendPost(channel, 'Third.')
    await call('channels.updateSettings', { channelId: channel.id, settings: { location: 'Paris, France' } })
    await third.approved()
    expect(page.published[2]!.request.location?.name).toBe('Paris, France')
  })
})

describe('the Facebook place of a send through the API (DEC-004)', () => {
  it('is found once, kept by its name, and put on every post with that place', async () => {
    world = makeWorld()
    const { page, asked } = pageConnector(() => ({ id: '108233792538196', name: 'Miami, Florida' }))
    const channel = pageChannel()
    const first = await (await sendPost(channel, 'One.')).approved()
    const second = await (await sendPost(channel, 'Two.')).approved()
    expect(asked).toEqual(['Miami, Florida'])
    expect(page.published.map((p) => p.request.location?.facebookId)).toEqual(['108233792538196', '108233792538196'])
    expect(first.location).toEqual({ attached: true, place: 'Miami, Florida' })
    expect(world.core.repos.action(second.id).location).toEqual({ attached: true, place: 'Miami, Florida' })
    expect((await call('places.list')) as unknown).toEqual([
      expect.objectContaining({ name: 'Miami, Florida', usedBy: ['Settings'], facebookId: '108233792538196', facebookName: 'Miami, Florida', source: 'search', problem: null })
    ])
  })

  it('publishes without a place when Meta refuses, marks the post with the reason, and asks again only a day later', async () => {
    world = makeWorld()
    const { page, asked } = pageConnector(() => ({ problem: 'Meta refused the search: the app needs the Page Public Metadata Access feature.' }))
    const channel = pageChannel()
    const action = await (await sendPost(channel, 'One.')).approved()
    expect(action.state).toBe('confirmed')
    expect(page.published[0]!.request.location).toEqual({ name: 'Miami, Florida', facebookId: null, missing: 'Meta refused the search: the app needs the Page Public Metadata Access feature.' })
    expect(action.location).toEqual({ attached: false, place: 'Miami, Florida', reason: 'Meta refused the search: the app needs the Page Public Metadata Access feature.' })

    await (await sendPost(channel, 'Two.')).approved()
    expect(asked).toHaveLength(1)
    world.clock.advance(PLACE_RETRY_MS + 60_000)
    await (await sendPost(channel, 'Three.')).approved()
    expect(asked).toHaveLength(2)
  })

  it('never stops a send when asking fails, and says why nothing is known', async () => {
    world = makeWorld()
    pageConnector(() => {
      throw new Error('network down')
    })
    const action = await (await sendPost(pageChannel())).approved()
    expect(action.state).toBe('confirmed')
    expect(action.location).toEqual({ attached: false, place: 'Miami, Florida', reason: 'Facebook could not be asked (network down).' })
  })

  it('marks the place as not known when the API connector stops with an error', async () => {
    world = makeWorld()
    const { page } = pageConnector(() => ({ id: '108233792538196', name: 'Miami, Florida' }))
    page.publish = async () => {
      throw new Error('socket closed')
    }
    const action = await (await sendPost(pageChannel())).approved()
    expect(action.state).toBe('unknown')
    expect(action.location).toEqual({ attached: false, place: 'Miami, Florida', reason: PLACE_LOST })
  })

  it('never stops a send when what was found cannot be kept', async () => {
    world = makeWorld()
    const { page } = pageConnector(() => ({ id: '108233792538196', name: 'Miami, Florida' }))
    const channel = pageChannel()
    const post = await sendPost(channel)
    world.core.settings.updateApp = () => {
      throw new Error('disk full')
    }
    const action = await post.approved()
    expect(action.state).toBe('confirmed')
    expect(page.published[0]!.request.location).toMatchObject({ facebookId: null, missing: 'the place could not be looked up (disk full).' })
    expect(action.location).toEqual({ attached: false, place: 'Miami, Florida', reason: 'the place could not be looked up (disk full).' })
  })

  it('says so when no connector may ask Meta', async () => {
    world = makeWorld()
    const places = new PostPlaces(world.core)
    const place = await places.complete({ name: 'Miami, Florida', facebookId: null }, world.channel.id)
    expect(place).toEqual({ name: 'Miami, Florida', facebookId: null, missing: 'no channel sends through the Facebook or Instagram API with a key that may ask Facebook for places.' })
  })

  it('uses the place the owner gave by its page address, which a search never replaces, until the owner forgets it', async () => {
    world = makeWorld()
    const { asked } = pageConnector(() => ({ id: '999', name: 'Miami' }))
    pageChannel()
    const given = (await call('places.setLink', { name: 'Miami, Florida', link: 'https://www.facebook.com/pages/Miami-Florida/108233792538196' })) as { facebookId: string; source: string }
    expect(given).toMatchObject({ facebookId: '108233792538196', source: 'owner' })
    expect(await call('places.find', { name: 'Miami, Florida' })).toMatchObject({ facebookId: '108233792538196', source: 'owner' })
    expect(asked).toEqual([])
    const place = await new PostPlaces(world.core).complete({ name: 'miami florida', facebookId: null }, world.channel.id)
    expect(place.facebookId).toBe('108233792538196')

    await expect(call('places.setLink', { name: 'Miami, Florida', link: 'https://www.facebook.com/MiamiFlorida' })).rejects.toThrow(/no number of a Facebook page/)
    // Only a place in use is looked up or given, and a name is at most 120 characters.
    await expect(call('places.find', { name: 'Paris, France' })).rejects.toThrow(/not used by Settings, a product or a channel/)
    await expect(call('places.setLink', { name: 'Paris, France', link: '108' })).rejects.toThrow(/not used by Settings, a product or a channel/)
    await expect(call('places.find', { name: 'x'.repeat(121) })).rejects.toThrow(/Name the place/)
    expect(await call('places.setLink', { name: 'Miami, Florida', link: '' })).toMatchObject({ facebookId: null, source: null })
    expect(await call('places.find', { name: 'Miami, Florida' })).toMatchObject({ facebookId: '999', source: 'search' })
  })

  it('lists every place in use with who uses it: Settings, a product, an Instagram or Facebook channel', async () => {
    world = makeWorld()
    await call('products.update', { id: world.product.id, location: 'Boston, Massachusetts' })
    world.addChannel({ platform: 'instagram', target: '@vivaa', settings: { location: 'miami,  florida' } })
    world.addChannel({ platform: 'threads', target: '@vivaa.threads', settings: { location: 'Paris, France' } })
    const list = (await call('places.list')) as { name: string; usedBy: string[] }[]
    expect(list.map((p) => [p.name, p.usedBy])).toEqual([
      ['Miami, Florida', ['Settings', '@vivaa']],
      ['Boston, Massachusetts', ['Natal Mystic']]
    ])
  })
})

describe('the place in the settings, a product and a channel (DEC-005)', () => {
  it('refuses an empty or a too long place in Settings, and keeps it cleaned', async () => {
    world = makeWorld()
    await expect(call('app.settings.update', { postLocation: '   ' })).rejects.toThrow(/Write the place posts are published with/)
    await expect(call('app.settings.update', { postLocation: 'x'.repeat(121) })).rejects.toThrow(/120/)
    await expect(call('app.settings.update', { postPlaces: {} })).rejects.toThrow()
    await call('app.settings.update', { postLocation: '  Austin,   Texas ' })
    expect(world.core.settings.app().postLocation).toBe('Austin, Texas')
  })

  it('keeps a product’s and a channel’s own place, and empty means none of its own', async () => {
    world = makeWorld()
    expect(((await call('products.update', { id: world.product.id, location: ' Boston,  Massachusetts ' })) as { location: string }).location).toBe('Boston, Massachusetts')
    expect(((await call('products.update', { id: world.product.id, location: '' })) as { location: string | null }).location).toBeNull()
    await expect(call('products.update', { id: world.product.id, location: 'x'.repeat(121) })).rejects.toThrow(/120/)
    const channel = world.addChannel({ platform: 'instagram' })
    const saved = (await call('channels.updateSettings', { channelId: channel.id, settings: { location: 'Paris, France' } })) as Channel
    expect(saved.settings.location).toBe('Paris, France')
    await expect(call('channels.updateSettings', { channelId: channel.id, settings: { location: 'x'.repeat(121) } })).rejects.toThrow(/120/)
  })
})
