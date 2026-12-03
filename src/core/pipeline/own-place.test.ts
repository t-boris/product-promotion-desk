// Whose place a channel is: the one rule the reading of who follows and the Overview both ask.
import { afterEach, describe, expect, it } from 'vitest'
import type { SendingService } from '../services'
import { ownPlace, publishesOn } from './own-place'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => closeWorld(world))

const channel = () => world.core.repos.channel(world.channel.id)
const place = (platform: string, url: string): void => void world.core.db.prepare('UPDATE channels SET platform = ?, url = ? WHERE id = ?').run(platform, url, world.channel.id)
const account = (sql: string): void => void world.core.db.prepare(`UPDATE accounts SET ${sql} WHERE id = ?`).run(world.account.id)

async function sendPost(): Promise<void> {
  const { opportunity } = await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { title: null, text: 'A post of the owner about the moon in the eighth house.' } })
  await world.core.router.call('opportunities.approve', { id: opportunity.id })
  const action = await (world.core.services.sending as SendingService).send(opportunity.id)
  world.core.db.prepare("UPDATE send_actions SET state = 'confirmed' WHERE id = ?").run(action.id)
}

describe('ownPlace', () => {
  it('is the page a browser account is named as, and not a page named otherwise that the owner never published on', () => {
    world = makeWorld()
    place('instagram', 'https://www.instagram.com/Brand_Account/')
    expect(ownPlace(world.core, channel())).toBe(true)
    place('instagram', 'https://www.instagram.com/a_competitor/')
    expect(ownPlace(world.core, channel())).toBe(false)
    // An account with no name of its own, on somebody's public Page.
    account('identity = NULL')
    place('facebook', 'https://www.facebook.com/MiamiNewTimes')
    expect(ownPlace(world.core, channel())).toBe(false)
  })

  it('is a page the owner published a post on, whenever that was; a reply there proves nothing', async () => {
    world = makeWorld()
    // A reply that was sent and confirmed, before the channel is looked at as a page.
    const reply = await world.readyReply()
    await (world.core.services.sending as SendingService).send(reply.id)
    world.core.db.prepare("UPDATE send_actions SET state = 'confirmed'").run()
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM send_actions').get()).toEqual({ n: 1 })
    account('identity = NULL')
    place('facebook', 'https://www.facebook.com/vivaa.llc')
    expect(publishesOn(world.core, channel())).toBe(false)
    expect(ownPlace(world.core, channel())).toBe(false)
    await sendPost()
    world.clock.advance(400 * 24 * 3_600_000)
    expect(publishesOn(world.core, channel())).toBe(true)
    expect(ownPlace(world.core, channel())).toBe(true)
  })

  it('is the place an API key names, whatever the address says', () => {
    world = makeWorld()
    account("access = 'api', identity = NULL")
    place('linkedin', 'https://www.linkedin.com/company/123/')
    expect(ownPlace(world.core, channel())).toBe(true)
  })

  it('is never a community, even one the owner posts in, nor a channel whose account is gone', async () => {
    world = makeWorld()
    place('reddit', 'https://www.reddit.com/r/astrology')
    await sendPost()
    expect(ownPlace(world.core, channel())).toBe(false)
    account("access = 'api'")
    expect(ownPlace(world.core, channel())).toBe(false)
    expect(ownPlace(world.core, { ...channel(), platform: 'instagram', accountId: 'gone' })).toBe(false)
  })

  it('is what the Overview says of each channel', async () => {
    world = makeWorld()
    place('instagram', 'https://www.instagram.com/brand_account/')
    const watched = world.addChannel({ target: 'r/astrology' })
    world.core.db.prepare("UPDATE channels SET platform = 'reddit' WHERE id = ?").run(watched.id)
    const view = await world.core.router.call('overview.get', { productId: world.product.id, days: 7 })
    expect(view.channels.map((c) => [c.channelId, c.own])).toEqual(expect.arrayContaining([[world.channel.id, true], [watched.id, false]]))
  })
})
