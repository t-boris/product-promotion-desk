// Publishing through the AI in the account's browser: a mission that may not start or may not press, and what is left behind when it did not press.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api'
import { AI_BROWSER_BASIS } from './mission-publisher'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { missionTools } from './mission-fixture'

let world: World
afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorld(world)
})

const { sending, publishCalls, actionRow, useMissions, press, blocked } = missionTools(() => world)

describe('a mission never starts, and never presses, without the gate\'s authorization', () => {
  it('does not start for an item the gate blocks', async () => {
    world = makeWorld()
    const missions = useMissions(async () => undefined)
    const opp = await world.newOpportunity()
    await world.core.router.call('opportunities.saveDraft', { id: opp.id, draft: { text: 'hello' } })
    expect(await blocked(world.opportunity(opp.id))).toBe('not_ready')
    expect(missions.requests).toEqual([])
    expect(publishCalls()).toBe(0)
  })

  it('does not start for an account over its limit, and the mission of an allowed send is not counted against itself', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    const first = await world.readyReply()
    const second = await world.readyReply({ body: 'Another question' })
    const missions = useMissions(async (request) => {
      await press(request, { show: true })
    })

    expect((await sending().send(first.id)).state).toBe('confirmed') // the mission got its ticket although it is the only send of the hour
    expect(await blocked(world.opportunity(second.id))).toBe('limit_hour')
    expect(missions.requests).toHaveLength(1)
  })

  it('refuses the submit when the owner withdrew the approval while the AI worked, and presses nothing', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let result: { ok: boolean; reason?: string } | null = null
    useMissions(async (request) => {
      // The owner withdrew the approval while the AI was at work.
      world.store.invalidateApprovals(opp.id, 'The owner withdrew the approval.')
      result = await press(request, { show: true })
    })

    const action = await sending().send(opp.id)

    expect(result).toMatchObject({ ok: false })
    expect(action.state).toBe('failed')
    expect(world.connector.published).toEqual([])
    expect(world.opportunity(opp.id).state).not.toBe('confirmed')
  })

  it('refuses the submit when the account would exceed its limit by the time the AI is ready, counting every other send', async () => {
    world = makeWorld({ settings: { limits: { perHour: 1, perDay: 5 } } })
    const opp = await world.readyReply()
    const other = await world.readyReply({ body: 'Second question' })
    let result: { ok: boolean; reason?: string } | null = null
    useMissions(async (request) => {
      // Meanwhile another send of the same account went out through the connector's path and used the hour.
      const now = world.core.clock.now().toISOString()
      const draft = world.core.repos.latestDraft(other.id)!
      world.core.db
        .prepare(
          `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, completed_at, authorization_basis)
           VALUES ('rival', ?, ?, ?, 'h', ?, 'https://fake.test/x', 'confirmed', ?, ?, 'user approval')`
        )
        .run(other.id, draft.id, world.core.repos.activeApproval(draft.id)!.id, world.account.id, now, now)
      result = await press(request, { show: true })
    })
    const action = await sending().send(opp.id)
    expect(result).toMatchObject({ ok: false })
    expect(action.state).toBe('failed')
    expect(world.connector.published).toEqual([])
  })

  it('refuses the submit while the owner holds the browser, and presses nothing', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let result: { ok: boolean; reason?: string } | null = null
    useMissions(async (request) => {
      world.browser.session(world.account).takeControl()
      result = await press(request, { show: true })
    })

    const action = await sending().send(opp.id)

    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('under your control') })
    expect(action.state).toBe('failed')
    expect(world.connector.published).toEqual([])
  })
})

describe('what a mission that did not press leaves behind', () => {
  it('is a failure with nothing submitted when the AI ends without pressing, however it words it, and the item goes back to review', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async () => ({ reported: { status: 'done', reason: 'Posted it.' } }))

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain('Posted it.')
    expect(actionRow(action.id).error).toContain('Nothing was submitted')
    expect(world.opportunity(opp.id).state).not.toBe('confirmed')
    expect(world.opportunity(opp.id).state).not.toBe('unknown_result')
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).toBeNull() // a new attempt needs a fresh approval
    expect(world.connector.calls).not.toContain('findPublished')
  })

  it.each([
    ['stopped', { ended: 'stopped' as const }, 'You stopped the AI'],
    ['timed out', { ended: 'timeout' as const }, 'did not finish in time'],
    ['failed with an error', { ended: 'error' as const, error: 'the engine fell over' }, 'the engine fell over'],
    ['saw a warning of the site', { warning: "You're doing that too much." }, "You're doing that too much."]
  ])('is a definite failure when the mission %s before any press', async (_name, said, text) => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async () => said)
    const action = await sending().send(opp.id)
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain(text)
    expect(world.connector.published).toEqual([])
  })

  it('suspends the account for a human check the application saw, as for a connector, and keeps the approval', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async () => {
      // The check is in the account's browser: a look at it by the connector afterwards sees it as well.
      world.connector.login = { loggedIn: true, identity: 'brand_account', captcha: true }
      return { humanCheck: 'a visible check frame (recaptcha)', reported: { status: 'needs_owner', reason: 'CAPTCHA' } }
    })

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toMatch(/^CAPTCHA required: /)
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.opportunity(opp.id).reason).toContain('CAPTCHA')
    expect(world.core.repos.account(world.account.id).status).toBe('captcha')
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).not.toBeNull()
  })

  it('leaves a signed-out account to the account check of the mission (DEC-105): when the saved password cannot sign it in, that is the failure, and nothing is pressed', async () => {
    world = makeWorld()
    const missions = useMissions(async () => ({ accountCheck: { message: 'Sign-in required: the account is signed out on the site. The saved password was not tried: no password is saved for Main.', auth: 'login' } }))
    const opp = await world.readyReply()

    world.connector.login = { loggedIn: false, identity: null, captcha: false }
    expect((await sending().send(opp.id)).state).toBe('failed')
    expect(missions.requests).toHaveLength(1)
    expect(missions.requests[0]?.channelId).toBe(world.channel.id)
    expect(world.connector.published).toEqual([])
    expect((world.core.db.prepare('SELECT error FROM send_actions WHERE opportunity_id = ?').get(opp.id) as { error: string }).error).toMatch(/^Sign-in required: /)
  })

  it('does not start a mission behind a CAPTCHA wall, and presses nothing', async () => {
    world = makeWorld()
    const missions = useMissions(async () => undefined)
    const opp = await world.readyReply()
    world.connector.login = { loggedIn: false, identity: null, captcha: true }
    expect((await sending().send(opp.id)).state).toBe('failed')
    expect(missions.requests).toEqual([])
    expect((world.core.db.prepare('SELECT error FROM send_actions WHERE opportunity_id = ?').get(opp.id) as { error: string }).error).toMatch(/^CAPTCHA required: /)
  })

  it('holds the post when the account check finds the browser acting as another profile (DEC-105): nothing was sent, the approval is kept', async () => {
    world = makeWorld()
    const message = 'The browser is acting as "VIVAA", and this channel posts as "Boris Marenko". The application could not switch: the AI did not open the account menu, so nothing was switched.'
    useMissions(async () => ({ accountCheck: { message } }))
    const opp = await world.readyReply()
    const action = await sending().send(opp.id)
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toBe(message)
    expect(world.opportunity(opp.id)).toMatchObject({ state: 'ready', reason: `Not sent: ${message} The approval is kept; press Send to try again.` })
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).not.toBeNull()
    expect(world.connector.published).toEqual([])
  })

  it('lets an approval made before an account check pass the gate as it did (DEC-105): what a check keeps is the channel\'s, never the account\'s identity', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const draft = world.core.repos.latestDraft(opp.id)!
    const approved = world.core.repos.activeApproval(draft.id)!
    const before = world.core.repos.account(world.account.id).identity
    // What a check leaves behind: who the channel posts as, its last result, and another address of its place.
    const now = world.core.clock.now().toISOString()
    world.core.db
      .prepare("INSERT INTO channel_identities (channel_id, name, profile_url, how, set_at, checked_at, check_passed, check_result, seen_name, seen_url) VALUES (?, 'Boris Marenko', 'https://fake.test/u/boris', 'first_check', ?, ?, 1, 'The browser acts as the profile this channel posts as.', 'Boris Marenko', 'https://fake.test/u/boris')")
      .run(world.channel.id, now, now)
    world.core.db.prepare("INSERT INTO channel_places (channel_id, address, how, learned_at) VALUES (?, 'https://fake.test/r/test-renamed', 'redirect', ?)").run(world.channel.id, now)
    const missions = useMissions(async (request) => {
      await press(request)
      return { reported: { status: 'done', reason: 'Posted.' } }
    })

    const action = await sending().send(opp.id)

    expect(missions.requests).toHaveLength(1)
    expect(action.state).toBe('confirmed')
    expect(actionRow(action.id).basis).toBe(`user approval ${approved.id}; ${AI_BROWSER_BASIS}`)
    expect(world.core.repos.account(world.account.id).identity).toBe(before)
  })

  it('does not start a mission when the browser is signed in as someone else than the approved account', async () => {
    world = makeWorld()
    const missions = useMissions(async () => undefined)
    const opp = await world.readyReply()
    world.connector.login = { loggedIn: true, identity: 'somebody_else', captcha: false }
    const action = await sending().send(opp.id)
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain('somebody_else')
    expect(missions.requests).toEqual([])
  })

  it('keeps the approval and presses nothing when the AI browser cannot be used now, so the owner can simply send again', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let unavailable = true
    const missions = useMissions(async (request) => {
      if (unavailable) throw new ApiError('engine_unavailable', 'Codex is not signed in.')
      await press(request, { show: true })
    })

    const first = await sending().send(opp.id)

    expect(first.state).toBe('failed')
    expect(actionRow(first.id).error).toContain('Codex is not signed in.')
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.opportunity(opp.id).reason).toContain('press Send to try again')
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).not.toBeNull()
    expect(publishCalls()).toBe(0)

    unavailable = false
    const second = await sending().send(opp.id)
    expect(second.state).toBe('confirmed')
    expect(missions.requests).toHaveLength(2)
  })

  it('tells the owner where they send that this engine cannot work the browser, keeps the approval, and presses nothing', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const words = 'Codex cannot work the browser. Choose Claude Code or Codex in Settings (AI engine).'
    const missions = useMissions(async () => {
      throw new ApiError('engine_cannot_drive', words)
    })

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toBe(`The AI browser could not start: ${words}`)
    expect(world.opportunity(opp.id).state).toBe('ready')
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).not.toBeNull()
    expect(publishCalls()).toBe(0)
    expect(missions.requests).toHaveLength(1)
  })

  it('shows the post as waiting while the AI finishes another task on the account, and after a quarter of an hour holds it with what kept the account', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const reasons: string[] = []
    const why = `The AI was still busy with signing in on ${world.account.label} after 15 minutes of waiting.`
    useMissions(async (request) => {
      request.waiting?.(true)
      reasons.push(world.opportunity(opp.id).reason)
      request.waiting?.(false)
      throw new ApiError('agent_running', why)
    })

    const action = await sending().send(opp.id)

    expect(reasons).toEqual([`Waiting for the AI to finish with ${world.account.label}.`])
    expect(action.state).toBe('failed')
    expect(world.opportunity(opp.id)).toMatchObject({ state: 'ready', reason: `Not sent: The AI browser could not start: ${why} The approval is kept; press Send to try again.` })
    expect(world.core.repos.activeApproval(world.core.repos.latestDraft(opp.id)!.id)).not.toBeNull()
    expect(publishCalls()).toBe(0)
  })

  it('treats an unexpected error of the mission service before any press as nothing submitted', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async () => {
      throw new Error('something unforeseen')
    })
    const action = await sending().send(opp.id)
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain('something unforeseen')
    expect(actionRow(action.id).error).toContain('Nothing was submitted')
  })

  it('treats an unexpected error after a press the site does not show as unknown, not as failed', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request, { show: false })
      throw new Error('the engine crashed after the press')
    })
    const action = await sending().send(opp.id)
    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain('the engine crashed after the press')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
  })
})
