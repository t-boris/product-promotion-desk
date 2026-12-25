// DEC-044: the product's site ends a NEW post of the owner's where a link goes in the text or points to the profile (Facebook, Threads, X, LinkedIn,
// Telegram, and Instagram, whose caption then ends with "Link in bio"). It is written into the first draft only, so what is approved is what is
// sent, and a link the owner takes out stays out. A platform with a link field of its own (Reddit), a reply and a product that keeps the switch off
// get nothing.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderForPlatform, siteLinkFor, taggedLink } from '../../shared/post-format'
import { channelDisplayName } from '../../shared/channel-name'
import { adaptInstruction } from './post-groups'
import type { Channel, Draft } from '../../shared/types'
import type { DraftHelp } from './draft-help'
import { PostGroupsFlow } from './post-groups'
import { PublicationsFlow } from './publications'
import { fakeConnector } from './scheduler-fakes'
import type { ReviewFlow } from './review'
import type { SendingFlow } from './sending'
import { closeWorld, makeWorld, type World } from './test-fixture'

const SITE = 'https://natalmystic.com'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const call = (method: string, args: unknown) => (world.core.router.call as (m: string, a: unknown) => Promise<never>)(method, args)
const latest = (oppId: string): Draft => world.core.repos.latestDraft(oppId) as Draft

/** The world's own channel on `platform`, and the product's switch as given (the fixture keeps it off). */
function on(platform: string, switchOn = true): void {
  world.core.db.prepare('UPDATE channels SET platform = ? WHERE id = ?').run(platform, world.channel.id)
  world.core.db.prepare('UPDATE products SET add_site_link = ? WHERE id = ?').run(switchOn ? 1 : 0, world.product.id)
}

async function write(draft: Record<string, unknown> = {}): Promise<string> {
  const made = (await call('publications.create', { channelId: world.channel.id, draft: { text: 'A short post about transits.', markup: 'legacy', ...draft } })) as { opportunity: { id: string } }
  return made.opportunity.id
}

describe('the site at the end of a new post', () => {
  it.each(['facebook', 'threads', 'x', 'linkedin', 'telegram'])('%s: the first draft holds the site, and the post ends with it', async (platform) => {
    world = makeWorld()
    on(platform)
    const draft = latest(await write())
    expect(draft.link).toBe(SITE)
    expect(renderForPlatform(draft, platform).text).toBe(`A short post about transits.\n\n${SITE}`)
  })

  it('instagram: the draft holds the site, and the caption sent ends with "Link in bio", never with the address', async () => {
    world = makeWorld()
    on('instagram')
    const draft = latest(await write())
    expect(draft.link).toBe(SITE)
    const rendered = renderForPlatform(draft, 'instagram')
    expect(rendered.text).toBe('A short post about transits.\n\nLink in bio')
    expect(rendered.text).not.toContain('natalmystic')
    expect(rendered.link).toBeNull()
  })

  it('a quick post of the composer gets it too, and keeps it when the owner saves the post again', async () => {
    world = makeWorld()
    on('threads')
    const item = (await call('media.add', { productId: world.product.id, name: 'q.png', base64: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16), Buffer.from('q')]).toString('base64'), origin: 'card' })) as { id: string; name: string; path: string }
    const attachments = [{ name: item.name, path: item.path, mime: '', sha256: '', mediaId: item.id }]
    const id = await write({ postType: 'quick', text: 'Launch day', attachments })
    expect(latest(id).link).toBe(SITE)
    await call('opportunities.saveDraft', { id, draft: { text: 'Launch day, again', markup: 'legacy', link: latest(id).link, postType: 'quick', attachments } })
    expect(latest(id)).toMatchObject({ text: 'Launch day, again', link: SITE })
  })

  it('leaves a link the owner wrote', async () => {
    world = makeWorld()
    on('facebook')
    expect(latest(await write({ link: 'https://example.org/launch' })).link).toBe('https://example.org/launch')
  })

  it('does nothing while the product keeps the switch off, and with no site to put', async () => {
    world = makeWorld()
    on('facebook', false)
    expect(latest(await write()).link).toBeNull()
    on('facebook', true)
    world.core.db.prepare('UPDATE products SET website_url = NULL WHERE id = ?').run(world.product.id)
    expect(latest(await write()).link).toBeNull()
  })

  it('never puts it into a platform\'s link field: a Reddit post stays the kind of post it was written as', async () => {
    world = makeWorld()
    on('reddit')
    expect(latest(await write({ title: 'A title', markup: 'markdown' })).link).toBeNull()
  })

  it('writes it into the first draft only: the owner takes it out and it stays out', async () => {
    world = makeWorld()
    on('facebook')
    const id = await write()
    expect(latest(id).link).toBe(SITE)
    await call('opportunities.saveDraft', { id, draft: { text: 'A short post about transits.', markup: 'legacy', link: null } })
    expect(latest(id).link).toBeNull()
  })

  it('never ends a reply with it', async () => {
    world = makeWorld()
    on('facebook')
    const opp = await world.readyReply()
    expect(latest(opp.id).link).toBeNull()
  })

  it('is on for a product that is created, and the switch is one call', async () => {
    world = makeWorld()
    expect(world.core.repos.product(world.product.id).addSiteLink).toBe(false) // the fixture's own product is pinned off
    const created = (await call('products.create', { name: 'Another', websiteUrl: 'https://another.example/' })) as { id: string; addSiteLink: boolean }
    expect(created.addSiteLink).toBe(true)
    const off = (await call('products.update', { id: created.id, addSiteLink: false })) as { addSiteLink: boolean; websiteUrl: string | null; name: string }
    expect(off).toMatchObject({ addSiteLink: false, websiteUrl: 'https://another.example/', name: 'Another' })
    expect(((await call('products.update', { id: created.id, addSiteLink: true })) as { addSiteLink: boolean }).addSiteLink).toBe(true)
    await expect(call('products.update', { id: created.id, addSiteLink: 'yes' })).rejects.toMatchObject({ code: 'invalid_input' })
  })
})

describe('a post for several channels', () => {
  function group(platforms: string[]) {
    world = makeWorld()
    world.core.db.prepare('UPDATE products SET add_site_link = 1 WHERE id = ?').run(world.product.id)
    const channels: Channel[] = [world.channel]
    for (let i = 1; i < platforms.length; i += 1) {
      const account = world.addAccount({ label: `Login ${i}`, identity: `login_${i}` })
      channels.push(world.addChannel({ accountId: account.id, target: `target-${i}` }))
    }
    channels.forEach((c, i) => world.core.db.prepare('UPDATE channels SET platform = ? WHERE id = ?').run(platforms[i], c.id))
    const help = { refine: async (args: { form: { text: string } }) => ({ text: `${args.form.text} (adapted)` }) } as unknown as DraftHelp
    const flow = new PostGroupsFlow(world.core, world.store, { review: world.core.services.pipeline as unknown as ReviewFlow, sending: world.core.services.sending as unknown as SendingFlow, help, publications: new PublicationsFlow(world.core, world.store) }, { sleep: async () => undefined })
    return { channels, flow }
  }
  const MASTER = { title: null, text: 'A short post about transits.', markup: 'legacy' as const }

  it('gives each version the site where its platform takes it, and a Reddit version none; none of them counts as changed by hand', async () => {
    const { channels, flow } = group(['reddit', 'x', 'linkedin'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    const byPlatform = Object.fromEntries(card.versions.map((v) => [world.store.requireChannel(v.card.opportunity.channelId).platform, v]))
    expect((byPlatform.reddit!.card.draft as Draft).link).toBeNull()
    expect((byPlatform.x!.card.draft as Draft).link).toBe(SITE)
    expect((byPlatform.linkedin!.card.draft as Draft).link).toBe(SITE)
    expect(card.versions.map((v) => v.edited)).toEqual([false, false, false])

    const quickGroup = group(['threads', 'instagram'])
    const qCard = await quickGroup.flow.create(world.product.id, quickGroup.channels.map((c) => c.id), { ...MASTER })
    const qBy = Object.fromEntries(qCard.versions.map((v) => [world.store.requireChannel(v.card.opportunity.channelId).platform, v]))
    expect((qBy.threads!.card.draft as Draft).link).toBe(SITE)
    expect((qBy.instagram!.card.draft as Draft).link).toBe(SITE)
    expect(qCard.versions.map((v) => v.edited)).toEqual([false, false])
  })

  /** The product's switch for the tags on, as the owner's Vivaa has it. */
  const tagged = () => world.core.db.prepare('UPDATE products SET tag_site_link = 1 WHERE id = ?').run(world.product.id)
  /** The link the core writes for the channel, read from the channel as it is now (the fixture's objects keep the platform they were made with). */
  const ownLink = (c: Channel) => {
    const now = world.store.requireChannel(c.id)
    return siteLinkFor(now.platform, world.core.repos.product(world.product.id), now.target) as string
  }
  const platformOf = (oppId: string) => world.store.requireChannel(world.store.requireOpportunity(oppId).channelId).platform

  it('gives each version the site tagged for its own channel, even when the post comes with the first channel\'s (the form before 0.129.1)', async () => {
    const { flow } = group(['facebook', 'threads', 'instagram'])
    tagged()
    const channels = world.core.repos.listChannels().filter((c) => c.productId === world.product.id)
    const facebook = channels.find((c) => c.platform === 'facebook') as Channel
    // The owner's post of 2026-12-03: every version was given Facebook's address, so a visit from Threads was counted as one from Facebook.
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, link: ownLink(facebook) })
    expect(card.group.master.link).toBeNull()
    for (const v of card.versions) {
      const channel = world.store.requireChannel(v.card.opportunity.channelId)
      expect((v.card.draft as Draft).link, channel.platform).toBe(ownLink(channel))
      expect(v.edited, channel.platform).toBe(false)
    }
    expect(new Set(card.versions.map((v) => (v.card.draft as Draft).link)).size).toBe(3)
    // The 0.129.0 form tagged it with the channel's display name: that one is the application's too.
    const shown = taggedLink(SITE, 'facebook', channelDisplayName(facebook))
    expect((await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, link: shown })).group.master.link).toBeNull()
    // A link the owner wrote is every version's, as before: one to another page, and one to the site with tags of the owner's own, with the switch on or off.
    const OWNER = 'https://natalmystic.com/?utm_source=newsletter&utm_campaign=spring'
    for (const link of ['https://natalmystic.com/guide', OWNER]) {
      const own = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, link })
      expect(own.versions.map((v) => (v.card.draft as Draft).link), link).toEqual([link, link, link])
    }
    world.core.db.prepare('UPDATE products SET add_site_link = 0 WHERE id = ?').run(world.product.id)
    expect((await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, link: OWNER })).versions.map((v) => (v.card.draft as Draft).link)).toEqual([OWNER, OWNER, OWNER])
  })

  it('gives a post that goes on from Instagram (whose own address carries no tags) each channel its own', async () => {
    const { channels, flow } = group(['instagram', 'threads', 'facebook'])
    tagged()
    const item = (await call('media.add', { productId: world.product.id, name: 'q.png', base64: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16), Buffer.from('i')]).toString('base64'), origin: 'card' })) as { id: string; name: string; path: string }
    const first = await write({ postType: 'quick', attachments: [{ name: item.name, path: item.path, mime: '', sha256: '', mediaId: item.id }] })
    expect(latest(first).link).toBe(SITE)
    const card = await flow.extend(first, [channels[1]!.id, channels[2]!.id])
    expect(card.group.master.link).toBeNull()
    for (const v of card.versions) expect((v.card.draft as Draft).link, platformOf(v.card.opportunity.id)).toBe(ownLink(world.store.requireChannel(v.card.opportunity.channelId)))
    // "Also post to…" asks for its rows with the Instagram draft: each other row is judged with its own channel's address.
    for (const row of flow.channels(world.product.id, { text: 'Hi', link: SITE }, [], channels[0]!.id)) expect(row.link, row.platform).toBe(ownLink(world.store.requireChannel(row.channelId)))
    // An address the owner gave without the switch is theirs, also when it is the site's own.
    world.core.db.prepare('UPDATE products SET add_site_link = 0 WHERE id = ?').run(world.product.id)
    expect(flow.channels(world.product.id, { text: 'Hi', link: SITE }, [], channels[0]!.id).map((r) => r.link)).toEqual([SITE, SITE, SITE])
  })

  it('gives a post that goes to more channels each its own, and keeps the first one\'s', async () => {
    const { channels, flow } = group(['x', 'linkedin'])
    tagged()
    const first = await write()
    expect(latest(first).link).toBe(ownLink(world.channel))
    const card = await flow.extend(first, [channels[1]!.id])
    expect(card.group.master.link).toBeNull()
    for (const v of card.versions) expect((v.card.draft as Draft).link, platformOf(v.card.opportunity.id)).toBe(ownLink(world.store.requireChannel(v.card.opportunity.channelId)))
    expect(card.versions.map((v) => v.edited)).toEqual([false, false])
  })

  it('answers each channel with its own link and its own account, and judges it with that link', async () => {
    const { channels, flow } = group(['facebook', 'threads', 'instagram'])
    tagged()
    const item = (await call('media.add', { productId: world.product.id, name: 'q.jpg', base64: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16), Buffer.from('q')]).toString('base64'), origin: 'card' })) as { id: string; name: string; path: string }
    const attachments = [{ name: item.name, path: item.path, mime: 'image/jpeg', sha256: 'x', mediaId: item.id }]
    // Threads and Instagram take a picture through their API and a place for files (as Vivaa's do), so their rows fit and say what they say of the post.
    world.core.connectors.register(fakeConnector({ id: 'meta-api', api: { accountKind: 'account', keyLabel: 'Access token', steps: [] } as never }))
    for (const channel of channels.slice(1)) world.core.db.prepare("UPDATE channels SET connector_id = 'meta-api' WHERE id = ?").run(channel.id)
    world.core.services.publicFiles = { ...world.core.services.publicFiles, ready: () => true } as never
    const rows = flow.channels(world.product.id, { text: 'We are open! https://natalmystic.com/', postType: 'quick', attachments }, [channels[0]!.id])
    for (const channel of channels) {
      const row = rows.find((r) => r.channelId === channel.id)
      expect(row?.link, channel.platform).toBe(ownLink(channel))
      expect(row?.accountName, channel.platform).toBe(world.core.repos.account(channel.accountId).identity)
    }
    // Instagram's row says the address in the caption will not open; the length is counted with the channel's own link.
    expect(rows.find((r) => r.platform === 'instagram')?.reason).toBe('Instagram does not make an address in a caption clickable: put the link in the profile.')
    expect(rows.find((r) => r.platform === 'threads')?.reason).toBe(`${renderForPlatform({ title: null, text: 'We are open! https://natalmystic.com/', link: ownLink(channels[1]!), attachments, markup: 'legacy', postType: 'quick' }, 'threads').text.length} of 500 characters.`)
    // A link the owner wrote is the link of every row; the draft "Also post to…" asks with (Facebook's own address) is Facebook's only.
    expect(flow.channels(world.product.id, { text: 'Hi', link: 'https://natalmystic.com/guide' }).map((r) => r.link)).toEqual(['https://natalmystic.com/guide', 'https://natalmystic.com/guide', 'https://natalmystic.com/guide'])
    for (const row of flow.channels(world.product.id, { text: 'Hi', link: ownLink(channels[0]!) })) expect(row.link, row.platform).toBe(ownLink(world.store.requireChannel(row.channelId)))
    // An account with no name of its own is named by its label; a paused channel says it is paused, before anything about the address.
    world.core.db.prepare('UPDATE accounts SET identity = NULL WHERE id = ?').run(channels[1]!.accountId)
    world.core.db.prepare("UPDATE channels SET status = 'paused' WHERE id = ?").run(channels[2]!.id)
    const again = flow.channels(world.product.id, { text: 'We are open! https://natalmystic.com/', postType: 'quick', attachments })
    expect(again.find((r) => r.platform === 'threads')?.accountName).toBe(world.core.repos.account(channels[1]!.accountId).label)
    expect(again.find((r) => r.platform === 'instagram')?.reason).toBe('The channel is paused.')
  })

  it('gives a version still being written its own link at start, and leaves an approved one and one with its own link alone', async () => {
    const { channels, flow } = group(['facebook', 'threads', 'instagram'])
    tagged()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    const byPlatform = Object.fromEntries(card.versions.map((v) => [platformOf(v.card.opportunity.id), v.card.opportunity.id]))
    const [facebookLink, threadsLink] = [ownLink(channels[0]!), ownLink(channels[1]!)]
    const review = world.core.services.pipeline as unknown as ReviewFlow
    // As 0.129.0 left them: Threads carries Facebook's link and waits; Facebook carries Threads' and is approved.
    await review.saveDraft(byPlatform.threads!, { text: 'Edited by the owner.', link: facebookLink }, { author: 'user' })
    await review.saveDraft(byPlatform.facebook!, { text: 'Approved as it is.', link: threadsLink }, { author: 'user' })
    await review.approve(byPlatform.facebook!)
    const approved = latest(byPlatform.facebook!).id
    const instagram = latest(byPlatform.instagram!).id
    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(1)
    expect(latest(byPlatform.threads!)).toMatchObject({ text: 'Edited by the owner.', link: threadsLink, author: 'user' })
    expect(latest(byPlatform.facebook!)).toMatchObject({ id: approved, link: threadsLink })
    expect(latest(byPlatform.instagram!).id).toBe(instagram)
    // At the next start: nothing left to do.
    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(0)
  })

  it('at start, clears a group\'s shared link that was one channel\'s, keeps what the version holds besides its link, and touches nothing else', async () => {
    const { channels, flow } = group(['facebook', 'threads', 'instagram'])
    tagged()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    const byPlatform = Object.fromEntries(card.versions.map((v) => [platformOf(v.card.opportunity.id), v.card.opportunity.id]))
    const facebookLink = taggedLink(SITE, 'facebook', channelDisplayName(world.store.requireChannel(channels[0]!.id)))
    // As the owner's group of 2026-12-03 was stored: the shared link is Facebook's (the form's), and every version carries it.
    const stored = world.core.db.prepare('SELECT master_json FROM post_groups WHERE id = ?').get(card.group.id) as { master_json: string }
    world.core.db.prepare('UPDATE post_groups SET master_json = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(stored.master_json), link: facebookLink }), card.group.id)
    const review = world.core.services.pipeline as unknown as ReviewFlow
    // Threads, with its topic, failed to send and waits; Instagram went out (approved here): it is not changed, and it is not "edited by you".
    await review.saveDraft(byPlatform.threads!, { ...MASTER, link: facebookLink, topicTag: 'Events' }, { author: 'user' })
    const FAILED = 'Sending failed: Threads was still preparing the post after five minutes. Nothing was published; send it again. Review it before trying again.'
    world.core.db.prepare('UPDATE opportunities SET reason = ? WHERE id = ?').run(FAILED, byPlatform.threads)
    await review.saveDraft(byPlatform.instagram!, { ...MASTER, link: facebookLink }, { author: 'user' })
    await review.approve(byPlatform.instagram!)
    const instagram = latest(byPlatform.instagram!).id
    // A post of one channel and one with the owner's own tracking link are not versions the application gave the wrong link: they stay.
    const single = await write({ link: facebookLink })
    const OWNER = 'https://natalmystic.com/?utm_source=newsletter&utm_campaign=spring'
    await review.saveDraft(byPlatform.facebook!, { ...MASTER, link: OWNER }, { author: 'user' })
    // A group left behind by a product that is gone does not stop the repair.
    world.core.db.prepare('INSERT INTO post_groups (id, product_id, master_json, created_at) VALUES (?, ?, ?, ?)').run('orphan', 'gone', JSON.stringify({ ...MASTER, link: facebookLink }), '2026-12-03T00:00:00.000Z')

    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(1)
    const fixed = flow.get(card.group.id)
    expect(fixed.group.master.link).toBeNull()
    expect(latest(byPlatform.threads!)).toMatchObject({ link: ownLink(channels[1]!), topicTag: 'Events', text: MASTER.text })
    // Why it failed is still said: only the address changed.
    expect(world.store.requireOpportunity(byPlatform.threads!).reason).toBe(FAILED)
    expect(latest(byPlatform.instagram!)).toMatchObject({ id: instagram, link: facebookLink })
    expect(latest(byPlatform.facebook!).link).toBe(OWNER)
    expect(latest(single).link).toBe(facebookLink)
    // An address the application wrote is no change of the owner's, whichever channel's it is; the owner's own link is.
    const edited = Object.fromEntries(fixed.versions.map((v) => [platformOf(v.card.opportunity.id), v.edited]))
    expect(edited).toEqual({ facebook: true, threads: false, instagram: false })
  })

  it('at start, knows the address the 0.129.0 form wrote by a channel\'s own name, and leaves every link the owner gave', async () => {
    const { channels, flow } = group(['facebook', 'threads'])
    tagged()
    // As the owner's Facebook Vivaa: a name of its own, so the form's address (by that name) is not the core's (by the target).
    world.core.db.prepare('UPDATE channels SET name = ?, target = ? WHERE id = ?').run('Facebook Vivaa', 'facebook.com-1463573286846963', channels[0]!.id)
    const facebook = world.store.requireChannel(channels[0]!.id)
    const byName = taggedLink(SITE, 'facebook', channelDisplayName(facebook))
    expect(byName).toContain('utm_campaign=facebook-vivaa')
    expect(byName).not.toBe(ownLink(facebook))
    const review = world.core.services.pipeline as unknown as ReviewFlow
    const OWNER = 'https://natalmystic.com/?utm_source=newsletter&utm_campaign=spring'
    /** A group whose shared link and whose Threads version hold `link`; the Threads version. */
    const made = async (link: string | null, threadsLink: string | null): Promise<{ id: string; threads: string }> => {
      const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, ...(link ? { link } : {}) })
      const threads = card.versions.find((v) => platformOf(v.card.opportunity.id) === 'threads')!.card.opportunity.id
      if (link === null) await review.saveDraft(threads, { ...MASTER, link: threadsLink }, { author: 'user' })
      return { id: card.group.id, threads }
    }
    const nameForm = await made(null, byName)
    const targetForm = await made(null, ownLink(facebook))
    // With the tags on, the plain address is not one channel's: a version the owner set to it keeps it.
    const plain = await made(null, `${SITE}/`)
    const owners = await made(OWNER, null)
    const guide = await made('https://natalmystic.com/guide', null)
    // A post of one channel (Facebook) that holds Threads' address is not a version of a group: it stays.
    const single = await write({ link: ownLink(channels[1]!) })

    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(2)
    expect(latest(nameForm.threads).link).toBe(ownLink(channels[1]!))
    expect(latest(targetForm.threads).link).toBe(ownLink(channels[1]!))
    expect(latest(plain.threads).link).toBe(`${SITE}/`)
    expect(latest(single).link).toBe(ownLink(channels[1]!))
    // The owner's own links, shared and on each version, are not touched, and nothing is called changed by hand.
    for (const [g, link] of [[owners, OWNER], [guide, 'https://natalmystic.com/guide']] as const) {
      const card = flow.get(g.id)
      expect(card.group.master.link, link).toBe(link)
      expect(card.versions.map((v) => (v.card.draft as Draft).link), link).toEqual([link, link])
      expect(card.versions.map((v) => v.edited), link).toEqual([false, false])
    }
  })

  it('at start, keeps the author of a version it gives its own link, leaves a put-off one as it is, and goes on past one it cannot save', async () => {
    const { channels, flow } = group(['facebook', 'threads'])
    tagged()
    const facebookLink = taggedLink(SITE, 'facebook', channelDisplayName(world.store.requireChannel(channels[0]!.id)))
    const review = world.core.services.pipeline as unknown as ReviewFlow
    /** The Threads version of a new group, saved with Facebook's address by `author`. */
    const threadsWith = async (author: 'user' | 'ai'): Promise<string> => {
      const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
      const id = card.versions.find((v) => platformOf(v.card.opportunity.id) === 'threads')!.card.opportunity.id
      await review.saveDraft(id, { ...MASTER, link: facebookLink }, { author })
      return id
    }
    // The AI wrote one (its adaptation), the owner the other.
    const byAi = await threadsWith('ai')
    const byOwner = await threadsWith('user')
    // A version the owner put off is theirs to come back to: it is not changed while put off.
    const putOff = await threadsWith('user')
    review.defer(putOff)
    // The first save the repair tries fails (its picture is gone, say): the other is still given its own.
    const save = vi.spyOn(review, 'saveDraft').mockRejectedValueOnce(new Error('The picture is not in the library any more.'))
    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(1)
    save.mockRestore()
    expect([latest(byAi).link, latest(byOwner).link].filter((link) => link === facebookLink)).toHaveLength(1)
    // At the next start the one that failed is given its own too, and each keeps who wrote it.
    expect(await flow.giveVersionsTheirOwnSiteLinks()).toBe(1)
    expect(latest(byAi)).toMatchObject({ link: ownLink(channels[1]!), author: 'ai' })
    expect(latest(byOwner)).toMatchObject({ link: ownLink(channels[1]!), author: 'user' })
    expect(world.store.requireOpportunity(putOff).state).toBe('deferred')
    expect(latest(putOff).link).toBe(facebookLink)
  })

  it('answers "Also post to…" through the API with each row\'s own link when it names the post\'s channel', async () => {
    const { channels } = group(['instagram', 'threads', 'facebook'])
    tagged()
    const rows = (await call('postGroups.channels', { productId: world.product.id, draft: { text: 'Hi', link: SITE }, from: channels[0]!.id })) as { channelId: string; link: string | null }[]
    for (const row of rows) expect(row.link).toBe(ownLink(world.store.requireChannel(row.channelId)))
    // Without the channel named, the plain address is the owner's link of every row.
    const unnamed = (await call('postGroups.channels', { productId: world.product.id, draft: { text: 'Hi', link: SITE } })) as { link: string | null }[]
    expect(unnamed.map((row) => row.link)).toEqual([SITE, SITE, SITE])
  })

  it('keeps a version without the site\'s address when the owner took it out and the AI adapts it; "Start over" gives it back', async () => {
    const { channels, flow } = group(['threads', 'facebook'])
    tagged()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    const threads = card.versions.find((v) => platformOf(v.card.opportunity.id) === 'threads')!.card.opportunity.id
    const review = world.core.services.pipeline as unknown as ReviewFlow
    await review.saveDraft(threads, { ...MASTER, link: null }, { author: 'user' })
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done'])
    expect(latest(threads).link).toBeNull()
    const facebook = card.versions.find((v) => v.card.opportunity.id !== threads)!.card.opportunity.id
    expect(latest(facebook).link).toBe(ownLink(channels[1]!))
    // "Start over" replaces the owner's changes: the words and the address both come back.
    await review.saveDraft(threads, { ...MASTER, text: 'My own words.', link: null }, { author: 'user' })
    const again = await flow.adapt(card.group.id, [threads], true)
    expect(again.results.map((r) => r.status)).toEqual(['done'])
    expect(latest(threads)).toMatchObject({ text: 'A short post about transits. (adapted)', link: ownLink(channels[0]!) })
  })

  it('calls the tags taken off a version\'s address a change of the owner\'s, also where another channel (Instagram) takes the plain address', async () => {
    const { channels, flow } = group(['x', 'linkedin', 'instagram'])
    tagged()
    const card = await flow.create(world.product.id, [channels[0]!.id, channels[1]!.id], { ...MASTER })
    const x = card.versions.find((v) => platformOf(v.card.opportunity.id) === 'x')!.card.opportunity.id
    const review = world.core.services.pipeline as unknown as ReviewFlow
    await review.saveDraft(x, { ...MASTER, link: SITE }, { author: 'user' })
    expect(flow.get(card.group.id).versions.map((v) => [platformOf(v.card.opportunity.id), v.edited])).toEqual([['x', true], ['linkedin', false]])
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.find((r) => r.opportunityId === x)?.status).toBe('skipped')
    expect(latest(x).link).toBe(SITE)
  })

  it('tells the AI the room the channel\'s own link takes when it adapts a version (the shared link is none)', async () => {
    const { channels, flow } = group(['threads', 'facebook'])
    tagged()
    const asked: string[] = []
    ;(flow as unknown as { help: DraftHelp }).help = { refine: async (args: { instruction: string; form: { text: string } }) => (asked.push(args.instruction), { text: `${args.form.text} (adapted)` }) } as unknown as DraftHelp
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    await flow.adapt(card.group.id, undefined, false)
    expect(asked).toContain(adaptInstruction('threads', ownLink(channels[0]!)))
    expect(asked[0]).toMatch(/because the link is added after the text/)
  })

  it('keeps the site when the AI adapts a version, and says nothing was changed by hand', async () => {
    const { channels, flow } = group(['threads', 'facebook'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done'])
    for (const v of out.card.versions) {
      expect(latest(v.card.opportunity.id)).toMatchObject({ text: 'A short post about transits. (adapted)', link: SITE })
      expect(v.edited).toBe(false)
    }
  })
})
