// Who goes first on an account (2026-12-04): the owner pressed Send twice and both failed at once with "The AI is already working on …", because a look
// the schedule had just started held the account. The owner's action comes first, reading waits: a send stops a look of its account and starts; a send
// behind another mission that acts, or the owner's own check of the account, waits its turn for a bounded time and says so; looks the schedule starts
// never run two at once on one account, nor beside a mission that acts or waits there, nor in the minutes after one. These tests run the real AI agent
// service with the scripted engine, a real channel and its account check (DEC-105).

import { describe, expect, it } from 'vitest'
import type { ApprovedContent, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import type { WatchBrief, WatchMissionRequest, WatchMissionService, WatchOutcome } from '../browser-agent/watch'
import { translateText } from '../../shared/i18n/translate'
import { makeReadyWorld, passAccountCheck, type World } from './test-helpers'

const PROFILE = 'https://fake.test/u/natal_bot'
/** The owner's approved reply in a thread of the channel's community. */
const REPLY: ApprovedContent = { kind: 'reply', title: null, text: 'Glad it helps. I work on Natal Mystic, so I am biased.', link: null, destination: 'https://fake.test/r/astrology/comments/abc/slug/def' }
const MINUTE = 60_000

/** A thread of the community: the page the reply is published on. */
const THREAD = 'https://fake.test/r/astrology/comments/abc/slug/'
const thread = {
  url: THREAD,
  title: 'A thread',
  text: 'A thread about charts',
  alerts: [] as string[],
  humanCheck: '',
  elements: [
    { ref: 'e1', role: 'textarea', name: 'Add a comment' },
    { ref: 'e4', role: 'button', name: 'Reply' }
  ]
}

interface Turns {
  w: World
  channelId: string
  url: string
}

async function ready(): Promise<Turns> {
  const w = await makeReadyWorld()
  w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'natal_bot' WHERE id = ?").run(w.account.id)
  const channel = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
  // The owner replies in this community: a channel left on observe with nothing sent is only watched, and "Check the account now" is refused there.
  w.core.db.prepare("UPDATE channels SET mode = 'approval' WHERE id = ?").run(channel.id)
  w.t.browser.page(w.account.id).responses = [
    { match: 'agent-snapshot', value: thread },
    { match: 'ppd-field e1', value: REPLY.text },
    { match: 'ppd-form-text', value: [] }
  ]
  passAccountCheck(w, PROFILE)
  return { w, channelId: channel.id, url: channel.url }
}

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))
/** Waits, by short real steps, until the condition holds; a mission waiting its turn looks again every half second. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 300 && !done(); i++) await tick(10)
  expect(done()).toBe(true)
}

type Call = (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>
const tools = (x: Turns): Call => (name, args = {}) => x.w.t.bridge.host.call(name, args)
const labels = (x: Turns): string[] => x.w.t.engine.calls.map((call) => call.label)
const logged = (x: Turns): string[] => x.w.core.log.list(100).map((event) => event.message)
const agents = (x: Turns): WatchMissionService => x.w.core.services.watchMissions as WatchMissionService

/** The AI of a look keeps looking until the application stops it: a call refused because its run was stopped ends it. */
function looksUntilStopped(x: Turns, label: 'agent.watch' | 'agent.accountCheck' = 'agent.watch'): void {
  x.w.t.engine.on(label, async () => {
    for (let i = 0; i < 200; i++) {
      if ((await tools(x)('browser_snapshot')).isError) return 'Stopped.'
      await tick(5)
    }
    return 'Looked.'
  })
}

/** The AI of a publication: it looks, has the application type and press, and says it is done. */
function publishes(x: Turns): void {
  x.w.t.engine.on('agent.post', async () => {
    await tools(x)('browser_snapshot')
    const submitted = await tools(x)('browser_submit', { text_ref: 'e1', submit_ref: 'e4' })
    if (submitted.isError) throw new Error(`the press was refused: ${submitted.text}`)
    await tools(x)('report_result', { status: 'done', reason: 'Posted.' })
    return 'Posted.'
  })
}

const brief = (x: Turns): WatchBrief => ({
  platform: 'Fake',
  languages: ['en'],
  channelTarget: 'r/astrology',
  channelUrl: x.url,
  accountLabel: x.w.account.label,
  accountIdentity: 'natal_bot',
  product: { name: 'Natal Mystic', websiteUrl: null, description: null },
  goals: [],
  topics: ['astrology'],
  queries: [],
  places: [{ label: 'The channel', url: x.url }],
  firstLook: false,
  lookBackDays: 30,
  since: '2026-11-01T00:00:00.000Z',
  known: [],
  maxPosts: 10,
  maxCalls: 400
})

function watch(x: Turns, over: Partial<WatchMissionRequest> = {}): Promise<WatchOutcome> {
  return agents(x).watch({ accountId: x.w.account.id, channelId: x.channelId, hosts: ['fake.test'], brief: brief(x), record: () => ({ stored: 0, known: 0 }), scheduled: true, ...over })
}


function send(x: Turns, over: Partial<PostMissionRequest> = {}): Promise<PostMissionOutcome> {
  const request: PostMissionRequest = {
    accountId: x.w.account.id,
    accountLabel: x.w.account.label,
    authority: new TestAuthority(x.w.core.tickets, REPLY, x.w.account.id),
    hosts: ['fake.test'],
    platform: 'Fake',
    facts: [],
    channelId: x.channelId,
    ...over
  }
  return (x.w.core.services.postMissions as NonNullable<typeof x.w.core.services.postMissions>).run(request)
}

const checkNow = (x: Turns) => x.w.call('channels.runAccountCheck', { channelId: x.channelId })
const lastCheck = async (x: Turns) => (await x.w.call('channels.accountCheck', { channelId: x.channelId })).lastCheck

describe('a send during a look the schedule started', () => {
  it('stops the look with words that say why, publishes, and keeps the schedule off the account for a few minutes; the look is nobody\'s failure', async () => {
    const x = await ready()
    looksUntilStopped(x)
    publishes(x)
    const look = watch(x, { checkAccount: true })
    await until(() => labels(x).includes('agent.watch'))

    const outcome = await send(x)

    expect(outcome).toMatchObject({ ended: 'finished', committed: true })
    expect(await look).toMatchObject({ ended: 'busy', reported: null })
    const words = "Stopped looking at r/astrology so that the owner's post could be sent."
    expect(logged(x)).toContain(words)
    expect(translateText(words, 'ru')).toBe('Просмотр r/astrology остановлен, чтобы отправить ваш пост.')
    // The look's check passed a moment ago, so the send only opened the channel again: the AI was not asked to check a second time.
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.watch', 'agent.post'])
    expect(x.w.t.browser.page(x.w.account.id).log.filter((line) => line === `goto ${x.url}`)).toHaveLength(2)

    // The stopped look is not started again at once: the schedule waits a few minutes, while the owner's own look may run.
    const rest = `The AI has just worked on ${x.w.account.label}: its channels are looked at again in a few minutes.`
    expect(await agents(x).watchReady(x.w.account.id, { scheduled: true })).toEqual({ ready: false, reason: rest })
    expect(translateText(`The channel was not looked at: ${rest}`, 'ru')).toBe(`Канал не просмотрен: ИИ только что работал в аккаунте ${x.w.account.label}: его каналы будут просмотрены снова через несколько минут.`)
    expect(await agents(x).watchReady(x.w.account.id)).toEqual({ ready: true, reason: null })
    x.w.t.clock.advance(5 * MINUTE)
    expect(await agents(x).watchReady(x.w.account.id, { scheduled: true })).toEqual({ ready: true, reason: null })
  })

  it('leaves no pass behind when the look was stopped in the middle of its account check: the send checks the account itself', async () => {
    const x = await ready()
    publishes(x)
    let checks = 0
    x.w.t.engine.on('agent.accountCheck', async () => {
      checks += 1
      if (checks === 1) {
        // The look's check: still reading the page when the send comes.
        for (let i = 0; i < 200; i++) {
          if ((await tools(x)('browser_snapshot')).isError) return 'Stopped.'
          await tick(5)
        }
      }
      await tools(x)('identity_record', { name: 'Natal Bot', profile_url: PROFILE })
      return 'Checked.'
    })
    x.w.t.browser.page(x.w.account.id).responses.push({ match: 'profile-links', value: [PROFILE] })
    const look = watch(x, { checkAccount: true })
    await until(() => labels(x).includes('agent.accountCheck'))

    const outcome = await send(x)

    expect(await look).toMatchObject({ ended: 'busy' })
    expect(outcome).toMatchObject({ ended: 'finished', committed: true })
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.accountCheck', 'agent.post'])
    // The unfinished check of the stopped look was kept nowhere: not as a failed check of the channel, and not as a pass. The channel shows the send's own.
    expect(logged(x).filter((line) => line.startsWith('Account check of r/astrology') && line.includes('): stopped.'))).toEqual([])
    expect(await lastCheck(x)).toMatchObject({ passed: true })
  })
})

describe('a send while another mission that acts holds the account', () => {
  it('waits for the owner\'s own "Check the account now", says that it waits, and starts when the check is over', async () => {
    const x = await ready()
    publishes(x)
    let release = (): void => undefined
    x.w.t.engine.on('agent.accountCheck', async () => {
      await new Promise<void>((resolve) => (release = resolve))
      await tools(x)('identity_record', { name: 'Natal Bot', profile_url: PROFILE })
      return 'Checked.'
    })
    const checking = checkNow(x)
    await until(() => labels(x).includes('agent.accountCheck'))
    const told: boolean[] = []

    const sending = send(x, { waiting: (on) => void told.push(on) })
    await until(() => told.length === 1)

    expect(told).toEqual([true])
    expect(translateText(`Waiting for the AI to finish with ${x.w.account.label}.`, 'ru')).toBe(`Ждёт, пока ИИ закончит работу с ${x.w.account.label}.`)
    // While the send waits, no look the schedule starts takes the account, and neither does a look on the owner's press.
    expect(await agents(x).watchReady(x.w.account.id, { scheduled: true })).toMatchObject({ ready: false })
    expect(await agents(x).watchReady(x.w.account.id)).toMatchObject({ ready: false })
    expect(labels(x)).toEqual(['agent.accountCheck'])

    release()
    await checking
    expect(await sending).toMatchObject({ ended: 'finished', committed: true })
    expect(told).toEqual([true, false])
    // The owner's check passed a moment before: the send trusted it.
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
  })

  it('is not made after a quarter of an hour of waiting, and says in plain words what kept the account', async () => {
    const x = await ready()
    publishes(x)
    let release = (): void => undefined
    let looks = 0
    // Only the first look waits: it names nobody, so the check looks once more, and that look answers at once.
    x.w.t.engine.on('agent.accountCheck', async () => {
      looks += 1
      if (looks === 1) await new Promise<void>((resolve) => (release = resolve))
      return 'Checked.'
    })
    const checking = checkNow(x).catch(() => undefined)
    await until(() => labels(x).includes('agent.accountCheck'))
    const told: boolean[] = []
    const sending = send(x, { waiting: (on) => void told.push(on) })
    await until(() => told.length === 1)

    x.w.t.clock.advance(15 * MINUTE)

    const why = `The AI was still busy with the account check you asked for on ${x.w.account.label} after 15 minutes of waiting.`
    await expect(sending).rejects.toMatchObject({ code: 'agent_running', message: why })
    expect(told).toEqual([true, false])
    expect(labels(x)).toEqual(['agent.accountCheck'])
    // The send flow holds the post with these words around it (MissionPublisher's "could not start"), in Russian too.
    expect(translateText(`Not sent: The AI browser could not start: ${why} The approval is kept; press Send to try again.`, 'ru')).toBe(
      `Не отправлено: браузер ИИ не смог начать работу. После 15 минут ожидания ИИ всё ещё был занят в аккаунте ${x.w.account.label}: проверка аккаунта, которую вы запросили. Одобрение сохранено; нажмите «Отправить», чтобы попробовать снова.`
    )
    release()
    await checking
  })
})

describe('looks the schedule starts', () => {
  it('never run two at once on one account; the owner\'s own look may still run beside one', async () => {
    const x = await ready()
    looksUntilStopped(x)
    const first = watch(x)
    await until(() => labels(x).includes('agent.watch'))

    await expect(watch(x)).rejects.toMatchObject({ code: 'agent_running', message: `The AI is already working on ${x.w.account.label}.` })
    expect(await agents(x).watchReady(x.w.account.id, { scheduled: true })).toMatchObject({ ready: false })
    expect(labels(x).filter((label) => label === 'agent.watch')).toHaveLength(1)

    x.w.t.engine.on('agent.watch', async () => 'Looked.')
    expect(await watch(x, { scheduled: false })).toMatchObject({ ended: 'finished' })

    await x.w.call('agent.stop', { accountId: x.w.account.id })
    expect(await first).toMatchObject({ ended: 'stopped' })
  })
})
