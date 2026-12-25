// DEC-032: one post for several channels. A group is a wrapper; every version is an ordinary post of one channel.

import { afterEach, describe, expect, it } from 'vitest'
import type { Draft, PostGroupCard } from '../../shared/types'
import { editedByHand } from './post-groups'
import { attach, call, MASTER, picture, published, seenOf, setup, world } from './post-groups-fixture'
import { chooseExecutor, flairProblem, sendWays } from './send-ways'
import { closeWorld, verifiedCapabilities } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

describe('making a post for several channels', () => {
  it('writes one ordinary post per channel, from the master, and nothing else', async () => {
    const { channels, flow } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    expect(card.versions).toHaveLength(3)
    expect(card.group.master.text).toBe(MASTER.text)
    const ids = new Set(card.versions.map((v) => v.card.opportunity.id))
    expect(ids.size).toBe(3)
    for (const [i, v] of card.versions.entries()) {
      expect(v.card.opportunity.kind).toBe('standalone')
      expect(v.card.opportunity.state).toBe('draft')
      expect(v.card.opportunity.groupId).toBe(card.group.id)
      expect(v.card.opportunity.channelId).toBe(channels[i]?.id)
      expect(v.card.draft?.text).toBe(MASTER.text)
      expect(v.card.draft?.author).toBe('user')
      expect(v.card.approval).toBeNull()
      expect(v.edited).toBe(false)
    }
    expect(published()).toBe(0)
  })

  it('needs two or more channels, of this product, each once, and refuses a channel that cannot publish', async () => {
    const { channels, flow } = setup()
    const product = world.product.id
    await expect(flow.create(product, [channels[0]!.id], MASTER)).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(flow.create(product, [channels[0]!.id, channels[0]!.id], MASTER)).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(flow.create(product, [channels[0]!.id, channels[1]!.id], { title: '', text: '' })).rejects.toMatchObject({ code: 'invalid_input' })
    const other = world.addProduct('Another')
    const foreign = world.addChannel({ productId: other.id, accountId: world.addAccount({ productId: other.id }).id, target: 'x' })
    await expect(flow.create(product, [channels[0]!.id, foreign.id], MASTER)).rejects.toMatchObject({ code: 'invalid_input' })
    const noPost = world.addChannel({
      accountId: world.addAccount({ label: 'No posting' }).id,
      target: 'closed',
      capabilities: verifiedCapabilities().map((c) => (c.key === 'publish_post' ? { ...c, status: 'unavailable' as const } : c))
    })
    await expect(flow.create(product, [channels[0]!.id, noPost.id], MASTER)).rejects.toMatchObject({ code: 'channel_cannot_publish' })
    // nothing was left half-made
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM post_groups').get()).toMatchObject({ n: 0 })
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toMatchObject({ n: 0 })
  })

  it('leaves nothing half-made when a version cannot be written', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const real = world.store.insertDraft.bind(world.store)
    let calls = 0
    world.store.insertDraft = (...args: Parameters<typeof real>) => {
      calls += 1
      if (calls === 2) throw new Error('The disk is full.')
      return real(...args)
    }
    await expect(flow.create(world.product.id, channels.map((c) => c.id), MASTER)).rejects.toThrow(/disk is full/)
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM post_groups').get()).toMatchObject({ n: 0 })
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toMatchObject({ n: 0 })
  })

  it('holds one live version per channel in the database itself, and lets a deleted one be made again', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    expect(() => world.store.createStandalone(channels[0]!, 'draft', 'again', card.group.id)).toThrow(/UNIQUE/)
    world.store.updateOpportunity(card.versions[0]!.card.opportunity.id, { state: 'cancelled' })
    expect(() => world.store.createStandalone(channels[0]!, 'draft', 'again', card.group.id)).not.toThrow()
    // a post of its own (no group) is never held by it
    expect(() => world.store.createStandalone(channels[0]!, 'draft', 'a')).not.toThrow()
    expect(() => world.store.createStandalone(channels[0]!, 'draft', 'b')).not.toThrow()
  })

  it('is not reached by an ordinary post: it has no group, and a group is read from its own table', async () => {
    const { channels } = setup()
    const single = (await call('publications.create', { channelId: channels[0]!.id, draft: { title: 'One', text: 'Alone' } })) as { opportunity: { groupId: string | null } }
    expect(single.opportunity.groupId).toBeNull()
    const groups = (await call('postGroups.list', { productId: world.product.id })) as PostGroupCard[]
    expect(groups).toEqual([])
  })

  it('is lived through the API: create, get, list', async () => {
    const { channels } = setup()
    const card = (await call('postGroups.create', { productId: world.product.id, channelIds: channels.map((c) => c.id), draft: MASTER })) as PostGroupCard
    expect(((await call('postGroups.get', { id: card.group.id })) as PostGroupCard).versions).toHaveLength(3)
    expect(((await call('postGroups.list', { productId: world.product.id })) as PostGroupCard[]).map((g) => g.group.id)).toEqual([card.group.id])
  })
})

describe('"also post to…" for a post that exists', () => {
  it('turns the owner\'s post into the first version of a group, with its text as the master', async () => {
    const { channels, flow } = setup()
    const single = (await call('publications.create', { channelId: channels[0]!.id, draft: { ...MASTER } })) as { opportunity: { id: string } }
    const card = await flow.extend(single.opportunity.id, [channels[1]!.id, channels[2]!.id])
    expect(card.versions).toHaveLength(3)
    expect(card.versions[0]?.card.opportunity.id).toBe(single.opportunity.id)
    expect(card.group.master.text).toBe(MASTER.text)
    expect(card.versions.every((v) => v.card.opportunity.groupId === card.group.id)).toBe(true)
  })

  it('hands the facts a post stands on to every copy, so a withdrawn fact returns all of them to review', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const single = (await call('publications.create', { channelId: channels[0]!.id, draft: { ...MASTER } })) as { opportunity: { id: string } }
    world.core.db.prepare("UPDATE drafts SET used_claims_json = ?, knowledge_version_id = ?, rationale = ?, author = 'ai' WHERE opportunity_id = ?").run(JSON.stringify(['lineage-1']), 'kv-1', 'Because.', single.opportunity.id)
    const card = await flow.extend(single.opportunity.id, [channels[1]!.id])
    for (const v of card.versions) {
      expect(v.card.draft).toMatchObject({ usedClaimLineageIds: ['lineage-1'], knowledgeVersionId: 'kv-1', rationale: 'Because.', author: 'ai' })
    }
    // an AI draft is the AI's: the copy is not "edited by hand"
    expect(card.versions.every((v) => !v.edited)).toBe(true)
    expect(Object.keys(card.group)).not.toContain('provenance')
    expect(Object.keys(card.group.master)).not.toContain('provenance')
  })

  it('adds to a group that exists, once per channel, and refuses a reply or a deleted post', async () => {
    const { channels, flow } = setup(['reddit', 'x', 'linkedin'])
    const first = await flow.create(world.product.id, [channels[0]!.id, channels[1]!.id], MASTER)
    const opp = first.versions[0]!.card.opportunity.id
    const more = await flow.extend(opp, [channels[1]!.id, channels[2]!.id])
    expect(more.versions.map((v) => v.card.opportunity.channelId)).toEqual([channels[0]!.id, channels[1]!.id, channels[2]!.id])
    await expect(flow.extend(opp, [channels[1]!.id])).rejects.toMatchObject({ code: 'invalid_input' })
    const reply = await world.newOpportunity()
    await expect(flow.extend(reply.id, [channels[1]!.id])).rejects.toMatchObject({ code: 'invalid_state' })
    await flow.remove(first.group.id)
    await expect(flow.extend(opp, [channels[2]!.id])).rejects.toMatchObject({ code: 'invalid_state' })
  })
})

describe('which channels the post fits', () => {
  it('says for each channel whether the post fits as it is, and why not; the app suggests what fits and chooses nothing', async () => {
    const { channels, flow } = setup(['reddit', 'threads', 'instagram'])
    const long = { title: 'T', text: 'x'.repeat(900), markup: 'markdown' as const }
    const options = flow.channels(world.product.id, long, [channels[0]!.id])
    const by = (platform: string) => options.find((o) => o.platform === platform)
    expect(by('reddit')).toMatchObject({ fits: true, suggested: false }) // fits, but already chosen
    expect(by('threads')).toMatchObject({ fits: false, suggested: false })
    expect(by('threads')?.reason).toMatch(/500/)
    expect(by('instagram')).toMatchObject({ fits: false })
    expect(by('instagram')?.reason).toMatch(/picture/i)
    const short = flow.channels(world.product.id, { title: 'T', text: 'Short', markup: 'markdown' })
    expect(short.find((o) => o.platform === 'threads')).toMatchObject({ fits: true, suggested: true })
    expect(short.find((o) => o.platform === 'threads')?.reason).toMatch(/5 of 500/)
    expect(short.map((o) => o.fits)).toEqual([...short.map((o) => o.fits)].sort((a, b) => Number(b) - Number(a))) // those that fit come first
    expect(published()).toBe(0)
    expect(world.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toMatchObject({ n: 0 })
  })

  it('tells what the approval would refuse for an older post too, and has nothing to say about a post that names the product', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const legacy = flow.channels(world.product.id, { text: 'x'.repeat(300) })
    expect(legacy.find((o) => o.platform === 'x')).toMatchObject({ fits: false })
    expect(legacy.find((o) => o.platform === 'x')?.reason).toMatch(/longer than X takes \(300 of 280/)
    expect(legacy.find((o) => o.platform === 'reddit')?.fits).toBe(true)
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { text: 'x'.repeat(300) })
    expect(card.versions[1]?.problems.join(' ')).toMatch(/longer than X takes/)
    // the product is named and nobody says who is speaking: that is not a reason for any channel to refuse it
    const named = flow.channels(world.product.id, { title: 'T', text: 'Natal Mystic builds your chart.', markup: 'markdown' })
    expect(named.every((o) => o.fits)).toBe(true)
    expect(named.map((o) => o.reason).join(' ')).not.toMatch(/connect/i)
  })

  it('reads a version as its platform shows it, and asks for no statement of who speaks (DEC-036)', async () => {
    const { flow } = setup(['reddit', 'threads', 'instagram'])
    const said = flow.channels(world.product.id, { title: 'T', text: 'I work on it.', link: 'https://natalmystic.com', markup: 'markdown' })
    expect(said.find((o) => o.platform === 'threads')).toMatchObject({ fits: true })
    // with no statement the post fits all the same; Instagram, which leaves the link out, says only that a picture is missing
    const silent = flow.channels(world.product.id, { title: 'T', text: 'Charts are fun.', link: 'https://natalmystic.com', markup: 'markdown' })
    expect(silent.find((o) => o.platform === 'threads')).toMatchObject({ fits: true })
    expect(silent.find((o) => o.platform === 'instagram')).toMatchObject({ fits: false })
    expect(silent.find((o) => o.platform === 'instagram')?.reason).toMatch(/needs a picture/)
  })

  it('knows a picture makes Instagram fit, and leaves out a channel that cannot post at all; a paused one is shown with the reason', async () => {
    const { channels, flow } = setup(['reddit', 'threads', 'instagram'])
    const m = await picture()
    const withPicture = flow.channels(world.product.id, { ...MASTER, attachments: [attach(m)] })
    expect(withPicture.find((o) => o.platform === 'instagram')?.fits).toBe(false) // pictures on Instagram go only through the AI browser
    expect(withPicture.find((o) => o.platform === 'instagram')?.reason).toMatch(/AI browser/)
    world.core.db.prepare('UPDATE channels SET status = ? WHERE id = ?').run('paused', channels[1]!.id)
    world.core.db
      .prepare('UPDATE channels SET capabilities_json = ? WHERE id = ?')
      .run(JSON.stringify(verifiedCapabilities().map((c) => (c.key === 'publish_post' ? { ...c, status: 'unavailable' } : c))), channels[2]!.id)
    const options = flow.channels(world.product.id, MASTER)
    expect(options.find((o) => o.platform === 'threads')).toMatchObject({ fits: false, reason: 'The channel is paused.' })
    expect(options.find((o) => o.platform === 'instagram')).toBeUndefined()
  })
})

describe('deleting a post for several channels', () => {
  it('deletes the versions that were not sent and keeps the one that was, as an ordinary post', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await flow.approve(card.group.id, seenOf(card))
    await world.sending.send(card.versions[0]!.card.opportunity.id)
    const after = flow.remove(card.group.id)
    expect(after.versions.map((v) => v.card.opportunity.state)).toEqual(['confirmed'])
    expect(world.opportunity(card.versions[1]!.card.opportunity.id).state).toBe('cancelled')
    expect(flow.list(world.product.id)).toHaveLength(1)
    // the same channel may be used again in the group after a version was deleted
    const again = await flow.extend(card.versions[0]!.card.opportunity.id, [channels[1]!.id])
    expect(again.versions).toHaveLength(2)
  })

  it('drops a group with no version left from the list', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    expect(flow.remove(card.group.id).versions).toEqual([])
    expect(flow.list(world.product.id)).toEqual([])
  })
})

describe('what a version says about how it goes out', () => {
  it('goes by the connector unless the owner chose the AI browser, and tells a problem that the platform will refuse', async () => {
    const { channels, flow } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    expect(card.versions.map((v) => v.way)).toEqual(['connector', 'connector', 'connector'])
    expect(card.versions[0]?.problems).toEqual([])
    expect(card.versions[2]?.problems.join(' ')).toMatch(/picture/i) // Pinterest needs one
  })

  it('goes by the AI browser when the owner chose it, for what the connector cannot carry, and by the connector for what it can', async () => {
    const { channels, flow } = setup(['reddit', 'x', 'pinterest'])
    world.core.settings.updateApp({ publishWith: 'ai_browser' })
    world.core.services.postMissions = {} as never
    const m = await picture('w')
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, attachments: [attach(m)] })
    expect(card.versions.map((v) => v.way)).toEqual(['ai_browser', 'ai_browser', 'ai_browser']) // Reddit takes a picture beside words only through the AI browser
    expect(card.versions[2]?.problems).toEqual([])
    // Reddit's one picture by itself is what the connector carries, so it stays there
    const alone = await flow.create(world.product.id, [channels[0]!.id, channels[1]!.id], { title: 'T', text: '', attachments: [attach(m)], markup: 'markdown' })
    expect(alone.versions.map((v) => v.way)).toEqual(['connector', 'ai_browser'])
    const unattended = { aiBrowser: false, unattended: true }
    expect(chooseExecutor(unattended, { attachments: [], markup: 'markdown', title: null, text: 'x', link: null }, 'threads')).toBe('connector')
    expect(chooseExecutor({ aiBrowser: true }, { attachments: [], markup: 'markdown', title: null, text: 'x', link: null }, 'threads')).toBe('ai_browser')
    // A video is never carried by a connector: with the AI browser it goes there, whatever else the post holds.
    const clip = { name: 'clip.mp4', path: '/data/media/clip.mp4', mime: 'video/mp4', sha256: 'c'.repeat(64) }
    expect(chooseExecutor({ aiBrowser: true }, { attachments: [clip], markup: 'markdown', title: 'T', text: '', link: null }, 'reddit')).toBe('ai_browser')
    expect(chooseExecutor({ aiBrowser: true }, { attachments: [clip], markup: 'legacy', title: 'T', text: '', link: null }, 'reddit')).toBe('ai_browser')
    expect(chooseExecutor({ aiBrowser: true }, { attachments: [attach(m) as never], markup: 'legacy', title: 'T', text: '', link: null }, 'reddit')).toBe('connector')
    // a channel no connector can post to goes by the AI browser whatever the draft holds, when it may; when it may not, there is no other way and the connector says so
    const none = { attachments: [attach(m) as never], markup: 'legacy' as const, title: null, text: 'x', link: null }
    expect(chooseExecutor({ aiBrowser: true, noConnector: true }, none, 'instagram')).toBe('ai_browser')
    // A flair is set on the site's own form: no connector sets one, so the browser carries the post, and without the browser the approval says so.
    const flaired = { attachments: [], markup: 'markdown' as const, title: 'T', text: 'x', link: null, flair: 'Discussion' }
    expect(chooseExecutor({ aiBrowser: true }, flaired, 'reddit')).toBe('ai_browser')
    // One picture the connector could carry goes by the connector, and by the browser once the post has a flair.
    expect(chooseExecutor({ aiBrowser: true }, { attachments: [attach(m) as never], markup: 'legacy', title: 'T', text: '', link: null, flair: 'Discussion' } as never, 'reddit')).toBe('ai_browser')
    expect(chooseExecutor({ aiBrowser: false }, flaired, 'reddit')).toBe('connector')
    expect(flairProblem(flaired, { aiBrowser: true })).toBeNull()
    expect(flairProblem({ ...flaired, flair: null }, { aiBrowser: false })).toBeNull()
    expect(flairProblem(flaired, { aiBrowser: false })).toMatch(/flair “Discussion” is set in the account's browser.*Settings/)
    expect(flairProblem(flaired, { aiBrowser: false, unattended: true })).toMatch(/automatic send.*give it a time/)
    expect(chooseExecutor({ aiBrowser: false, noConnector: true, unattended: true }, none, 'instagram')).toBe('connector')
  })

  it('puts Instagram, Facebook and Threads on the AI browser by themselves when the app does not read them: no switch, and a picture fits (DEC-035)', async () => {
    const { channels, flow } = setup(['reddit', 'facebook', 'instagram'])
    expect(world.core.settings.app().publishWith).toBe('connector')
    world.core.services.postMissions = {} as never
    // the two that no connector can post to are not read; Reddit is
    for (const channel of channels.slice(1)) world.core.db.prepare('UPDATE channels SET reads = 0 WHERE id = ?').run(channel.id)
    const m = await picture('x')
    const options = flow.channels(world.product.id, { ...MASTER, attachments: [attach(m)] })
    expect(options.find((o) => o.platform === 'instagram')).toMatchObject({ fits: true })
    expect(options.find((o) => o.platform === 'facebook')).toMatchObject({ fits: true })
    // Reddit takes a picture beside words only through the AI browser, which is still the owner's switch there
    expect(options.find((o) => o.platform === 'reddit')?.fits).toBe(false)
    const card = await flow.create(world.product.id, [channels[1]!.id, channels[2]!.id], { ...MASTER, attachments: [attach(m)] })
    expect(card.versions.map((v) => v.way)).toEqual(['ai_browser', 'ai_browser'])
    expect(card.versions[0]?.problems).toEqual([])
    expect(card.versions[1]?.problems).toEqual([])
  })

  it('names the AI browser as the way of a version for a channel the app does not read, even when the engine cannot carry it now (it cannot work the browser), and says what stops it; one that cannot be held to the tools carries it', async () => {
    const { channels, flow } = setup(['facebook', 'threads'])
    world.core.services.postMissions = {} as never
    for (const channel of channels) world.core.db.prepare('UPDATE channels SET reads = 0 WHERE id = ?').run(channel.id)
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER })
    expect(card.versions[0]).toMatchObject({ way: 'ai_browser', problems: [] })
    ;(world.engine as { confinesAgent: boolean }).confinesAgent = false
    expect(flow.get(card.group.id).versions[0]).toMatchObject({ way: 'ai_browser', problems: [] })
    ;(world.engine as { supportsAgent: boolean }).supportsAgent = false
    const stopped = flow.get(card.group.id).versions[0]!
    expect(stopped.way).toBe('ai_browser')
    expect(stopped.problems.join(' ')).toMatch(/choose Claude Code or Codex in Settings/)
  })

  it('does not let the AI browser carry a send that a scheduled or automatic send would make, for a channel the app does not read', async () => {
    const { channels } = setup(['instagram'])
    world.core.services.postMissions = {} as never
    world.core.db.prepare('UPDATE channels SET reads = 0 WHERE id = ?').run(channels[0]!.id)
    const channel = world.store.requireChannel(channels[0]!.id)
    expect(sendWays(world.core, undefined, channel)).toMatchObject({ aiBrowser: true, noConnector: true })
    expect(sendWays(world.core, { automatic: true, approvedBy: 'user' }, channel)).toMatchObject({ aiBrowser: false, unattended: true, noConnector: true })
  })

  it('knows a hand edit: only a draft of the owner that is not the master', () => {
    const master = { title: 'T', text: 'A', link: null, attachments: [], markup: 'markdown' as const }
    const draft = { ...master, postType: 'article', author: 'user' } as unknown as Draft
    expect(editedByHand(draft, master)).toBe(false)
    expect(editedByHand({ ...draft, text: 'B' } as Draft, master)).toBe(true)
    // The type is part of what the master is (DEC-046): a version turned into a quick post by hand is an edit, and a master of a group made before the type existed is an article.
    expect(editedByHand({ ...draft, postType: 'quick' } as Draft, master)).toBe(true)
    expect(editedByHand({ ...draft, postType: 'quick' } as Draft, { ...master, postType: 'quick' })).toBe(false)
    expect(editedByHand({ ...draft, text: 'B', author: 'ai' } as Draft, master)).toBe(false)
    expect(editedByHand(null, master)).toBe(false)
    // With no shared link, an address the application wrote is no change of the owner's; any other link is.
    const siteLinks = new Set(['https://natalmystic.com/?utm_source=threads', 'https://natalmystic.com/?utm_source=facebook'])
    expect(editedByHand({ ...draft, link: 'https://natalmystic.com/?utm_source=facebook' } as Draft, master, siteLinks)).toBe(false)
    expect(editedByHand({ ...draft, link: 'https://natalmystic.com/guide' } as Draft, master, siteLinks)).toBe(true)
    expect(editedByHand({ ...draft, link: 'https://natalmystic.com/?utm_source=facebook' } as Draft, { ...master, link: 'https://natalmystic.com/guide' }, siteLinks)).toBe(true)
  })
})
