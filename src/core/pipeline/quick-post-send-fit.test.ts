// REQ-006 / DEC-044: what stops a quick post is said at the approval, before the press: the caption and the picture are judged by the platform that takes them.

import { afterEach, describe, expect, it } from 'vitest'
import { judgedForFit, renderForPlatform } from '../../shared/post-format'
import { addPicture, approve, attach, call, gif, jpeg, type Platform, png, quick, setUp, webp, world } from './quick-post-send-fixture'
import { closeWorld } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

const refusal = async (name: Platform['platform'], caption: string, bytes: Buffer): Promise<string | null> => {
  setUp(name)
  const picture = await addPicture(bytes)
  const { id } = await quick(caption, picture)
  try {
    await approve(id)
    return null
  } catch (error) {
    expect((error as { code: string }).code).toBe('post_does_not_fit')
    return (error as Error).message
  }
}

describe('the caption is judged as it is written, against the limit of the platform', () => {
  it.each([
    ['instagram', 2200, true],
    ['instagram', 2201, false],
    ['threads', 500, true],
    ['threads', 501, false],
    ['facebook', 5000, true]
  ] as const)('%s: a caption of %i characters is %s', async (name, length, fits) => {
    const said = await refusal(name, 'a'.repeat(length), png(1080, 1080))
    if (fits) expect(said).toBeNull()
    else expect(said).toMatch(new RegExp(`The text is ${length} characters; ${name === 'instagram' ? 'Instagram' : 'Threads'} allows ${length === 2201 ? 2200 : 500}`))
  })

  it('counts characters, not UTF-16 units: 500 emoji fit on Threads and 501 do not', async () => {
    expect(await refusal('threads', '🙂'.repeat(500), png(1080, 1080))).toBeNull()
    expect(await refusal('threads', '🙂'.repeat(501), png(1080, 1080))).toMatch(/501 characters; Threads allows 500/)
  })

  it('does not read the caption as Markdown: marks count as the characters they are', async () => {
    // 250 × "**" is 500 characters on the page, and would be 0 if the marks were read as emphasis
    expect(await refusal('threads', '**'.repeat(250), png(1080, 1080))).toBeNull()
    expect(await refusal('threads', '**'.repeat(251), png(1080, 1080))).toMatch(/502 characters; Threads allows 500/)
  })

  it('counts a link added to the end of the text (Threads has no link field)', async () => {
    setUp('threads')
    const picture = await addPicture(png(1080, 1080))
    const created = (await call()('publications.create', { channelId: world.channel.id, draft: { postType: 'quick', text: 'x'.repeat(480), link: 'https://natalmystic.com', attachments: [attach(picture)] } })) as { opportunity: { id: string } }
    await expect(approve(created.opportunity.id)).rejects.toMatchObject({ code: 'post_does_not_fit', message: expect.stringMatching(/505 characters; Threads allows 500/) })
  })

  it('says all of it at once, in words, and nothing was approved', async () => {
    setUp('threads')
    const picture = await addPicture(webp(1080, 1080))
    const { id } = await quick('b'.repeat(600), picture)
    await expect(approve(id)).rejects.toMatchObject({ code: 'post_does_not_fit', message: expect.stringMatching(/600 characters; Threads allows 500.*Threads takes PNG or JPEG pictures; this one is WebP/) })
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(id)!.id)).toBeNull()
  })
})

describe('the picture is judged by the platform that has to take it', () => {
  it.each([
    ['square 1080 × 1080', 1080, 1080, true],
    ['portrait 1080 × 1350 (4:5, the tallest)', 1080, 1350, true],
    ['wide 1080 × 566 (1.91:1, the widest)', 1080, 566, true],
    ['one pixel under the wide end, 1080 × 565', 1080, 565, true],
    ['a little taller than 4:5, 1080 × 1351 (inside the slack)', 1080, 1351, true],
    ['too tall, 1080 × 1360', 1080, 1360, false],
    ['too tall, 1000 × 2000', 1000, 2000, false],
    ['too wide, 1080 × 540 (2:1)', 1080, 540, false],
    ['too wide, 3000 × 1000', 3000, 1000, false]
  ] as const)('Instagram: %s', async (_label, width, height, fits) => {
    const said = await refusal('instagram', 'A caption.', png(width, height))
    if (fits) expect(said).toBeNull()
    else expect(said).toMatch(new RegExp(`${width} × ${height} pixels, ${height > width ? 'taller' : 'wider'} than Instagram takes .*${height > width ? '4:5' : '1.91:1'}.*crop`))
  })

  it.each([
    ['png', png(1080, 1080)],
    ['jpeg', jpeg(1080, 1080)]
  ] as const)('Instagram, Threads and Facebook take a %s', async (_type, bytes) => {
    for (const name of ['instagram', 'threads', 'facebook'] as const) expect(await refusal(name, 'A caption.', bytes)).toBeNull()
  })

  it.each([
    ['instagram', 'gif', gif(1080, 1080), /Instagram takes PNG or JPEG pictures; this one is GIF/],
    ['instagram', 'webp', webp(1080, 1080), /Instagram takes PNG or JPEG pictures; this one is WebP/],
    ['threads', 'gif', gif(1080, 1080), /Threads takes PNG or JPEG pictures; this one is GIF/],
    ['threads', 'webp', webp(1080, 1080), /Threads takes PNG or JPEG pictures; this one is WebP/],
    ['facebook', 'webp', webp(1080, 1080), /Facebook takes PNG, JPEG or GIF pictures; this one is WebP/]
  ] as const)('%s refuses a %s with the way out', async (name, _type, bytes, words) => {
    expect(await refusal(name, 'A caption.', bytes)).toMatch(words)
  })

  it('Facebook takes a GIF and a picture of any shape', async () => {
    expect(await refusal('facebook', 'A caption.', gif(1080, 1080))).toBeNull()
    expect(await refusal('facebook', 'A caption.', png(4000, 400))).toBeNull()
    expect(await refusal('facebook', 'A caption.', png(400, 4000))).toBeNull()
  })

  it('Threads takes a very wide or tall picture up to 10:1 and refuses beyond it', async () => {
    expect(await refusal('threads', 'A caption.', png(3000, 400))).toBeNull()
    expect(await refusal('threads', 'A caption.', png(3000, 250))).toMatch(/wider than Threads takes/)
    expect(await refusal('threads', 'A caption.', png(250, 3000))).toMatch(/taller than Threads takes/)
  })

  it('Instagram and Threads refuse a picture over 8 MB, and take one just under it', async () => {
    const MB = 1024 * 1024
    expect(await refusal('instagram', 'A caption.', png(1080, 1080, 8 * MB - 100))).toBeNull()
    expect(await refusal('instagram', 'A caption.', png(1080, 1080, 9 * MB))).toMatch(/The picture is 9 MB; Instagram takes up to 8 MB/)
    expect(await refusal('threads', 'A caption.', png(1080, 1080, 9 * MB))).toMatch(/The picture is 9 MB; Threads takes up to 8 MB/)
    expect(await refusal('facebook', 'A caption.', png(1080, 1080, 9 * MB))).toBeNull()
  })

  it('a picture whose header gives no shape is not refused for it (a header that says 0 × 0 is not a shape)', async () => {
    expect(await refusal('instagram', 'A caption.', png(0, 0))).toBeNull()
  })

  it('Instagram needs a picture or a video: a quick post that lost it is refused with the words', async () => {
    setUp('instagram')
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('A caption.', picture)
    world.core.db.prepare("UPDATE drafts SET attachments_json = '[]' WHERE opportunity_id = ?").run(id)
    await expect(approve(id)).rejects.toMatchObject({ code: 'post_does_not_fit', message: expect.stringMatching(/Instagram needs a picture or a video: add one/) })
  })
})

describe('the gate asks again at the press', () => {
  it('a picture the platform would refuse (the rule or the library row changed since the approval) is not sent, with the words', async () => {
    const { missions } = setUp('instagram')
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('A caption.', picture)
    await approve(id)
    // the library row now says the picture is 1000 × 2000
    world.core.db.prepare('UPDATE media SET width = 1000, height = 2000 WHERE id = ?').run(picture.id)
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { code: 'post_does_not_fit', effect: 'review' }, message: expect.stringMatching(/taller than Instagram takes/) })
    expect(missions.requests).toHaveLength(0)
  })

  it('the caption over the limit at the press is not sent either', async () => {
    const { missions } = setUp('threads')
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('A caption.', picture)
    await approve(id)
    const draft = world.core.repos.latestDraft(id)!
    world.core.db.prepare('UPDATE drafts SET text = ? WHERE id = ?').run('c'.repeat(501), draft.id)
    // the approval is bound to the text, so the gate says that first; both are a stop with nothing sent
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { effect: 'review' } })
    expect(missions.requests).toHaveLength(0)
  })
})

describe('the group view and the preview judge a quick post by the same rules as the approval (lesson 209)', () => {
  it('postGroups.channels says a quick post does not fit Instagram with a tall picture, and fits Threads', async () => {
    setUp('instagram')
    const instagram = world.channel
    const threads = world.addChannel({ reads: false, baselineDone: false, mode: 'observe', status: 'active', target: '@brand-threads', platform: 'threads' })
    const picture = await addPicture(png(1000, 2000))
    const options = (await call()('postGroups.channels', { productId: world.product.id, draft: { postType: 'quick', text: 'A caption.', attachments: [attach(picture)] } })) as { channelId: string; fits: boolean; reason: string }[]
    const forInstagram = options.find((o) => o.channelId === instagram.id)!
    expect(forInstagram.fits).toBe(false)
    expect(forInstagram.reason).toMatch(/taller than Instagram takes/)
    // 1000 × 2000 is inside Threads' 10:1, and a PNG: it fits
    expect(options.find((o) => o.channelId === threads.id)!.fits).toBe(true)
  })

  it('the render says the same problems the approval says: one function, the caption counted as it is written', () => {
    const base = { title: null, link: null, attachments: [], markup: 'legacy' as const }
    const quickDraft = { ...base, postType: 'quick' as const, text: 'q'.repeat(501) }
    expect(judgedForFit(quickDraft)).toBe(true)
    expect(renderForPlatform(quickDraft, 'threads').problems).toEqual(['The text is 501 characters; Threads allows 500.'])
    expect(renderForPlatform(quickDraft, 'threads').text).toBe('q'.repeat(501))
    // an older draft is judged by its connector, as before: nothing is said of the same words
    expect(judgedForFit(base)).toBe(false)
    expect(renderForPlatform({ ...base, text: 'q'.repeat(501) }, 'threads').problems).toEqual([])
    expect(judgedForFit({ ...base, markup: 'markdown' })).toBe(true)
  })
})

describe('an older or article draft is judged as before (this slice changes picture sending of quick posts only)', () => {
  it('a legacy draft on Threads over the limit, with a WebP picture, is still approved: its connector judges it', async () => {
    setUp('threads')
    const picture = await addPicture(webp(1080, 1080))
    const created = (await call()('publications.create', { channelId: world.channel.id, draft: { text: 'd'.repeat(600), attachments: [attach(picture)] } })) as { opportunity: { id: string } }
    await expect(approve(created.opportunity.id)).resolves.toBeDefined()
  })

  it('a markdown post on Instagram with a tall picture is still approved (its pictures were never judged by shape)', async () => {
    setUp('instagram')
    const picture = await addPicture(png(1000, 2000))
    const created = (await call()('publications.create', { channelId: world.channel.id, draft: { text: 'A caption.', markup: 'markdown', attachments: [attach(picture)] } })) as { opportunity: { id: string } }
    await expect(approve(created.opportunity.id)).resolves.toBeDefined()
  })
})
