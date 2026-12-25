// DEC-032: the AI adapts the versions of one post, each for the platform of its channel.

import { afterEach, describe, expect, it } from 'vitest'
import { attach, call, MASTER, picture, setup, world } from './post-groups-fixture'
import { adaptInstruction } from './post-groups'
import { closeWorld } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

describe('adapting for each platform with the AI', () => {
  it('stores a draft by the AI for each version and asks in the words of that platform\'s limits; the master stays', async () => {
    const { channels, flow, helper } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'done', 'done'])
    for (const v of out.card.versions) {
      expect(v.card.draft?.text).toBe(`${MASTER.text} (adapted)`)
      expect(v.card.draft?.author).toBe('ai')
      expect(v.edited).toBe(false)
    }
    expect(out.card.group.master.text).toBe(MASTER.text)
    expect(helper.asked.map((a) => a.instruction)).toEqual(channels.map((_, i) => adaptInstruction(['reddit', 'x', 'pinterest'][i]!)))
    expect(helper.asked.every((a) => a.text === MASTER.text)).toBe(true)
  })

  it('asks in the words of the limit that is left when the link is added to the end of the text, and only where it is', async () => {
    const { channels, flow, helper } = setup(['threads', 'instagram'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, link: 'https://natalmystic.com' })
    await flow.adapt(card.group.id, undefined, false)
    const wishes = Object.fromEntries(helper.asked.map((a, i) => [['threads', 'instagram'][i]!, a.instruction ?? '']))
    expect(wishes.threads).toMatch(/At most 475 characters, because the link is added after the text \(aim for 427\)/)
    expect(wishes.instagram).toMatch(/At most 2200 characters \(aim for 1980\)/)
    expect(adaptInstruction('reddit', 'https://natalmystic.com')).not.toMatch(/At most/)
  })

  it('leaves a version the owner changed by hand, unless asked to start over', async () => {
    const { channels, flow } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const mine = card.versions[1]!.card.opportunity.id
    await call('opportunities.saveDraft', { id: mine, draft: { text: 'My own words for X.', markup: 'markdown' } })
    expect(flow.get(card.group.id).versions[1]?.edited).toBe(true)
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped', 'done'])
    expect(out.results[1]?.reason).toMatch(/changed it by hand/)
    expect(out.card.versions[1]?.card.draft?.text).toBe('My own words for X.')
    const again = await flow.adapt(card.group.id, [mine], true)
    expect(again.results.map((r) => r.status)).toEqual(['done'])
    expect(again.card.versions[1]?.card.draft?.text).toBe(`${MASTER.text} (adapted)`)
    expect(again.card.versions[1]?.edited).toBe(false)
  })

  it('does not rewrite a version that was sent already', async () => {
    const { channels, flow, helper } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    await call('opportunities.approve', { id: card.versions[0]!.card.opportunity.id })
    await world.sending.send(card.versions[0]!.card.opportunity.id)
    const out = await flow.adapt(card.group.id, undefined, true)
    expect(out.results.map((r) => r.status)).toEqual(['skipped', 'done'])
    expect(out.results[0]?.reason).toMatch(/sent already/)
    expect(helper.asked).toHaveLength(1) // the AI was not even asked about the sent one
    expect(out.card.versions[0]?.card.draft?.text).toBe(MASTER.text)
  })

  it('names the version the AI could not adapt and goes on with the others; an approval of an adapted version no longer applies', async () => {
    const { channels, flow, helper } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    helper.fail.add(card.versions[1]!.card.opportunity.id)
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'failed', 'done'])
    expect(out.results[1]?.reason).toMatch(/not available/)
    expect(out.card.versions[1]?.card.draft?.text).toBe(MASTER.text)
  })

  it('leaves what the owner approved or put off alone in a bulk adapt, and adapts it when the owner points at it (which cancels the approval)', async () => {
    const { channels, flow } = setup()
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const [reddit, xCh, pinterest] = card.versions.map((v) => v.card.opportunity.id) as [string, string, string]
    await call('opportunities.approve', { id: reddit })
    await call('opportunities.defer', { id: pinterest })
    const bulk = await flow.adapt(card.group.id, undefined, false)
    expect(bulk.results.map((r) => r.status)).toEqual(['skipped', 'done', 'skipped'])
    expect(bulk.results[0]?.reason).toMatch(/You approved it/)
    expect(bulk.results[2]?.reason).toMatch(/put it off/)
    expect(bulk.card.versions[0]?.card.approval).not.toBeNull()
    const picked = await flow.adapt(card.group.id, [reddit, xCh], false)
    expect(picked.results.map((r) => r.status)).toEqual(['done', 'done'])
    expect(picked.card.versions[0]?.card.approval).toBeNull() // read it again, then approve
    await expect(flow.adapt(card.group.id, ['not-a-version'], false)).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('drops the AI\'s text when the owner changes the version while the AI is writing, and keeps the owner\'s', async () => {
    const { channels, flow, helper } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), MASTER)
    const mine = card.versions[1]!.card.opportunity.id
    helper.during = async (id) => {
      if (id === mine) await call('opportunities.saveDraft', { id, draft: { text: 'A typo fixed by me.', markup: 'markdown' } })
    }
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['done', 'skipped'])
    expect(out.results[1]?.reason).toMatch(/while the AI was writing/)
    expect(out.card.versions[1]?.card.draft?.text).toBe('A typo fixed by me.')
    expect(out.card.versions[1]?.card.draft?.author).toBe('user')
    expect(out.card.versions[1]?.edited).toBe(true)
  })

  it('has nothing to adapt for a post of only a picture, and says so, instead of writing a post from the facts', async () => {
    const { channels, flow, helper } = setup(['reddit', 'x'])
    const m = await picture('only')
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { title: 'T', text: '', attachments: [attach(m)], markup: 'markdown' })
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results.map((r) => r.status)).toEqual(['skipped', 'skipped'])
    expect(out.results[0]?.reason).toMatch(/no words/)
    expect(helper.asked).toEqual([])
  })

  it('says when the adapted text is still too long for the platform, and lets the owner read it', async () => {
    const { channels, flow } = setup(['reddit', 'x'])
    const card = await flow.create(world.product.id, channels.map((c) => c.id), { ...MASTER, text: 'x'.repeat(300) })
    const out = await flow.adapt(card.group.id, undefined, false)
    expect(out.results[1]?.status).toBe('done')
    expect(out.results[1]?.reason).toMatch(/^Adapted, but .*280/)
    expect(out.results[0]?.reason).toBe('Adapted. Read it, then approve.')
  })

  it('has a wish short enough for the AI helper, for every platform it knows', () => {
    for (const platform of ['reddit', 'instagram', 'facebook', 'threads', 'x', 'linkedin', 'telegram', 'pinterest', 'tiktok', 'youtube', 'mastodon']) {
      const wish = adaptInstruction(platform)
      expect(wish.length).toBeLessThan(300)
      expect(wish).toMatch(/every fact/)
    }
    expect(adaptInstruction('threads')).toMatch(/At most 500 characters \(aim for 450\)/)
    expect(adaptInstruction('threads')).toMatch(/plain text with no markdown/)
    expect(adaptInstruction('reddit')).toMatch(/Markdown is fine/)
    expect(adaptInstruction('reddit')).not.toMatch(/At most/)
    // where the link is added to the end of the text it takes room of the limit, and the words are asked to leave it
    expect(adaptInstruction('threads', 'https://natalmystic.com')).toMatch(/At most 475 characters, because the link is added after the text \(aim for 427\)/)
    expect(adaptInstruction('instagram', 'https://natalmystic.com')).toMatch(/At most 2200 characters \(aim for 1980\)/)
    expect(adaptInstruction('threads', '   ')).toMatch(/At most 500 characters \(aim for 450\)/)
  })
})
