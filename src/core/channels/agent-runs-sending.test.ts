// The wait after the press that publishes (live defect, 2026-12-05): a site goes on sending in the mission's page, a video for minutes, and the
// application, not the AI, keeps that page open and untouched until the site has finished. The looks themselves are tested in
// browser-agent/post-sending.test.ts.

import { describe, expect, it } from 'vitest'
import type { AgentRun } from '../../shared/types'
import { SENDING_BOUND_MS, SENDING_BOUND_VIDEO_MS, SENDING_POLL_MS, SENDING_QUIET_GAP_MS, stillSendingWords, type SendingLook } from '../browser-agent/post-sending'
import type { ApprovedContent, PostMissionOutcome, PostMissionRequest } from '../browser-agent/post-submit'
import { TestAuthority } from '../browser-agent/post-test-helpers'
import { makeReadyWorld, type World } from './test-helpers'

const REPLY: ApprovedContent = { kind: 'reply', title: null, text: 'Glad it helps. I work on Natal Mystic, so I am biased.', link: null, destination: 'https://fake.test/r/test/comments/abc/slug/def' }
const VIDEO: ApprovedContent = { kind: 'post', title: null, text: 'A short film about the chart of the week.', link: null, destination: 'https://fake.test/r/test', attachments: [{ name: 'video-1.mp4', path: '/nowhere/film.mp4', sha256: 'x' }] }

const QUIET: SendingLook = { busy: [], done: null, textShown: false }
const POSTING: SendingLook = { busy: ['words', 'percent'], done: null, textShown: false }

const thread = {
  url: 'https://fake.test/r/test/comments/abc/slug/',
  title: 'A thread',
  text: 'A thread about charts',
  alerts: [] as string[],
  humanCheck: '',
  elements: [
    { ref: 'e1', role: 'textarea', name: 'Add a comment' },
    { ref: 'e4', role: 'button', name: 'Reply' }
  ]
}

/**
 * A world whose page answers the looks after the press with `looks`, one each, the last one for ever. `seen` keeps, for every look, what was true
 * of the page at that moment: how many times it was closed, and whether anything was opened in it.
 */
async function ready(content: ApprovedContent, looks: SendingLook[]) {
  const w = await makeReadyWorld()
  const page = w.t.browser.page(w.account.id)
  const seen: { disposed: number; opened: number }[] = []
  let at = 0
  page.responses = [
    { match: 'agent-snapshot', value: thread },
    { match: 'ppd-field e1', value: content.text },
    { match: 'ppd-form-text', value: [] },
    {
      match: 'ppd-sending',
      get value() {
        seen.push({ disposed: page.disposed, opened: page.log.filter((l) => l.startsWith('goto')).length })
        const look = looks[Math.min(at, looks.length - 1)]
        at += 1
        return look
      }
    }
  ]
  const authority = new TestAuthority(w.core.tickets, content, w.account.id)
  const request: PostMissionRequest = { accountId: w.account.id, accountLabel: w.account.label, authority, hosts: ['fake.test'], platform: 'Fake', facts: [] }
  return { w, page, authority, request, seen }
}

const run = (w: World, request: PostMissionRequest): Promise<PostMissionOutcome> => (w.core.services.postMissions as NonNullable<typeof w.core.services.postMissions>).run(request)
const state = async (w: World): Promise<AgentRun> => (await w.call('agent.state', { accountId: w.account.id })) as AgentRun

/** The AI of these tests: the press is the authority's word, so a script sets it, then says what it likes. */
const theAIPresses = (w: World, authority: TestAuthority, report?: { status: string; reason: string }): void => {
  w.t.engine.on('agent.post', async () => {
    authority.committed = true
    if (report) await w.t.bridge.host.call('report_result', report)
    return 'Done.'
  })
}

describe('after the press the application waits for the site to finish sending', () => {
  it('keeps the page open and untouched while the site says "Posting… 40%", and lets it go only when that is gone on two looks', async () => {
    const { w, page, authority, request, seen } = await ready(VIDEO, [POSTING, POSTING, POSTING, POSTING, POSTING, QUIET, QUIET])
    theAIPresses(w, authority)
    // What the run shows the owner during each wait between two looks.
    const shown: string[] = []
    ;(w.core as { sleep: (ms: number) => Promise<void> }).sleep = async () => void shown.push((await state(w)).summary)

    const outcome = await run(w, request)

    // Seven looks: five that showed the upload, and the two quiet ones that end the wait.
    expect(seen).toHaveLength(7)
    // At every look the page was still the mission's: not closed, and nothing opened in it since the press.
    expect(seen.every((s) => s.disposed === 0 && s.opened === seen[0].opened)).toBe(true)
    expect(shown.slice(0, 5)).toEqual([0, 3, 6, 9, 12].map((seconds) => `Waiting for fake.test to finish sending the post (video uploads take a while)… ${seconds} s`))
    expect(outcome).toMatchObject({ committed: true, ended: 'finished', sending: { state: 'finished', waitedMs: 5 * SENDING_POLL_MS + SENDING_QUIET_GAP_MS, boundMs: SENDING_BOUND_VIDEO_MS } })
    // Only now is the page closed, and the run says the application reads the site.
    expect(page.disposed).toBe(1)
    const final = await state(w)
    expect(final).toMatchObject({ status: 'done', summary: expect.stringContaining('checking that the text is on the site') })
    // One line of the wait in the steps, however many looks it took.
    expect(final.lines.filter((l) => l.startsWith('Waiting for fake.test'))).toHaveLength(1)
  })

  it('ends at once when the site says the post was shared', async () => {
    const { w, authority, request, seen } = await ready(VIDEO, [POSTING, { busy: ['composer-open'], done: 'words', textShown: false }])
    theAIPresses(w, authority)
    expect((await run(w, request)).sending).toEqual({ state: 'finished', waitedMs: SENDING_POLL_MS, boundMs: SENDING_BOUND_VIDEO_MS })
    expect(seen).toHaveLength(2)
  })

  it('an ordinary text post with nothing that sends on the page waits for one confirming look only, and tells the owner of no wait', async () => {
    const { w, page, request, seen } = await ready(REPLY, [QUIET])
    w.t.engine.on('agent.post', async () => {
      const tools = w.t.bridge.host
      await tools.call('browser_snapshot', {})
      expect((await tools.call('browser_submit', { text_ref: 'e1', submit_ref: 'e4' })).isError).toBeUndefined()
      return 'Done.'
    })

    const outcome = await run(w, request)

    expect(outcome.sending).toEqual({ state: 'finished', waitedMs: SENDING_QUIET_GAP_MS, boundMs: SENDING_BOUND_MS })
    expect(SENDING_QUIET_GAP_MS).toBe(1500)
    // The dialog of the pressed control was marked before the press, and the looks came after it.
    const mark = page.log.findIndex((l) => l.includes('ppd-mark-composer'))
    const pressed = page.log.findIndex((l) => l === 'pageStep click e4')
    const looked = page.log.findIndex((l) => l.includes('ppd-sending'))
    expect(mark).toBeGreaterThan(-1)
    expect(mark).toBeLessThan(pressed)
    expect(pressed).toBeLessThan(looked)
    expect(seen).toHaveLength(2)
    expect((await state(w)).lines.some((l) => l.startsWith('Waiting for'))).toBe(false)
    expect(page.disposed).toBe(1)
  })

  it('is not cut short by the AI reporting needs_owner while the page still sends: the report is a note', async () => {
    const { w, authority, request, seen } = await ready(VIDEO, [POSTING, POSTING, POSTING, QUIET, QUIET])
    theAIPresses(w, authority, { status: 'needs_owner', reason: "The Reel settings window is still open and the new post isn't in the feed yet." })

    const outcome = await run(w, request)

    expect(seen).toHaveLength(5)
    expect(seen.every((s) => s.disposed === 0)).toBe(true)
    expect(outcome).toMatchObject({ committed: true, reported: { status: 'needs_owner' }, sending: { state: 'finished', waitedMs: 3 * SENDING_POLL_MS + SENDING_QUIET_GAP_MS } })
    expect(await state(w)).toMatchObject({ status: 'done' })
  })

  it('waits through an engine that died after the press, too', async () => {
    const { w, authority, request, seen } = await ready(VIDEO, [POSTING, QUIET, QUIET])
    w.t.engine.on('agent.post', async () => {
      authority.committed = true
      throw new Error('the engine fell over')
    })
    expect(await run(w, request)).toMatchObject({ ended: 'error', committed: true, sending: { state: 'finished' } })
    expect(seen).toHaveLength(3)
  })

  it('does not wait when nothing was pressed', async () => {
    const { w, page, request, seen } = await ready(VIDEO, [POSTING])
    w.t.engine.on('agent.post', async () => 'I could not find the form.')
    const outcome = await run(w, request)
    expect(outcome.committed).toBe(false)
    expect(outcome.sending).toBeUndefined()
    expect(seen).toEqual([])
    expect(page.disposed).toBe(1)
  })
})

describe('a site that is still sending when the time is up', () => {
  it('after 15 minutes of a video: the window is left open, the run says so in plain words, and the next mission of the account closes it', async () => {
    const { w, page, authority, request, seen } = await ready(VIDEO, [POSTING])
    theAIPresses(w, authority)

    const outcome = await run(w, request)

    expect(outcome.sending).toEqual({ state: 'still_sending', waitedMs: SENDING_BOUND_VIDEO_MS, boundMs: SENDING_BOUND_VIDEO_MS })
    expect(seen).toHaveLength(SENDING_BOUND_VIDEO_MS / SENDING_POLL_MS + 1)
    // Not closed: closing the page would end the upload.
    expect(page.disposed).toBe(0)
    expect(w.t.browser.agentTitles.at(-1)).toContain('still sending the post')
    const words = 'The site was still sending the post after 15 minutes; the browser window was left open so it can finish. Look at the page and say whether it was published.'
    expect(stillSendingWords(SENDING_BOUND_VIDEO_MS)).toBe(words)
    expect(await state(w)).toMatchObject({ status: 'needs_owner', summary: words })
    // The account is free, and the page the site was left to finish in is closed when the next mission starts.
    const next = new TestAuthority(w.core.tickets, VIDEO, w.account.id)
    let closedBeforeTheNextWorked = -1
    w.t.engine.on('agent.post', async () => {
      closedBeforeTheNextWorked = page.disposed
      return 'Nothing to do.'
    })
    await run(w, { ...request, authority: next })
    expect(closedBeforeTheNextWorked).toBe(1)
    expect(page.disposed).toBe(2)
  })

  it('pictures and text have three minutes', async () => {
    const { w, page, authority, request } = await ready(REPLY, [POSTING])
    theAIPresses(w, authority)
    expect((await run(w, request)).sending).toEqual({ state: 'still_sending', waitedMs: SENDING_BOUND_MS, boundMs: SENDING_BOUND_MS })
    expect(page.disposed).toBe(0)
    expect((await state(w)).summary).toContain('after 3 minutes')
  })

  it('a page that shows nothing that sends when the time is up is closed as always', async () => {
    // Busy on every look but the last one before the bound: one quiet look, no second one to confirm it.
    const looks = [...Array<SendingLook>(SENDING_BOUND_MS / SENDING_POLL_MS).fill(POSTING), QUIET]
    const { w, page, authority, request } = await ready(REPLY, looks)
    theAIPresses(w, authority)
    expect((await run(w, request)).sending).toMatchObject({ state: 'finished' })
    expect(page.disposed).toBe(1)
  })
})

describe('the owner\'s Stop during the wait', () => {
  it('ends the wait, closes the window and ends the run as stopped', async () => {
    const { w, page, authority, request, seen } = await ready(VIDEO, [POSTING])
    theAIPresses(w, authority)
    // The waits between the looks are held until the test lets them go, so the Stop falls inside the wait.
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    ;(w.core as { sleep: (ms: number) => Promise<void> }).sleep = () => held
    const running = run(w, request)
    for (let i = 0; i < 300 && seen.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(seen).toHaveLength(1)
    expect((await state(w)).summary).toContain('Waiting for fake.test to finish sending the post')

    expect(await w.call('agent.stop', { accountId: w.account.id })).toMatchObject({ status: 'stopped' })
    release()

    expect(await running).toMatchObject({ ended: 'stopped', committed: true, sending: { state: 'stopped' } })
    expect(seen).toHaveLength(1)
    expect(page.disposed).toBeGreaterThanOrEqual(1)
    expect(await state(w)).toMatchObject({ status: 'stopped' })
  })
})
