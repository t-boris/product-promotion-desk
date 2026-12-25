// DEC-042: a look in the account's browser that did not go to its end, or that stopped at something only the owner can do.

import { afterEach, describe, expect, it } from 'vitest'
import { ApiError } from '../../shared/api'
import type { WatchMissionRequest } from '../browser-agent/watch'
import { WATCH_RETRY_MIN } from '../browser-agent/watch'
import { DAY, MINUTE, channelOf, check, cursor, done, item, nothingToAct, rows, watchedIn, type Watched, type WatchedOptions } from './browser-watch-fixture'
import { closeWorld, makeWorld, type World } from './test-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

function watched(over: WatchedOptions = {}): Watched {
  world = makeWorld({ baselineDone: true })
  return watchedIn(world, over)
}

describe('a look that was not whole', () => {
  const unmoved = (x: Watched): void => {
    expect(cursor(x)).toBeNull()
    expect(channelOf(x).lookedBackAt).toBeNull()
    expect(channelOf(x).lastSuccessAt).toBeNull()
  }

  it('is a failure when the AI says it failed: what it recorded stays, the cursor and the first-look mark do not move, and it is tried again soon', async () => {
    const x = watched()
    x.ai.script = (request) => {
      request.record([item(1)])
      return done({ reported: { status: 'failed', reason: 'The page would not load.' } })
    }

    const outcome = await check(x)

    expect(outcome).toEqual({ status: 'failed', summary: 'The AI could not look at the channel: The page would not load.', newOpportunities: 0 })
    expect(rows(x)).toHaveLength(1)
    unmoved(x)
    expect(channelOf(x)).toMatchObject({ status: 'error', statusDetail: 'The AI could not look at the channel: The page would not load.' })
    // the monitor's own retry for any failed read: ten minutes
    expect(channelOf(x).nextCheckAt).toBe(new Date(x.w.clock.now().getTime() + 10 * MINUTE).toISOString())
    nothingToAct(x)
  })

  it.each([
    ['takes more than twenty minutes', done({ ended: 'timeout' }), /did not finish in 20 minutes/],
    ['stops with an error', done({ ended: 'error', reported: null, error: 'claude exited with code 1' }), /claude exited with code 1/],
    ['ends without saying how it went', done({ reported: null }), /without saying how it went/]
  ])('is a failure when the AI %s, even if it said it was done', async (_what, outcome, reason) => {
    const x = watched()
    x.ai.script = (request) => {
      request.record([item(1)])
      return { ...outcome, reported: outcome.reported ?? null }
    }
    const result = await check(x)
    expect(result.status).toBe('failed')
    expect(result.summary).toMatch(reason)
    unmoved(x)
  })

  it('tells the first look it has 300 tool calls, and a later one 120', async () => {
    const x = watched()
    x.ai.script = (request) => {
      request.record([item(1)])
      return done()
    }
    await check(x)
    expect((x.ai.requests[0] as WatchMissionRequest).brief.maxCalls).toBe(300)
    x.w.clock.advance(4 * 60 * MINUTE)
    await check(x)
    expect((x.ai.requests[1] as WatchMissionRequest).brief.maxCalls).toBe(120)
  })

  describe('a look that ran out of calls', () => {
    it('keeps what it saved, is no failure, does not move the cursor and goes on in ten minutes, whatever the AI said about it', async () => {
      const x = watched()
      x.ai.script = (request) => {
        request.record([item(1), item(2, { label: 'skip' })])
        return done({ outOfCalls: true, reported: { status: 'done', reason: 'Looked at everything.' } })
      }
      const outcome = await check(x)
      expect(outcome).toMatchObject({ status: 'ok', summary: expect.stringContaining('ran out of calls: 1 noted, 1 judged not relevant') })
      expect(rows(x)).toHaveLength(2)
      expect(cursor(x)).toBeNull() // not a whole look: the next one is a first look again
      expect(channelOf(x).lookedBackAt).toBeNull()
      expect(channelOf(x)).toMatchObject({ status: 'active', nextCheckAt: new Date(x.w.clock.now().getTime() + 10 * MINUTE).toISOString() })
      nothingToAct(x)
    })

    it('clears the red of a channel that failed before, because this look did work', async () => {
      const x = watched()
      x.ai.script = () => done({ reported: null })
      await check(x)
      expect(channelOf(x).status).toBe('error')
      x.w.clock.advance(11 * MINUTE)
      x.ai.script = (request) => {
        request.record([item(1)])
        return done({ outOfCalls: true, reported: null })
      }
      await check(x)
      expect(channelOf(x)).toMatchObject({ status: 'active', statusDetail: '' })
    })

    it('is a failure when it saved nothing at all, with the AI\'s last words', async () => {
      const x = watched()
      x.ai.script = () => done({ outOfCalls: true, reported: null, said: 'The call limit came before I could save.' })
      const result = await check(x)
      expect(result.status).toBe('failed')
      expect(result.summary).toBe('The AI used all its tool calls without saving a single post (its last words: "The call limit came before I could save.").')
      expect(cursor(x)).toBeNull()
    })

    it('still stops for a person when the AI said it needs one', async () => {
      const x = watched()
      x.ai.script = (request) => {
        request.record([item(1)])
        return done({ outOfCalls: true, reported: { status: 'needs_owner', reason: 'A login page.' } })
      }
      const result = await check(x)
      expect(result.status).toBe('suspended')
      expect(channelOf(x).status).not.toBe('active')
    })
  })

  it('quotes the AI\'s last words when it ended without saying how it went, so the owner can see why', async () => {
    const x = watched()
    x.ai.script = () => done({ reported: null, said: 'The page said the community is private.' })
    const result = await check(x)
    expect(result.status).toBe('failed')
    expect(result.summary).toBe('The AI ended without saying how it went (its last words: "The page said the community is private."), so the look does not count.')
    expect(channelOf(x).statusDetail).toContain('The page said the community is private.')
    unmoved(x)
  })

  it('is a failure, not a crash, when the service throws something unexpected', async () => {
    const x = watched()
    x.ai.script = () => {
      throw new Error('the bridge fell over')
    }
    const result = await check(x)
    expect(result).toMatchObject({ status: 'failed', summary: expect.stringContaining('the bridge fell over') })
    unmoved(x)
  })

  it('is no failure at all when the browser was busy: nothing is suspended, nothing counts, the look is tried again in a few minutes', async () => {
    const x = watched()
    x.ai.script = (request) => {
      request.record([item(1)])
      return done({ ended: 'busy', reported: null })
    }
    const before = channelOf(x)

    const outcome = await check(x)

    expect(outcome.status).toBe('skipped')
    expect(outcome.summary).toMatch(/browser was in use/)
    const retry = new Date(x.w.clock.now().getTime() + WATCH_RETRY_MIN * MINUTE).toISOString()
    expect(outcome.retryAt).toBe(retry)
    expect(channelOf(x)).toMatchObject({ status: 'active', statusDetail: before.statusDetail, nextCheckAt: retry, lastSuccessAt: null })
    unmoved(x)
    // what it had recorded before the owner took the browser stands
    expect(rows(x)).toHaveLength(1)
  })

  it('is no failure when the owner stopped the AI: the channel is looked at again at its next regular check', async () => {
    const x = watched()
    x.ai.script = () => done({ ended: 'stopped', reported: null })
    const outcome = await check(x)
    expect(outcome.status).toBe('skipped')
    expect(channelOf(x)).toMatchObject({ status: 'active', nextCheckAt: new Date(x.w.clock.now().getTime() + 180 * MINUTE).toISOString() })
    unmoved(x)
  })

  it('is deferred, not failed, when the AI service says it cannot start (no engine that can work the browser, signed out, not installed)', async () => {
    const x = watched()
    x.ai.readiness = { ready: false, reason: 'Fake engine cannot work the browser. Choose Claude Code or Codex in Settings (AI engine).' }

    const outcome = await check(x)

    expect(outcome.status).toBe('skipped')
    expect(outcome.summary).toContain('cannot work the browser')
    expect(x.ai.requests).toEqual([])
    expect(channelOf(x)).toMatchObject({ status: 'active', nextCheckAt: new Date(x.w.clock.now().getTime() + WATCH_RETRY_MIN * MINUTE).toISOString() })
    unmoved(x)
    nothingToAct(x)
  })

  it.each(['agent_running', 'not_ready', 'engine_cannot_drive', 'browser_busy'])('is deferred when the service refuses to start with %s after it said it was ready', async (code) => {
    const x = watched()
    x.ai.script = () => {
      throw new ApiError(code as never, 'Another task is working in this account.')
    }
    const outcome = await check(x)
    expect(outcome.status).toBe('skipped')
    expect(channelOf(x).status).toBe('active')
    unmoved(x)
  })

  it('tells the AI service whether the schedule started the look or the owner pressed for it, so a scheduled look gives way to the owner\'s tasks', async () => {
    const x = watched()
    await x.w.monitor.runChannel(x.channelId, { scheduled: true })
    x.w.clock.advance(DAY)
    await check(x)
    expect(x.ai.asked).toEqual([true, false])
    expect(x.ai.requests.map((request) => request.scheduled)).toEqual([true, false])
  })

  it('is deferred when this build has no AI browser at all', async () => {
    const x = watched()
    x.w.core.services.watchMissions = undefined
    const outcome = await check(x)
    expect(outcome.status).toBe('skipped')
    expect(outcome.summary).toMatch(/not available in this build/)
    unmoved(x)
  })
})

describe('a look that needs the owner', () => {
  it('suspends the channel with the AI\'s reason when it asks for something only a person can do', async () => {
    const x = watched()
    x.ai.script = (request) => {
      request.record([item(1)])
      return done({ reported: { status: 'needs_owner', reason: 'Instagram asks to confirm it is you.' } })
    }

    const outcome = await check(x)

    expect(outcome.status).toBe('suspended')
    expect(outcome.summary).toBe('The AI needs you: Instagram asks to confirm it is you.')
    expect(channelOf(x)).toMatchObject({ status: 'needs_user', statusDetail: 'The AI needs you: Instagram asks to confirm it is you.' })
    expect(x.w.core.repos.account(x.w.account.id).status).toBe('ready')
    expect(cursor(x)).toBeNull()
    expect(channelOf(x).lookedBackAt).toBeNull()
  })

  it('tells a signed-out account by the site\'s own answer and marks the account, as for a channel it reads', async () => {
    const x = watched()
    x.w.connector.login = { loggedIn: false, identity: null, captcha: false }
    x.ai.script = () => done({ reported: { status: 'needs_owner', reason: 'A sign-in page stopped me.' } })

    const outcome = await check(x)

    expect(outcome.status).toBe('suspended')
    expect(outcome.summary).toMatch(/is signed out/)
    expect(x.w.core.repos.account(x.w.account.id).status).toBe('login_required')
    expect(cursor(x)).toBeNull()
  })

  it('tells a CAPTCHA by what the page showed, and marks the account', async () => {
    const x = watched()
    x.ai.script = () => done({ reported: { status: 'needs_owner', reason: 'A check.' }, humanCheck: 'a CAPTCHA' })

    const outcome = await check(x)

    expect(outcome.status).toBe('suspended')
    expect(outcome.summary).toMatch(/CAPTCHA/)
    expect(x.w.core.repos.account(x.w.account.id).status).toBe('captcha')
    expect(cursor(x)).toBeNull()
  })

  it('suspends a channel whose account is not signed in without starting the AI at all', async () => {
    const x = watched({ accountStatus: 'login_required' })
    const outcome = await check(x)
    expect(outcome.status).toBe('suspended')
    expect(x.ai.requests).toEqual([])
    expect(channelOf(x).status).toBe('needs_user')
  })
})
