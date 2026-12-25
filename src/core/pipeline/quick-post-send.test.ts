// REQ-006 / DEC-044: an approved quick post (one picture and a caption, `postType: 'quick'`, stored as plain words) is sent with its picture on
// Instagram, Threads and Facebook, and what stops it is said at the approval, before the press.
//
// Three layers are driven together, with nothing faked in between but the page and the engine: the approval and the gate (the real ones), the
// mission authority (the real one: a gate renewal, the ticket bound to the approved draft), and the real post toolbox (browser_attach, the clicks
// that go on, browser_submit) working a stand-in composer page of the platform. So what is asserted is what the page was given: which file went
// into which input, and which characters were typed. Whether a REAL Instagram, Threads or Facebook composer behaves like the stand-in is not
// known: the real sites were not touched (live acceptance, issue #8).

import { writeFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import type { MediaItem } from '../../shared/types'
import { mp4Bytes } from '../testing/fakes'
import { addPicture, approve, attach, byName, call, ComposerMissions, openWorld, PLATFORMS, png, quick, setUp, sha, world } from './quick-post-send-fixture'
import { chooseExecutor, sendWays } from './send-ways'
import { closeWorld } from './test-fixture'

afterEach(async () => {
  await closeWorld(world)
})

// ───────────────────────────── the path, platform by platform ─────────────────────────────

const CAPTION = 'Chart notes for the week ✨\n\n#astrology #natalchart @friend *not bold* _not italic_ 100% free?\nLine three.'

describe.each(PLATFORMS.map((p) => p.platform))('%s: an approved quick post is sent with its one picture and its caption, exactly', (name) => {
  it('is approved with the setting never touched, goes by the AI browser, and the page is given the approved file and the approved characters', async () => {
    const { missions } = setUp(name)
    expect(world.core.settings.app().publishWith).toBe('connector') // never chosen: this channel has no other way (DEC-035)
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick(CAPTION, picture)
    const draft = world.core.repos.latestDraft(id)!
    expect(draft).toMatchObject({ postType: 'quick', markup: 'legacy', title: null })

    await expect(approve(id)).resolves.toBeDefined()
    expect(sendWays(world.core, undefined, world.channel)).toEqual({ aiBrowser: true, noConnector: true })
    const action = await world.sending.send(id)

    expect(missions.requests).toHaveLength(1)
    const content = missions.requests[0]!.authority.content
    expect(content).toMatchObject({ kind: 'post', title: null, text: CAPTION, link: null, destination: world.channel.url })
    expect(content.attachments).toHaveLength(1)
    expect(content.attachments![0]).toMatchObject({ name: 'picture-1.png', path: picture.path, sha256: picture.sha256 })

    const page = missions.pages[0]!
    // The picture: the one library file, put into the file input once, and it is the file that was approved.
    expect(page.uploaded).toEqual([[picture.path]])
    expect(sha(page.uploaded[0]![0]!)).toBe(draft.attachments[0]!.sha256)
    // The caption: typed once, character for character (no Markdown reading of #, @, * or _), into the caption field and nowhere else.
    expect(page.typed).toEqual([{ ref: 'e4', text: CAPTION }])
    // The control that publishes was pressed once, by the application, after both were in.
    expect(page.published).toEqual([{ caption: CAPTION, files: [picture.path] }])
    expect(page.clicked.filter((ref) => ref === 'e5')).toHaveLength(1)
    // The app cannot read this platform back, so the result is the owner's to confirm (DEC-034).
    expect(action.state).toBe('unknown')
    expect(world.connector.published).toHaveLength(0)
    // The place of posts (REQ-001, DEC-001): Instagram and Facebook are given Miami, Florida; this stand-in form has no location field, so the post
    // still goes out, and its result says the place was not put on. Other platforms get no place and no mark.
    if (name === 'instagram' || name === 'facebook') {
      expect(content.location).toBe('Miami, Florida')
      expect(world.core.repos.action(action.id).location).toMatchObject({ attached: false, place: 'Miami, Florida' })
    } else {
      expect(content.location ?? null).toBeNull()
      expect(world.core.repos.action(action.id).location).toBeNull()
    }
  })

  it('a picture alone (no caption) is a post too: nothing is typed, the control is pressed under a ticket', async () => {
    const { missions } = setUp(name)
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('', picture)
    await expect(approve(id)).resolves.toBeDefined()
    await world.sending.send(id)
    const page = missions.pages[0]!
    expect(page.uploaded).toEqual([[picture.path]])
    expect(page.typed).toEqual([])
    expect(page.published).toEqual([{ caption: '', files: [picture.path] }])
  })

  it('sends nothing for a caption or a picture that is not the one approved: the gate asks again at the press', async () => {
    const { missions } = setUp(name)
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('The approved caption.', picture)
    await approve(id)
    // the caption changes behind the approval
    const draft = world.core.repos.latestDraft(id)!
    world.core.db.prepare('UPDATE drafts SET text = ? WHERE id = ?').run('Another caption.', draft.id)
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { code: 'approval_stale', effect: 'review' } })
    expect(missions.requests).toHaveLength(0)

    // approved again, then the picture file changes on disk
    world.core.db.prepare('UPDATE drafts SET text = ? WHERE id = ?').run('The approved caption.', draft.id)
    await approve(id)
    writeFileSync(picture.path, png(1080, 1080, 40))
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { code: 'attachment_changed', effect: 'review' } })
    expect(missions.requests).toHaveLength(0)
  })

  it('an edit of the caption or of the picture withdraws the approval: it must be approved again before anything is sent', async () => {
    const { missions } = setUp(name)
    const picture = await addPicture(png(1080, 1080))
    const other = await addPicture(png(1080, 1350), 'other.png')
    const { id } = await quick('The approved caption.', picture)
    await approve(id)
    await call()('opportunities.saveDraft', { id, draft: { text: 'A changed caption.', attachments: [attach(picture)] } })
    await expect(world.sending.send(id)).rejects.toThrow()
    await approve(id)
    await call()('opportunities.saveDraft', { id, draft: { text: 'A changed caption.', attachments: [attach(other)] } })
    await expect(world.sending.send(id)).rejects.toThrow()
    expect(missions.requests).toHaveLength(0)
    await approve(id)
    await world.sending.send(id)
    expect(missions.pages[0]!.published).toEqual([{ caption: 'A changed caption.', files: [other.path] }])
  })

  it('is never sent by an automatic send the owner gave no time: the AI browser carries only the owner\'s own send', async () => {
    const { missions } = setUp(name)
    const picture = await addPicture(png(1080, 1080))
    const { id } = await quick('A caption.', picture)
    await approve(id)
    const sending = world.sending as unknown as { send(id: string, options: { automatic: boolean }): Promise<unknown> }
    await expect(sending.send(id, { automatic: true })).rejects.toMatchObject({ message: expect.stringMatching(/automatic send.*press Send/s) })
    expect(missions.requests).toHaveLength(0)
  })
})

describe('who carries a quick post on a channel the app CAN read (a site profile exists for it)', () => {
  it('the AI browser, when the owner chose it; and without that Approve says what to choose instead of the connector failing at the press', async () => {
    openWorld()
    const channel = world.addChannel({ platform: 'facebook', target: 'brandpage', reads: true })
    const picture = await addPicture(png(1080, 1080))
    const created = (await call()('publications.create', { channelId: channel.id, draft: { postType: 'quick', text: 'A caption.', attachments: [attach(picture)] } })) as { opportunity: { id: string } }
    await expect(approve(created.opportunity.id)).rejects.toMatchObject({ code: 'post_does_not_fit', message: expect.stringMatching(/Pictures go to Facebook only through the AI browser/) })

    world.core.services.postMissions = new ComposerMissions(() => world, byName('facebook'))
    world.core.settings.updateApp({ publishWith: 'ai_browser' })
    await expect(approve(created.opportunity.id)).resolves.toBeDefined()
    const draft = world.core.repos.latestDraft(created.opportunity.id)!
    expect(chooseExecutor(sendWays(world.core, undefined, channel), draft, 'facebook')).toBe('ai_browser')
    // an older draft with a picture keeps going through its connector, as before
    expect(chooseExecutor(sendWays(world.core, undefined, channel), { ...draft, postType: 'article' }, 'facebook')).toBe('connector')
  })
})

// ───────────────────────────── a video instead of the picture: a Reel on Instagram, a video post on Facebook and Threads ─────────────────────────────

/** A small MP4 (its first box is `ftyp`) added to the library the way a video chosen in the file dialog is. */
async function addVideo(tag: string): Promise<MediaItem> {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const path = join(mkdtempSync(join(tmpdir(), 'ppd-quick-send-video-')), `${tag}.mp4`)
  writeFileSync(path, mp4Bytes(tag))
  return (await call()('media.addPath', { productId: world.product.id, path, origin: 'picked' })) as MediaItem
}

describe.each(PLATFORMS.map((p) => p.platform))('%s: an approved quick post with a video is sent with that video and its caption', (name) => {
  it('is approved with no picture rule in the way, and the page is given the approved video once', async () => {
    const { missions } = setUp(name)
    const clip = await addVideo('reel')
    const { id } = await quick('Behind the scenes #reel', clip)
    const draft = world.core.repos.latestDraft(id)!
    expect(draft).toMatchObject({ postType: 'quick', card: null })
    expect(draft.attachments).toEqual([expect.objectContaining({ mime: 'video/mp4', mediaId: clip.id })])

    await expect(approve(id)).resolves.toBeDefined()
    const action = await world.sending.send(id)

    expect(missions.requests).toHaveLength(1)
    const content = missions.requests[0]!.authority.content
    expect(content.attachments).toEqual([expect.objectContaining({ path: clip.path, sha256: clip.sha256 })])
    const page = missions.pages[0]!
    expect(page.uploaded).toEqual([[clip.path]])
    expect(sha(page.uploaded[0]![0]!)).toBe(clip.sha256)
    expect(page.published).toEqual([{ caption: 'Behind the scenes #reel', files: [clip.path] }])
    expect(action.state).toBe('unknown')
  })

  it('another video, or a changed file, withdraws the approval: nothing is sent until the owner approves the post again', async () => {
    const { missions } = setUp(name)
    const clip = await addVideo('first')
    const other = await addVideo('second')
    const { id } = await quick('Behind the scenes #reel', clip)
    await approve(id)
    await call()('opportunities.saveDraft', { id, draft: { text: 'Behind the scenes #reel', attachments: [attach(other)] } })
    // The edit made the post a draft again: it is held, not sent, until the owner approves it.
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { code: 'not_ready', effect: 'hold' } })
    expect(world.core.repos.latestDraft(id)?.attachments).toEqual([expect.objectContaining({ mediaId: other.id })])
    expect(missions.requests).toHaveLength(0)
    await approve(id)
    writeFileSync(other.path, mp4Bytes('changed on disk'))
    await expect(world.sending.send(id)).rejects.toMatchObject({ block: { code: 'attachment_changed', effect: 'review' } })
    expect(missions.requests).toHaveLength(0)
  })
})
