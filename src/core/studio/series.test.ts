// A series of the Studio: the rows are checked as the preview checked them, every post is written by the writer of its channel's kind of post and
// saved as a draft with its planned time and its origin, a failure of one stops nothing, Stop leaves the rest unmade, and nothing is ever approved
// or sent. What an idea shows of its posts is in series-results.test.ts.

import { afterEach, describe, expect, it } from 'vitest'
import { dayKeyOf, seriesAttachments, sessionFiles, tomorrowOf, usedFiles, type StudioSeries } from '../../shared/studio-series'
import type { SendingService } from '../services'
import { AiError } from '../ports'
import { CAPTION, HEADLINE, PICTURE_IDEA, TEXT, VIDEO_IDEA, block, call, caption, closeStage, count, draftOf, finished, make, openWindow, pid, post, rowsFor, stage, suggestionOf, world } from './series-fixture'

afterEach(closeStage)

describe('which files of the session go into a post', () => {
  it('a picture post takes the file its angle names first, else the session’s first video, else its first picture; an article only what its angle names', async () => {
    const s = await stage()
    const materials = await call('studio.materials.list', { sessionId: s.session.id })
    const note = await call('studio.materials.addNote', { sessionId: s.session.id, text: 'A note.' })
    const all = [...materials, note]
    const [picture, video] = sessionFiles(all)
    expect(sessionFiles(all).map((file) => file.mime)).toEqual(['image/png', 'video/mp4'])
    // Only a picture or a video of the session that the angle names, each once, in the angle's order.
    const used = usedFiles([{ materialId: materials[1]!.id }, { materialId: note.id }, { materialId: 'gone' }, { materialId: materials[1]!.id }, { materialId: materials[0]!.id }], all)
    expect(used).toEqual([video, picture])

    const ids = (platform: string, named = used, session = [picture!, video!]): string[] => seriesAttachments(platform, named, session).map((file) => file.mime)
    expect(ids('instagram')).toEqual(['video/mp4'])
    expect(ids('instagram', [picture!])).toEqual(['image/png'])
    expect(ids('instagram', [])).toEqual(['video/mp4'])
    expect(ids('instagram', [], [picture!])).toEqual(['image/png'])
    expect(ids('instagram', [], [])).toEqual([])
    expect(ids('reddit')).toEqual(['image/png'])
    expect(ids('reddit', [video!])).toEqual(['video/mp4'])
    expect(ids('reddit', [])).toEqual([])
    expect(ids('youtube')).toEqual(['video/mp4'])
    expect(ids('youtube', [picture!])).toEqual([])
  })
})

describe('the channels a series can be laid on', () => {
  it("are the product's channels that can take posts, each with its language, its posting times and the times its unsent posts hold", async () => {
    const s = await stage()
    world.addChannel({ target: 'r/closed', capabilities: [{ key: 'publish_post', status: 'unavailable', detail: '', checkedAt: null }] as never })
    const other = world.addProduct()
    world.addChannel({ productId: other.id, target: 'r/theirs' })
    const held = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Held', text: 'A post.' } })
    const at = new Date(world.clock.now().getTime() + 3 * 86_400_000).toISOString()
    await call('publications.schedule', { id: held.opportunity.id, at })

    const { channels } = await call('studio.series.options', { sessionId: s.session.id })
    expect(channels.map((channel) => [channel.name, channel.platform, channel.language, channel.slots.length, channel.taken])).toEqual([
      [world.channel.target, 'fake', 'English', 7, [at]],
      ['@vivaa', 'instagram', 'Spanish', 7, []]
    ])
  })

  it('never somebody else’s page the product only watches; a community is offered, and so is a page of the owner’s own', async () => {
    const s = await stage()
    // An account signed in to in the browser: its channels can be anybody's pages.
    const browser = world.addAccount({ label: 'Browser', identity: 'vivaa' })
    const watched = world.addChannel({ accountId: browser.id, platform: 'facebook', target: 'MiamiNewTimes' })
    world.addChannel({ accountId: browser.id, platform: 'reddit', target: 'r/sailing' })
    const names = async (): Promise<string[]> => (await call('studio.series.options', { sessionId: s.session.id })).channels.map((channel) => channel.name)
    expect(await names()).toEqual([world.channel.target, '@vivaa', 'r/sailing'])

    // A series that names the watched page is refused, whatever the window sent.
    const rows = (await rowsFor(s, s.angles, [world.channel.id])).map((row) => ({ ...row, channelId: watched.id }))
    const refused = await call('studio.series.make', { sessionId: s.session.id, rhythm: 'daily', firstDay: tomorrowOf(world.clock.now()), rows }).then(
      () => 'accepted',
      (error: { message: string }) => error.message
    )
    expect(refused).toBe('A post of the series names a channel that cannot take posts.')
    expect(count('studio_series')).toBe(0)
    expect(world.engine.calls).toEqual([])

    // Once the owner has published there, it is a place of their own.
    const { opportunity } = await call('publications.create', { channelId: watched.id, draft: { title: null, text: 'A post of my own.' } })
    await call('opportunities.approve', { id: opportunity.id })
    await (world.core.services.sending as SendingService).send(opportunity.id)
    expect(await names()).toContain('MiamiNewTimes')
  })
})

describe('making a series', () => {
  it('writes each post with one call of its kind of writer, in the channel’s language, and saves it as a draft with its time and its origin', async () => {
    const s = await stage()
    world.engine.on('quick.caption', caption())
    world.engine.on('drafts.write', (task) => post(`A title for ${world.engine.calls.filter((c) => c.label === task.label).length}`))
    const rows = await rowsFor(s, s.angles, [world.channel.id, s.insta.id])
    expect(rows).toHaveLength(6)
    const before = { approvals: count('approvals'), sends: count('send_actions') }

    const started = await make(s, rows)
    expect(started).toMatchObject({ sessionId: s.session.id, rhythm: 'daily', firstDay: tomorrowOf(world.clock.now()), running: true })
    expect(started.posts.map((p) => p.plannedAt)).toEqual(rows.map((row) => row.at))
    expect(started.posts.every((p) => p.state === 'waiting' || p.state === 'writing')).toBe(true)
    expect(started.posts.filter((p) => p.state === 'writing')).toHaveLength(1)

    const series = await finished(s)
    expect(series.running).toBe(false)
    expect(series.posts.map((p) => [p.state, p.error])).toEqual(rows.map(() => ['done', null]))
    expect(series.posts.map((p) => [p.angleTitle, p.channel, p.platform, p.format])).toEqual([
      ['The route', world.channel.target, 'fake', 'picture'],
      ['The route', '@vivaa', 'instagram', 'picture'],
      ['The ring', world.channel.target, 'fake', 'picture'],
      ['The ring', '@vivaa', 'instagram', 'picture'],
      ['The answer', world.channel.target, 'fake', 'video'],
      ['The answer', '@vivaa', 'instagram', 'video']
    ])
    // One call of the engine per post: the caption writer for Instagram, the post writer for the other channel.
    expect(world.engine.calls.map((c) => c.label)).toEqual(['drafts.write', 'quick.caption', 'drafts.write', 'quick.caption', 'drafts.write', 'quick.caption'])

    // Every post is a draft with its planned time: nothing is approved, nothing is queued for a send, nothing is sent.
    for (const made of series.posts) {
      const opp = world.opportunity(made.opportunityId as string)
      expect([opp.state, opp.scheduledAt, opp.kind]).toEqual(['draft', made.plannedAt, 'standalone'])
      expect(made.standing).toEqual({ state: 'draft', scheduledAt: made.plannedAt, sentAt: null })
      expect(world.core.repos.activeApproval(draftOf(opp.id).id)).toBeNull()
    }
    expect(count('approvals')).toBe(before.approvals)
    expect(count('send_actions')).toBe(before.sends)
    expect(world.connector.published).toEqual([])

    // The origin: the idea, the session and the angle of each post.
    const links = world.core.db.prepare('SELECT opportunity_id, idea_id, session_id, angle_id FROM studio_idea_posts').all() as { opportunity_id: string; idea_id: string; session_id: string; angle_id: string }[]
    expect(links).toHaveLength(6)
    for (const made of series.posts) expect(links.find((link) => link.opportunity_id === made.opportunityId)).toMatchObject({ idea_id: s.session.ideaId, session_id: s.session.id, angle_id: made.angleId })

    // The article: a title and a text in the editor's form. The picture post: a caption, no title.
    const [article, quick] = [draftOf(series.posts[0]!.opportunityId as string), draftOf(series.posts[1]!.opportunityId as string)]
    expect([article.title, article.text, article.markup, article.postType, article.author]).toEqual(['A title for 1', TEXT, 'markdown', 'article', 'user'])
    expect([quick.title, quick.text, quick.postType]).toEqual([null, CAPTION, 'quick'])

    // What each writer was told: the channel's own language, the idea with its angle, and the other angles of the series.
    const [first, second] = world.engine.calls
    const languages = (prompt: string): unknown => (JSON.parse(block(prompt, 'context')) as { channel: { languages: string[] } }).channel.languages
    expect(languages(first!.prompt)).toEqual(['en'])
    expect(languages(second!.prompt)).toEqual(['es'])
    expect(block(first!.prompt, 'about')).toContain('A proposal on a yacht. Show the route and the sunset. Chosen angle: The route.')
    expect(block(first!.prompt, 'about')).toContain('the other posts of the series are about: The ring; The answer.')
    expect(block(second!.prompt, 'idea')).toContain('Chosen angle: The route.')
    // The idea and the angle are in the application's language, which need not be the channel's: both writers are told it is not theirs to follow.
    expect(first!.system).toContain('in the first of context.channel.languages. "What the post is about" and the owner\'s material may be written in another language: they say what to write about, never which language to write in.')
    expect(second!.system).toContain('in the first of context.channel.languages, otherwise English.')
    expect(second!.system).toContain('It may be written in another language than the post: it says what to write about, never which language to write in.')
    expect(block(world.engine.calls[3]!.prompt, 'idea')).toContain('the other posts of the series are about: The route; The answer.')
  })

  it("a Russian idea handed to the writers of an English and a Spanish channel is data: each post stays in its channel's language", async () => {
    const s = await stage()
    const about = 'Предложение на яхте. Выбранный угол: Маршрут. Зацепка: "Вы сказали да на закате".'
    const languages = (prompt: string): unknown => (JSON.parse(block(prompt, 'context')) as { channel: { languages: string[] } }).channel.languages
    world.engine.on('drafts.write', post('A title'))
    await call('drafts.refine', { field: 'post', channelId: world.channel.id, form: { title: '', text: '' }, about, sessionId: s.session.id })
    const article = world.engine.calls.at(-1)!
    expect(block(article.prompt, 'about')).toBe(about)
    expect(languages(article.prompt)).toEqual(['en'])
    expect(article.system).toContain("Write in the language of the owner's draft; when there is none, in the first of context.channel.languages.")
    expect(article.system).toContain('"What the post is about" and the owner\'s material may be written in another language: they say what to write about, never which language to write in.')

    world.engine.on('quick.caption', caption())
    await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', idea: about, sessionId: s.session.id })
    const quick = world.engine.calls.at(-1)!
    expect(block(quick.prompt, 'idea')).toBe(about)
    expect(languages(quick.prompt)).toEqual(['es'])
    expect(quick.system).toContain('in the first of context.channel.languages, otherwise English.')
    expect(quick.system).toContain('It may be written in another language than the post: it says what to write about, never which language to write in.')
    // Neither writer is told the application's language.
    world.core.settings.updateApp({ language: 'ru' })
    world.engine.on('drafts.write', post('A title'))
    await call('drafts.refine', { field: 'post', channelId: world.channel.id, form: { title: '', text: '' }, about, sessionId: s.session.id })
    expect(world.engine.calls.at(-1)!.system).not.toContain('Russian')
  })

  it('attaches the picture or the video an angle stands on, and nothing to a post whose angle names none', async () => {
    const s = await stage()
    world.engine.on('quick.caption', caption())
    world.engine.on('drafts.write', post('A title'))
    await make(s, await rowsFor(s, s.angles, [s.insta.id, world.channel.id]))
    const series = await finished(s)
    const attached = (title: string, platform: string): string[] => draftOf(series.posts.find((p) => p.angleTitle === title && p.platform === platform)!.opportunityId as string).attachments.map((a) => a.mime)
    // A picture post cannot be saved without one: the angle that names nothing gets what the post form starts with, the session's video.
    expect(attached('The route', 'instagram')).toEqual(['video/mp4'])
    expect(attached('The route', 'fake')).toEqual([])
    expect(attached('The ring', 'instagram')).toEqual(['image/png'])
    expect(attached('The answer', 'instagram')).toEqual(['video/mp4'])
    expect(attached('The ring', 'fake')).toEqual(['image/png'])
    // The caption writer is told when the post shows a video it cannot see.
    const captions = world.engine.calls.filter((c) => c.label === 'quick.caption')
    expect(captions.map((c) => c.prompt.includes('The post shows a video the owner chose.'))).toEqual([true, false, true])
  })

  it('a post that fails says why and the rest are written all the same', async () => {
    const s = await stage()
    let asked = 0
    world.engine.on('drafts.write', () => {
      asked += 1
      if (asked === 2) throw new AiError('failed', 'The engine stopped answering.')
      return post(`Title ${asked}`)
    })
    await make(s, await rowsFor(s, s.angles, [world.channel.id]))
    const series = await finished(s)
    expect(series.posts.map((p) => p.state)).toEqual(['done', 'failed', 'done'])
    expect(series.posts[1]).toMatchObject({ opportunityId: null, standing: null, error: 'The engine stopped answering.' })
    expect(count('opportunities')).toBe(2)
    expect(series.running).toBe(false)
  })

  it('no draft of a series is empty: each has its text, its title where the channel has one, and the AI’s line about its picture or video, kept with it', async () => {
    const s = await stage()
    world.core.settings.setRaw('app', { ...world.core.settings.app(), language: 'ru' })
    world.engine.on('quick.caption', caption())
    world.engine.on('drafts.write', (task) => post(`A title for ${world.engine.calls.filter((c) => c.label === task.label).length}`))
    const before = { approvals: count('approvals'), sends: count('send_actions') }
    await make(s, await rowsFor(s, s.angles, [world.channel.id, s.insta.id]))
    const series = await finished(s)
    expect(series.posts.map((p) => p.state)).toEqual(Array(6).fill('done'))
    for (const made of series.posts) {
      const draft = draftOf(made.opportunityId as string)
      expect(draft.text.trim(), made.channel).not.toBe('')
      if (made.platform === 'fake') expect(draft.title).toMatch(/^A title for \d$/)
      // The session has a picture and a video: a picture post carries one of them, so it needs no card.
      else expect([draft.attachments.length, draft.card]).toEqual([1, null])
      const suggestion = await suggestionOf(made.opportunityId as string)
      expect(suggestion).toMatchObject(made.platform === 'fake' ? { kind: 'video', text: VIDEO_IDEA.suggestion } : { kind: 'picture', text: PICTURE_IDEA.suggestion })
      expect(suggestion!.id).toBeTruthy()
    }
    // The line is asked for in the same call that writes the post, in the application's language; the post itself stays in the channel's.
    for (const task of world.engine.calls) {
      expect(task.system, task.label).toContain('"media" is your advice to the owner')
      expect(task.system, task.label).toContain('write it in Russian, the language the owner reads the application in')
      expect(task.prompt, task.label).toContain('"media":{"kind":"picture or video"')
    }
    expect(world.engine.calls).toHaveLength(6)
    // The headline of the card is asked for only where the post has no video.
    const captions = world.engine.calls.filter((c) => c.label === 'quick.caption')
    expect(captions.map((c) => c.prompt.includes('"headline":"the one line on the card"'))).toEqual([false, true, false])
    // Nothing is approved or sent: drafts stay drafts.
    expect([count('approvals'), count('send_actions')]).toEqual([before.approvals, before.sends])
    expect(world.connector.published).toEqual([])
  })

  it('a picture channel in a session with no picture and no video gets the card, with the headline the writer gave, drawn by the window', async () => {
    const s = await stage()
    for (const item of await call('studio.materials.list', { sessionId: s.session.id })) await call('studio.materials.remove', { id: item.id })
    world.engine.on('quick.caption', caption())
    const window = openWindow()
    await make(s, await rowsFor(s, s.angles.slice(0, 2), [s.insta.id]))
    const series = await finished(s)
    window.close()
    expect(series.posts.map((p) => [p.state, p.error])).toEqual([['done', null], ['done', null]])
    expect(window.asked).toEqual([{ headline: HEADLINE, style: 'bold' }, { headline: HEADLINE, style: 'bold' }])
    for (const made of series.posts) {
      const draft = draftOf(made.opportunityId as string)
      expect([draft.postType, draft.text, draft.attachments.map((a) => a.mime)]).toEqual(['quick', CAPTION, ['image/png']])
      // The card is kept with the draft, so the owner changes its headline, style or colour in Posts and it is drawn again.
      expect(draft.card).toEqual({ style: 'bold', colour: 'indigo', shape: 'square', headline: HEADLINE, headlineEdited: true })
      expect(await suggestionOf(made.opportunityId as string)).toMatchObject({ kind: 'picture', text: PICTURE_IDEA.suggestion })
      expect(world.opportunity(made.opportunityId as string).state).toBe('draft')
    }
  })

  it('a post that fails is written again alone with "Try again": the others stay, and nothing is made twice', async () => {
    const s = await stage()
    for (const item of await call('studio.materials.list', { sessionId: s.session.id })) await call('studio.materials.remove', { id: item.id })
    // The writer gives no advice about the picture the first time and after its one repair: that post is not made, never made empty.
    let asked = 0
    world.engine.on('quick.caption', () => {
      asked += 1
      return asked === 1 ? caption({ media: undefined }) : caption()
    })
    world.engine.on('quick.caption.repair', caption({ media: undefined }))
    // A window that cannot draw: the second post has its words but no picture, so it is not made either.
    const broken = world.core.events.subscribe((event) => {
      if (event.type === 'card') void call('studio.cards.drawn', { requestId: event.requestId, error: 'The card could not be drawn: this window has no canvas.' })
    })
    await make(s, await rowsFor(s, s.angles.slice(0, 2), [s.insta.id]))
    let series = await finished(s)
    broken()
    expect(series.posts.map((p) => [p.state, p.opportunityId])).toEqual([['failed', null], ['failed', null]])
    expect(series.posts[0]!.error).toContain('"media" must be an object')
    expect(series.posts[1]!.error).toBe('The card could not be drawn: this window has no canvas.')
    expect(count('opportunities')).toBe(0)

    // "Try again" on the second: only that one is written, now with a window that draws.
    const window = openWindow()
    const retried = await call('studio.series.retry', { postId: series.posts[1]!.id })
    expect(retried.running).toBe(true)
    series = await finished(s)
    expect(series.posts.map((p) => p.state)).toEqual(['failed', 'done'])
    expect(draftOf(series.posts[1]!.opportunityId as string).card?.headline).toBe(HEADLINE)
    // A made post is not written again, and a row of a series that is gone is refused.
    await expect(call('studio.series.retry', { postId: series.posts[1]!.id })).rejects.toThrow('Only a post that was not made can be written again.')
    await expect(call('studio.series.retry', { postId: 'gone' })).rejects.toThrow('That series is not kept any more.')
    await call('studio.series.retry', { postId: series.posts[0]!.id })
    series = await finished(s)
    window.close()
    expect(series.posts.map((p) => p.state)).toEqual(['done', 'done'])
    expect(count('opportunities')).toBe(2)
  })

  it('Stop lets the post being written finish and leaves the rest unmade; what was made stays', async () => {
    const s = await stage()
    let id = ''
    let stoppedAs: StudioSeries | null = null
    world.engine.on('drafts.write', async () => {
      // The writer may be asked before `make` has answered: it waits for the id it stops.
      while (id === '') await new Promise((resolve) => setImmediate(resolve))
      stoppedAs = await call('studio.series.stop', { id })
      return post('The one in the making')
    })
    const rows = await rowsFor(s, s.angles, [world.channel.id])
    id = (await make(s, rows)).id
    const series = await finished(s)
    expect((stoppedAs as StudioSeries | null)?.posts.map((p) => p.state)).toEqual(['writing', 'stopped', 'stopped'])
    expect(series.posts.map((p) => p.state)).toEqual(['done', 'stopped', 'stopped'])
    expect(world.engine.calls).toHaveLength(1)
    expect(world.opportunity(series.posts[0]!.opportunityId as string)).toMatchObject({ state: 'draft', scheduledAt: rows[0]!.at })
    // Stopping a series that is not being written changes nothing.
    expect((await call('studio.series.stop', { id })).posts.map((p) => p.state)).toEqual(['done', 'stopped', 'stopped'])
  })

  it('keeps every series of the session, the newest first, and shows what became of each draft', async () => {
    const s = await stage()
    world.engine.on('drafts.write', post('A title'))
    const first = await make(s, await rowsFor(s, s.angles.slice(0, 2), [world.channel.id]))
    await finished(s)
    // The times of the first series are held now: the second is laid around them.
    const again = await rowsFor(s, s.angles.slice(1), [world.channel.id])
    expect(again.map((row) => row.at)).not.toContain(first.posts[0]!.plannedAt)
    const second = await make(s, again, 'weekly')
    await finished(s)
    const listed = await call('studio.series.list', { sessionId: s.session.id })
    expect(listed.map((series) => [series.id, series.rhythm, series.posts.length])).toEqual([
      [second.id, 'weekly', 2],
      [first.id, 'daily', 2]
    ])
    // A draft the owner deleted in Posts is no longer there to open.
    const deleted = listed[1]!.posts[0]!
    await call('opportunities.reject', { id: deleted.opportunityId as string, reason: 'Deleted.' })
    const after = (await call('studio.series.list', { sessionId: s.session.id }))[1]!.posts[0]!
    expect([after.state, after.opportunityId, after.standing]).toEqual(['done', null, null])
  })

  it('a run does not outlive the application: rows still to be written are shown as stopped', async () => {
    const s = await stage()
    world.engine.on('drafts.write', post('A title'))
    await make(s, await rowsFor(s, s.angles, [world.channel.id]))
    const series = await finished(s)
    world.core.db.prepare("UPDATE studio_series_posts SET state = 'waiting' WHERE id = ?").run(series.posts[2]!.id)
    world.core.db.prepare("UPDATE studio_series_posts SET state = 'writing' WHERE id = ?").run(series.posts[1]!.id)
    // What the start of the application does.
    const { StudioSeries: Service } = await import('./series')
    new Service(world.core, { get: () => s.session } as never, {} as never, {} as never)
    expect((await call('studio.series.list', { sessionId: s.session.id }))[0]!.posts.map((p) => p.state)).toEqual(['done', 'stopped', 'stopped'])
  })
})

describe('what a series is refused for', () => {
  const refusal = async (work: Promise<unknown>): Promise<string> => work.then(() => 'accepted').catch((error: { code?: string; message?: string }) => `${error.code}: ${error.message}`)

  it('rows that are not of this session or this product, too few angles, too many posts, a time that clashes; nothing is kept and no AI is asked', async () => {
    const s = await stage()
    const rows = await rowsFor(s, s.angles, [world.channel.id])
    const sessionId = s.session.id
    const base = { sessionId, rhythm: 'daily' as const, firstDay: tomorrowOf(world.clock.now()) }
    expect(await refusal(call('studio.series.make', { ...base, rows: [] }))).toMatch(/^invalid_input: The series has no posts/)
    expect(await refusal(call('studio.series.make', { ...base, rhythm: 'hourly' as never, rows }))).toMatch(/^invalid_input: Choose how often/)
    expect(await refusal(call('studio.series.make', { ...base, firstDay: 'soon', rows }))).toMatch(/^invalid_input: Choose the first day/)
    expect(await refusal(call('studio.series.make', { ...base, rows: rows.slice(0, 1) }))).toMatch(/^invalid_input: A series is made of 2 to 10 angles/)
    expect(await refusal(call('studio.series.make', { ...base, rows: [{ ...rows[0]!, angleId: 'nope' }, rows[1]!] }))).toMatch(/not an angle of this session any more/)
    expect(await refusal(call('studio.series.make', { ...base, rows: [{ ...rows[0]!, channelId: 'nope' }, rows[1]!] }))).toMatch(/a channel that cannot take posts/)
    expect(await refusal(call('studio.series.make', { ...base, rows: [rows[0]!, rows[0]!, rows[1]!] }))).toMatch(/is planned for .* twice/)
    expect(await refusal(call('studio.series.make', { ...base, rows: [rows[0]!, { ...rows[1]!, at: rows[0]!.at }] }))).toMatch(/^invalid_input: “The (route|ring)” on .*: Two posts of the series are on one day in this channel\./)
    expect(await refusal(call('studio.series.make', { ...base, rows: [rows[0]!, { ...rows[1]!, at: new Date(world.clock.now().getTime() - 60_000).toISOString() }] }))).toMatch(/This time has passed\./)
    const many = Array.from({ length: 31 }, () => rows[0]!)
    expect(await refusal(call('studio.series.make', { ...base, rows: many }))).toMatch(/^invalid_input: A series makes at most 30 posts/)
    // A dropped angle is no part of a series.
    await call('studio.angles.update', { id: s.angles[0]!.id, status: 'dropped' })
    expect(await refusal(call('studio.series.make', { ...base, rows }))).toMatch(/not an angle of this session any more/)

    expect(count('studio_series')).toBe(0)
    expect(count('opportunities')).toBe(0)
    expect(world.engine.calls).toEqual([])
  })

  it('a time another unsent post of the channel holds, no engine, no approved statement, and a second series while one is written', async () => {
    const s = await stage()
    const rows = await rowsFor(s, s.angles, [world.channel.id])
    const base = { sessionId: s.session.id, rhythm: 'daily' as const, firstDay: dayKeyOf(world.clock.now()) }
    const held = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Held', text: 'A post.' } })
    await call('publications.schedule', { id: held.opportunity.id, at: rows[0]!.at })
    expect(await refusal(call('studio.series.make', { ...base, rows }))).toMatch(/Another post of this channel is planned for this time\./)
    await call('publications.schedule', { id: held.opportunity.id, at: null })

    world.engine.installed = false
    expect(await refusal(call('studio.series.make', { ...base, rows }))).toMatch(/^engine_unavailable/)
    world.engine.installed = true
    const claims = world.knowledge.approved
    world.knowledge.approved = []
    expect(await refusal(call('studio.series.make', { ...base, rows }))).toMatch(/^no_knowledge/)
    world.knowledge.approved = claims
    expect(count('studio_series')).toBe(0)

    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    world.engine.on('drafts.write', async () => {
      await gate
      return post('A title')
    })
    await call('studio.series.make', { ...base, rows })
    expect(await refusal(call('studio.series.make', { ...base, rows }))).toMatch(/^busy: A series of this session is being written right now/)
    release()
    expect((await finished(s)).posts.map((p) => p.state)).toEqual(['done', 'done', 'done'])
  })
})
