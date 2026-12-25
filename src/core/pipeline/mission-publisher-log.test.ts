// Publishing through the AI in the account's browser: what the log and the run list keep of a mission, and what only the owner reads.

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PostMissionRequest } from '../browser-agent/post-submit'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { missionTools } from './mission-fixture'

let world: World
afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorld(world)
})

const { sending, actionRow, useMissions, press } = missionTools(() => world)

describe('free text of the AI and of the site stays out of the log and the run list', () => {
  const FREE = 'ZZZ-free-text-of-the-ai'
  const everythingLogged = (): string => [...world.core.log.list(500).map((l) => l.message), ...world.core.runs.list({ limit: 50 }).map((r) => r.summary ?? '')].join('\n')

  it.each([
    ['the AI gave a reason for not publishing', async () => ({ reported: { status: 'failed' as const, reason: `${FREE} I could not find the button` } })],
    ['the site showed a warning', async () => ({ warning: `${FREE} you are doing that too much` })],
    ['the page showed a human check', async () => ({ humanCheck: `${FREE} a check frame` })]
  ])('keeps it for the owner and out of the log when %s before any press', async (_name, script) => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(script)

    const action = await sending().send(opp.id)

    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain(FREE) // the owner reads it
    expect(actionRow(action.id).error).toContain('Nothing was submitted') // and the application's own wording
    expect(everythingLogged()).not.toContain(FREE)
    expect(everythingLogged()).toContain('not sent') // the send itself is still logged
  })

  it('keeps what the AI said after a press the application could not find out of the log, and the owner still reads it', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request, { show: false })
      return { reported: { status: 'done', reason: `${FREE} Posted. I can see it.` } }
    })

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain(FREE)
    expect(world.opportunity(opp.id).reason).toContain(FREE)
    expect(everythingLogged()).not.toContain(FREE)
    expect(everythingLogged()).toContain('result unknown')
  })

  it('bounds what it keeps for the owner', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async () => ({ reported: { status: 'failed' as const, reason: `${FREE} ${'a very long reason '.repeat(500)}` } }))

    const action = await sending().send(opp.id)

    expect(actionRow(action.id).error).toContain(FREE)
    expect((actionRow(action.id).error ?? '').length).toBeLessThan(700)
  })
})

describe('what the log keeps of the steps of a mission that did not go through (DEC-051)', () => {
  const STEPS = `The AI's steps: 1. opened www.reddit.com/r/test/comments/abc/slug/ | 2. looked at the page | 3. clicked "Reply" (refused: A field on this page holds text.)`
  const stepEvents = () => world.core.log.list(500).filter((l) => l.message.startsWith("The AI's steps"))

  it.each([
    ['nothing was pressed and the AI says it could not', async () => ({ steps: STEPS, reported: { status: 'failed' as const, reason: 'No reply form' } }), 'failed'],
    ['the owner stopped the AI', async () => ({ steps: STEPS, ended: 'stopped' as const }), 'failed'],
    ['the control was pressed and the site does not show the text', async (request: PostMissionRequest) => {
      await press(request, { show: false })
      return { steps: STEPS }
    }, 'unknown']
  ])('writes them as ONE event of the send, with the channel, when %s', async (_name, script, state) => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(script)

    const action = await sending().send(opp.id)

    expect(action.state).toBe(state)
    const events = stepEvents()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ source: 'send', level: 'warn', message: STEPS, channelId: world.channel.id })
  })

  it('writes nothing for a publication that is confirmed, and nothing when the mission has no steps to tell', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request)
      return { steps: STEPS }
    })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
    expect(stepEvents()).toEqual([])

    const none = makeWorld()
    await closeWorld(world)
    world = none
    const other = await world.readyReply()
    useMissions(async () => ({ steps: null }))
    expect((await sending().send(other.id)).state).toBe('failed')
    expect(stepEvents()).toEqual([])
  })

  it('writes nothing when no mission could start: there were no steps', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.core.services.postMissions = undefined
    world.core.settings.updateApp({ publishWith: 'ai_browser' })
    await sending().send(opp.id)
    expect(stepEvents()).toEqual([])
  })
})
