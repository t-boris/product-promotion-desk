// The set-up the tests of a series of the Studio share: a product with two channels and a session with material and three angles, the answers of
// the writers, and what is asked of the core. A test file closes the stage after each of its tests with `closeStage`.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { StudioAngle, StudioSessionDetail } from '../../shared/studio'
import { planSeries, tomorrowOf, type SeriesRow, type StudioSeries } from '../../shared/studio-series'
import type { Channel } from '../../shared/types'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { mp4Bytes } from '../testing/fakes'

export const PICTURE = join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png')

export let world: World
export let dataDir: string
export async function closeStage(): Promise<void> {
  await world.core.services.studioSeries?.idle()
  await closeWorld(world)
  rmSync(dataDir, { recursive: true, force: true })
}

export const call = <M extends Parameters<World['core']['router']['call']>[0]>(method: M, args: Parameters<typeof world.core.router.call<M>>[1]) => world.core.router.call(method, args)
export const pid = (): string => world.product.id
export const everyDayAt = (minute: number) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, minute }))
export const SCORES = { appeal: { value: 8, reason: 'r' }, clickbait: { value: 2, reason: 'r' }, honesty: { value: 9, reason: 'r' }, effort: { value: 4, reason: 'r' } }
export const angle = (title: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ title, hook: `Hook of ${title}`, sketch: `How ${title} goes.`, audience: 'Couples', format: 'picture', platforms: ['fake'], scores: SCORES, risks: '', needs: '', ...over })
export const CAPTION = 'Tu fecha, hora y lugar de nacimiento bastan para leer tu carta. ✨ #astrologia'
export const TEXT = 'It builds a natal chart from your birth date, time and place.'
export const HEADLINE = 'Tu carta natal en tres datos'
export const PICTURE_IDEA = { kind: 'picture', suggestion: 'Кольцо на ладони крупным планом, на фоне моря на закате.' }
export const VIDEO_IDEA = { kind: 'video', suggestion: 'Короткое видео: яхта выходит из гавани, в конце ответ «да».' }
export const caption = (over: Record<string, unknown> = {}): string => JSON.stringify({ caption: CAPTION, headline: HEADLINE, media: PICTURE_IDEA, usedClaimIds: ['c1'], statesProductFacts: true, ...over })
export const post = (title: string, over: Record<string, unknown> = {}): string => JSON.stringify({ title, text: TEXT, media: VIDEO_IDEA, usedClaimIds: ['c1'], statesProductFacts: true, ...over })
/** A window that draws cards: it answers the core's request as the application's window does, with a picture it stored in the library. */
export function openWindow(): { asked: { headline: string; style: string }[]; close: () => void } {
  const asked: { headline: string; style: string }[] = []
  const close = world.core.events.subscribe((event) => {
    if (event.type !== 'card') return
    asked.push({ headline: event.card.headline, style: event.card.style })
    void call('media.add', { productId: event.productId, name: 'card.png', base64: readFileSync(PICTURE).toString('base64'), origin: 'card', description: event.card.headline }).then((item) => call('studio.cards.drawn', { requestId: event.requestId, mediaId: item.id }))
  })
  return { asked, close }
}
export const suggestionOf = (opportunityId: string) => call('studio.suggestions.ofPost', { opportunityId })
export const block = (prompt: string, tag: string): string => prompt.slice(prompt.indexOf(`<${tag}>\n`) + tag.length + 3, prompt.indexOf(`\n</${tag}>`))
export const count = (table: string): number => (world.core.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

export interface Stage {
  session: StudioSessionDetail
  insta: Channel
  angles: StudioAngle[]
}

/**
 * A product with an article channel (posting at 09:30) and an Instagram channel in Spanish (posting at 18:00), and a session with a picture and a
 * video as material and three angles: the second stands on the picture, the third on the video.
 */
export async function stage(): Promise<Stage> {
  dataDir = mkdtempSync(join(tmpdir(), 'ppd-series-'))
  world = makeWorld({ deps: { dataDir } })
  world.setRole(world.account.id, null)
  // The account is worked through a key: its channels are the owner's own places.
  world.core.db.prepare("UPDATE accounts SET access = 'api' WHERE id = ?").run(world.account.id)
  world.setSettings(world.channel.id, { postingSlots: everyDayAt(9 * 60 + 30), limits: { perHour: 50, perDay: 50 } })
  const insta = world.addChannel({ platform: 'instagram', reads: false, target: '@vivaa', settings: { languages: ['es'], style: 'warm', postingSlots: everyDayAt(18 * 60) } })
  const idea = await call('studio.ideas.add', { productId: pid(), title: 'A proposal on a yacht', detail: 'Show the route and the sunset.' })
  const session = await call('studio.sessions.open', { productId: pid(), ideaId: idea.id })
  mkdirSync(join(dataDir, 'in'))
  writeFileSync(join(dataDir, 'in', 'yacht.mp4'), mp4Bytes('yacht.mp4'))
  await call('studio.materials.addFiles', { sessionId: session.id, paths: [PICTURE, join(dataDir, 'in', 'yacht.mp4')] })
  world.engine.on(
    'studio.talk',
    JSON.stringify({
      reply: 'Three ways in.',
      angles: [angle('The route'), angle('The ring', { uses: [{ material: 'm1', atSeconds: null, why: 'the ring is in it' }] }), angle('The answer', { format: 'video', uses: [{ material: 'm2', atSeconds: 3, why: 'she says yes' }] })],
      summary: 'Angles for the yacht post.'
    })
  )
  const talked = await call('studio.sessions.say', { id: session.id, ask: 'angles' })
  // In the order the AI gave them.
  const angles = ['The route', 'The ring', 'The answer'].map((title) => talked.angles.find((known) => known.title === title) as StudioAngle)
  world.engine.calls.length = 0
  return { session: talked, insta, angles }
}

export async function rowsFor(s: Stage, angles: StudioAngle[], channelIds: string[], rhythm: 'daily' | 'weekly' = 'daily'): Promise<SeriesRow[]> {
  const { channels } = await call('studio.series.options', { sessionId: s.session.id })
  return planSeries({ angleIds: angles.map((a) => a.id), channels: channels.filter((channel) => channelIds.includes(channel.id)), rhythm, firstDay: tomorrowOf(world.clock.now()), now: world.clock.now() })
}
export const make = (s: Stage, rows: SeriesRow[], rhythm: 'daily' | 'weekly' = 'daily'): Promise<StudioSeries> => call('studio.series.make', { sessionId: s.session.id, rhythm, firstDay: tomorrowOf(world.clock.now()), rows })
export async function finished(s: Stage): Promise<StudioSeries> {
  await world.core.services.studioSeries?.idle()
  return (await call('studio.series.list', { sessionId: s.session.id }))[0] as StudioSeries
}
export const draftOf = (opportunityId: string) => world.core.repos.latestDraft(opportunityId)!
