// A post made from an idea of the Studio arrives written (owner, 2026-12-04: "there must be no empty place when we make a post from an idea"):
// the one call of the form's writer gives the text, the title or the card's headline, and one line about which picture or video would suit the
// post. The line is said to the owner in the application's language, kept, saved with the post and translated like every text of the Studio.
// What is published stays in the channel's language, and nothing is saved, approved or sent by the writing.

import { afterEach, describe, expect, it } from 'vitest'
import { originIds, originOfAskedIdea, originOfIdea, originOfSession, postAbout, suggestionLabel, type StudioSessionDetail } from '../../shared/studio'
import type { Channel } from '../../shared/types'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { AiError } from '../ports'
import { CardRequests } from './card-requests'

let world: World
afterEach(async () => closeWorld(world))

const pid = (): string => world.product.id
const call = <M extends Parameters<World['core']['router']['call']>[0]>(method: M, args: Parameters<typeof world.core.router.call<M>>[1]) => world.core.router.call(method, args)
const block = (prompt: string, tag: string): string => prompt.slice(prompt.indexOf(`<${tag}>\n`) + tag.length + 3, prompt.indexOf(`\n</${tag}>`))
const count = (table: string): number => (world.core.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
const refusal = async (work: Promise<unknown>): Promise<string> => work.then(() => 'accepted').catch((error: { code?: string; message?: string }) => `${error.code}: ${error.message}`)

const SCORES = { appeal: { value: 8, reason: 'r' }, clickbait: { value: 2, reason: 'r' }, honesty: { value: 9, reason: 'r' }, effort: { value: 4, reason: 'r' } }
const angle = (title: string): Record<string, unknown> => ({ title, hook: `Hook of ${title}`, sketch: `How ${title} goes.`, audience: 'Couples', format: 'picture', platforms: ['fake'], scores: SCORES, risks: '', needs: '' })
const CAPTION = 'Tu fecha, hora y lugar de nacimiento bastan para leer tu carta. ✨ #astrologia'
const HEADLINE = 'Tu carta natal en tres datos'
const TEXT = 'It builds a natal chart from your birth date, time and place.'
const ADVICE = 'Кольцо на ладони крупным планом, на фоне моря на закате.'
const written = (over: Record<string, unknown> = {}): string => JSON.stringify({ caption: CAPTION, headline: HEADLINE, media: { kind: 'picture', suggestion: ADVICE }, usedClaimIds: ['c1'], statesProductFacts: true, ...over })
const article = (over: Record<string, unknown> = {}): string => JSON.stringify({ title: 'Three facts are enough', text: TEXT, media: { kind: 'video', suggestion: ADVICE }, usedClaimIds: ['c1'], statesProductFacts: true, ...over })

interface Stage {
  session: StudioSessionDetail
  insta: Channel
}

/** An idea developed in a session: three angles (the first chosen, the second kept, the third only proposed) and a note as material. */
async function stage(): Promise<Stage> {
  world = makeWorld()
  world.setRole(world.account.id, null)
  world.core.settings.setRaw('app', { ...world.core.settings.app(), language: 'ru' })
  const insta = world.addChannel({ platform: 'instagram', reads: false, target: '@vivaa', settings: { languages: ['es'], style: 'warm' } })
  const idea = await call('studio.ideas.add', { productId: pid(), title: 'Предложение на яхте', detail: 'Показать маршрут и закат.' })
  const session = await call('studio.sessions.open', { productId: pid(), ideaId: idea.id })
  await call('studio.materials.addNote', { sessionId: session.id, text: 'She said yes at 19:42, off the lighthouse.' })
  world.engine.on('studio.talk', JSON.stringify({ reply: 'Три захода.', angles: [angle('Маршрут'), angle('Кольцо'), angle('Ответ')], summary: 'Углы для поста о яхте.' }))
  const talked = await call('studio.sessions.say', { id: session.id, ask: 'angles' })
  const byTitle = (title: string): string => talked.angles.find((known) => known.title === title)!.id
  await call('studio.sessions.choose', { id: session.id, angleId: byTitle('Маршрут') })
  await call('studio.angles.update', { id: byTitle('Кольцо'), status: 'kept' })
  world.engine.calls.length = 0
  return { session: await call('studio.sessions.get', { id: session.id }), insta }
}

describe('"Make a post" on an idea finds what the idea was developed with', () => {
  it('an idea developed in a session brings the session: its chosen angle, its material and its kept angles; an idea nobody developed goes alone', async () => {
    const s = await stage()
    const idea = s.session.idea!
    const found = await call('studio.sessions.ofIdea', { ideaId: idea.id })
    expect(found?.id).toBe(s.session.id)
    expect(originOfAskedIdea(idea, found)).toEqual(originOfSession(s.session))
    expect(originOfAskedIdea(idea, found).angle?.title).toBe('Маршрут')

    const bare = await call('studio.ideas.add', { productId: pid(), title: 'A bare idea' })
    const sessions = count('studio_sessions')
    expect(await call('studio.sessions.ofIdea', { ideaId: bare.id })).toBeNull()
    // Asking opens nothing.
    expect(count('studio_sessions')).toBe(sessions)
    expect(originOfAskedIdea(bare, null)).toEqual(originOfIdea(bare))
    // A session of another idea is never taken for this one's.
    expect(originOfAskedIdea(bare, found)).toEqual(originOfIdea(bare))
  })
})

describe('the picture post written from an idea', () => {
  it('one call gives the caption, the headline of the card and the line about the picture, with the idea, the angle, the kept angles and the material', async () => {
    const s = await stage()
    world.engine.on('quick.caption', written())
    const before = { opportunities: count('opportunities'), drafts: count('drafts') }
    const about = postAbout(originOfSession(s.session))

    const result = await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', idea: about, sessionId: s.session.id, propose: true })
    expect(result).toMatchObject({ caption: CAPTION, headline: HEADLINE, suggestion: { kind: 'picture', text: ADVICE } })
    expect(result.suggestion!.id).toBeTruthy()
    expect(suggestionLabel(result.suggestion!.kind)).toBe('Suggested picture:')

    // One call, with no tool; nothing is saved by the writing.
    expect(world.engine.calls.map((c) => c.label)).toEqual(['quick.caption'])
    expect([count('opportunities'), count('drafts')]).toEqual([before.opportunities, before.drafts])
    const task = world.engine.calls[0]!
    // What the writer was given: the idea with its chosen angle, the other kept angle (never the one only proposed), and the owner's note.
    expect(block(task.prompt, 'idea')).toContain('Предложение на яхте. Показать маршрут и закат. Chosen angle: Маршрут.')
    expect(block(task.prompt, 'kept_angles')).toBe('- Кольцо: Hook of Кольцо')
    expect(block(task.prompt, 'material')).toContain('She said yes at 19:42')
    // The post is in the channel's language; the advice is in the application's.
    expect((JSON.parse(block(task.prompt, 'context')) as { channel: { languages: string[] } }).channel.languages).toEqual(['es'])
    expect(task.system).toContain('in the first of context.channel.languages')
    expect(task.system).toContain('write it in Russian, the language the owner reads the application in, whatever language the post is in')
    expect(task.system).toContain('"headline" is the one line shown on the card')
    expect(task.prompt).toContain('{"caption":"the whole caption","headline":"the one line on the card","media":{"kind":"picture or video","suggestion":"one plain sentence for the owner"},')
  })

  it('a video post asks for no headline; without `propose`, and for an improvement, the help is what it was', async () => {
    const s = await stage()
    world.engine.on('quick.caption', written({ headline: undefined, media: { kind: 'video', suggestion: ADVICE } }))
    const video = await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', video: true, propose: true })
    expect(video.headline).toBeUndefined()
    expect(video.suggestion).toMatchObject({ kind: 'video' })
    expect(world.engine.calls.at(-1)!.prompt).not.toContain('"headline"')

    const kept = count('studio_suggestions')
    world.engine.on('quick.caption', JSON.stringify({ caption: CAPTION, usedClaimIds: ['c1'], statesProductFacts: true }))
    expect(await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '' })).toEqual({ caption: CAPTION })
    expect(world.engine.calls.at(-1)!.system).not.toContain('"media"')
    // An improvement of the owner's caption changes the caption only, whatever the window asked.
    expect(await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: 'Mi carta natal.', propose: true })).toEqual({ caption: CAPTION })
    expect(world.engine.calls.at(-1)!.prompt).not.toContain('"media"')
    expect(count('studio_suggestions')).toBe(kept)
  })

  it('an answer without the headline or the advice is handed back once, and then refused in words: the form shows the error, never half a post', async () => {
    const s = await stage()
    world.engine.on('quick.caption', written({ headline: '' }))
    world.engine.on('quick.caption.repair', written())
    expect(await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', propose: true })).toMatchObject({ caption: CAPTION, headline: HEADLINE })
    expect(world.engine.calls.at(-1)!.prompt).toContain('"headline" is empty')

    world.engine.on('quick.caption', written({ media: { kind: 'poster', suggestion: ADVICE } }))
    world.engine.on('quick.caption.repair', written({ media: { kind: 'picture', suggestion: 'See https://evil.example/x' } }))
    expect(await refusal(call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', propose: true }))).toMatch(/^suggest_failed: .*"media.suggestion" holds a link/)
    // The engine failing is the same refusal: an error the form shows with "Try again".
    world.engine.on('quick.caption', () => {
      throw new AiError('failed', 'The engine stopped answering.')
    })
    expect(await refusal(call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', propose: true }))).toBe('suggest_failed: The engine stopped answering.')
    expect(count('studio_suggestions')).toBe(1)
  })
})

describe('the article written from an idea', () => {
  it('one call gives the title, the text and the line about the picture or video; the kept angles and the material are given', async () => {
    const s = await stage()
    world.engine.on('drafts.write', article())
    const result = await call('drafts.refine', { field: 'post', channelId: world.channel.id, form: { title: '', text: '' }, about: postAbout(originOfSession(s.session)), sessionId: s.session.id, propose: true })
    expect(result).toMatchObject({ title: 'Three facts are enough', text: TEXT, suggestion: { kind: 'video', text: ADVICE } })
    expect(suggestionLabel(result.suggestion!.kind)).toBe('Suggested video:')
    const task = world.engine.calls.at(-1)!
    expect(block(task.prompt, 'kept_angles')).toBe('- Кольцо: Hook of Кольцо')
    expect(block(task.prompt, 'material')).toContain('She said yes at 19:42')
    expect(task.system).toContain('write it in Russian, the language the owner reads the application in')
    expect(task.prompt).toContain('"media":{"kind":"picture or video"')

    // Without `propose`, and for one field, nothing is asked and nothing is kept.
    const kept = count('studio_suggestions')
    world.engine.on('drafts.write', article({ media: undefined }))
    expect(await call('drafts.refine', { field: 'post', channelId: world.channel.id, form: { title: '', text: '' } })).toEqual({ title: 'Three facts are enough', text: TEXT })
    expect(world.engine.calls.at(-1)!.system).not.toContain('"media"')
    expect(count('studio_suggestions')).toBe(kept)
    // A session of another product gives the writer nothing of this one's.
    const other = world.addProduct()
    const theirs = world.addChannel({ productId: other.id, target: 'r/theirs' })
    await refusal(call('drafts.refine', { field: 'post', channelId: theirs.id, form: { title: '', text: '' }, sessionId: s.session.id }))
    expect(world.engine.calls.at(-1)!.prompt).not.toContain('kept_angles')
  })
})

describe('the suggestion is saved with the post, shown on it and translated', () => {
  it('a saved post remembers the line; every version of a post for several channels has it; nothing is approved', async () => {
    const s = await stage()
    world.engine.on('drafts.write', article())
    const { suggestion } = await call('drafts.refine', { field: 'post', channelId: world.channel.id, form: { title: '', text: '' }, sessionId: s.session.id, propose: true })
    const origin = originOfSession(s.session)
    expect(originIds(origin, suggestion)).toMatchObject({ sessionId: s.session.id, suggestionId: suggestion!.id })
    expect(originIds(null, suggestion)).toEqual({})

    const one = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Three facts are enough', text: TEXT }, ...originIds(origin, suggestion) })
    expect(await call('studio.suggestions.ofPost', { opportunityId: one.opportunity.id })).toEqual(suggestion)
    expect(one.opportunity.state).toBe('draft')
    expect(count('approvals')).toBe(0)

    const second = world.addChannel({ target: 'r/second' })
    const group = await call('postGroups.create', { productId: pid(), channelIds: [world.channel.id, second.id], draft: { title: 'Three facts are enough', text: TEXT }, ...originIds(origin, suggestion) })
    for (const version of group.versions) expect(await call('studio.suggestions.ofPost', { opportunityId: version.card.opportunity.id })).toEqual(suggestion)

    // A post made without one has none; a suggestion that is gone, or another product's, does not stop the save.
    const plain = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Plain', text: TEXT } })
    expect(await call('studio.suggestions.ofPost', { opportunityId: plain.opportunity.id })).toBeNull()
    const gone = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Gone', text: TEXT }, ...originIds(origin, { id: 'gone' }) })
    expect(await call('studio.suggestions.ofPost', { opportunityId: gone.opportunity.id })).toBeNull()
  })

  it('"Translate" reads the kept line, and changes nothing', async () => {
    const s = await stage()
    world.engine.on('quick.caption', written())
    const { suggestion } = await call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', propose: true })
    world.engine.on('studio.translate', JSON.stringify({ text: 'A ring on a palm, close up, the sea at sunset behind.' }))
    const translated = await call('studio.translate', { kind: 'suggestion', id: suggestion!.id, language: 'English' })
    expect(translated).toMatchObject({ kind: 'suggestion', id: suggestion!.id, language: 'English', fields: [{ key: 'text', text: 'A ring on a palm, close up, the sea at sunset behind.' }] })
    expect(JSON.parse(block(world.engine.calls.at(-1)!.prompt, 'texts'))).toEqual({ text: ADVICE })
    expect(world.engine.calls.at(-1)!.subject).toBe(`studio:${pid()}`)
    await expect(call('studio.translate', { kind: 'suggestion', id: 'gone', language: 'English' })).rejects.toThrow('That suggestion is not kept any more.')
  })

  it('a suggestion no post was saved with is removed after a week; one a post names stays', async () => {
    const s = await stage()
    world.engine.on('quick.caption', written())
    const ask = () => call('quick.caption', { productId: pid(), channelId: s.insta.id, platform: 'instagram', caption: '', propose: true })
    const [used, unused] = [(await ask()).suggestion!, (await ask()).suggestion!]
    const post = await call('publications.create', { channelId: world.channel.id, draft: { title: 'Kept', text: TEXT }, ...originIds(originOfSession(s.session), used) })
    world.core.db.prepare("UPDATE studio_suggestions SET created_at = '2020-01-01T00:00:00.000Z'").run()
    // What the start of the application does.
    const { StudioSuggestions } = await import('./suggestions')
    new StudioSuggestions(world.core)
    expect((world.core.db.prepare('SELECT id FROM studio_suggestions').all() as { id: string }[]).map((row) => row.id)).toEqual([used.id])
    expect(unused.id).not.toBe(used.id)
    expect(await call('studio.suggestions.ofPost', { opportunityId: post.opportunity.id })).toEqual(used)
  })
})

describe('the card of a post the core makes is drawn by a window', () => {
  it('the first answer is taken; a picture of another product, a window that could not draw and no window at all fail in words', async () => {
    const s = await stage()
    const card = { style: 'bold', colour: 'indigo', shape: 'square', headline: HEADLINE, headlineEdited: true } as const
    const cards = new CardRequests(world.core, 20)
    const requests: string[] = []
    const stop = world.core.events.subscribe((event) => {
      if (event.type === 'card') requests.push(event.requestId)
    })
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
    const mine = await call('media.add', { productId: pid(), name: 'card.png', base64: PNG, origin: 'card' })
    const other = world.addProduct()
    const theirs = await call('media.add', { productId: other.id, name: 'card.png', base64: PNG, origin: 'card' })

    const drawn = cards.draw(pid(), card)
    expect(cards.drawn({ requestId: requests[0]!, mediaId: mine.id })).toEqual({ taken: true })
    expect(await drawn).toMatchObject({ mediaId: mine.id, mime: 'image/png' })
    // A second window answering the same request is not taken.
    expect(cards.drawn({ requestId: requests[0]!, mediaId: mine.id })).toEqual({ taken: false })

    const foreign = refusal(cards.draw(pid(), card))
    cards.drawn({ requestId: requests[1]!, mediaId: theirs.id })
    expect(await foreign).toMatch(/^card_not_drawn: .*not in this product’s library/)
    const broken = refusal(cards.draw(pid(), card))
    cards.drawn({ requestId: requests[2]!, error: 'The card could not be drawn: this window has no canvas.' })
    expect(await broken).toBe('card_not_drawn: The card could not be drawn: this window has no canvas.')
    expect(await refusal(cards.draw(pid(), card))).toMatch(/^card_not_drawn: .*no window answered\. Open the window and try again\./)
    stop()
    expect(s.session.id).toBeTruthy()
  })
})
