// Publishing through the AI in the account's browser (B1): every gate of the send flow holds with the mission in the middle.
// The mission itself is scripted here (its tools are tested in browser-agent/post-toolbox.test.ts); what is under test is the application's
// side: who may start one, which ticket a submit gets, what counts as published, and what a failure of any kind leaves behind.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { TicketError, type SendTicket } from '../ports'
import { SendGate, type GateGrant } from './gate'
import { contentHash } from './hash'
import { AI_BROWSER_BASIS, MissionPublisher, missionHosts } from './mission-publisher'
import { closeWorld, makeWorld, type World } from './test-fixture'
import { ScriptedMissions, missionTools } from './mission-fixture'

let world: World
afterEach(async () => {
  vi.restoreAllMocks()
  await closeWorld(world)
})

const { sending, publishCalls, actionRow, useMissions, press, blocked } = missionTools(() => world)

describe('who carries out a send', () => {
  it('is the connector unless the owner chose the AI browser, and the choice is a closed set', async () => {
    world = makeWorld()
    const missions = new ScriptedMissions(async () => undefined)
    world.core.services.postMissions = missions
    const opp = await world.readyReply()
    expect(world.core.settings.app().publishWith).toBe('connector')

    const action = await sending().send(opp.id)

    expect(action.state).toBe('confirmed')
    expect(publishCalls()).toBe(1)
    expect(missions.requests).toEqual([])
    expect(actionRow(action.id).basis).not.toContain(AI_BROWSER_BASIS)

    await expect(world.core.router.call('app.settings.update', { publishWith: 'robot' as never })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(world.core.settings.app().publishWith).toBe('connector')
    expect((await world.core.router.call('app.settings.update', { publishWith: 'ai_browser' })).publishWith).toBe('ai_browser')
    // Another patch does not touch it.
    expect((await world.core.router.call('app.settings.update', { notifications: false })).publishWith).toBe('ai_browser')
  })

  it('is the connector for an automatic send, for an approval by a rule, for attachments, and when there is no mission service', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const grant = (await new SendGate(world.core, world.store).authorize({ opportunityId: opp.id, automatic: false })) as GateGrant
    const publisher = new MissionPublisher(world.core, new SendGate(world.core, world.store), world.store)

    expect(publisher.executorFor(grant, false)).toBe('connector') // not chosen
    world.core.services.postMissions = new ScriptedMissions(async () => undefined)
    world.core.settings.updateApp({ publishWith: 'ai_browser' })
    expect(publisher.executorFor(grant, false)).toBe('ai_browser')
    expect(publisher.executorFor(grant, true)).toBe('connector')
    expect(publisher.executorFor({ ...grant, approval: { ...grant.approval, approvedBy: 'auto_rule' } }, false)).toBe('connector')
    expect(publisher.executorFor({ ...grant, draft: { ...grant.draft, attachments: [{ name: 'a.png', sha256: 'x', path: '/a.png', mime: 'image/png', size: 1 } as never] } }, false)).toBe('connector')
    world.core.services.postMissions = undefined
    expect(publisher.executorFor(grant, false)).toBe('connector')
  })
})

describe('a mission that goes right', () => {
  it('is started by the send flow for one reserved attempt, holds a ticket bound to exactly the approved content only while it submits, and is confirmed by the application\'s own read-back', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const draft = world.core.repos.latestDraft(opp.id)!
    const destination = world.core.repos.comment(opp.commentId as string).url
    let held: SendTicket | null = null
    let opened = ''
    const missions = useMissions(async (request) => {
      opened = actionRow((world.core.db.prepare("SELECT id FROM send_actions WHERE opportunity_id = ?").get(opp.id) as { id: string }).id).state
      const result = await press(request, {
        during: (ticket) => {
          held = ticket
          world.core.tickets.assertValid(ticket, { accountId: world.account.id, destination, contentHash: contentHash(draft, world.account, destination, 'fake') })
        }
      })
      expect(result.ok).toBe(true)
      return { reported: { status: 'done', reason: 'The reply shows under the comment.' } }
    })

    const action = await sending().send(opp.id)

    expect(opened).toBe('sending') // the attempt was written before the AI was given the browser
    expect(missions.requests).toHaveLength(1)
    expect(missions.requests[0]).toMatchObject({ accountId: world.account.id, platform: 'fake', hosts: ['fake.test'] })
    expect(missions.requests[0].authority.content).toMatchObject({ kind: 'reply', text: draft.text, destination })
    expect(publishCalls()).toBe(0) // the connector did not publish; the AI browser did
    expect(action.state).toBe('confirmed')
    const row = actionRow(action.id)
    expect(row).toMatchObject({ state: 'confirmed', url: `${destination}#by-the-ai`, externalId: 'ai-pub-1' })
    expect(row.basis).toBe(`user approval ${world.core.repos.activeApproval(draft.id)!.id}; ${AI_BROWSER_BASIS}`)
    expect(world.opportunity(opp.id).state).toBe('confirmed')
    // The ticket of the submit is gone, and the one the gate gave to authorize is gone too.
    expect(() => world.core.tickets.assertValid(held as unknown as SendTicket)).toThrow(TicketError)
    expect(world.connector.calls).toContain('findPublished')
  })

  it('does not take the AI\'s word for a failure either: a press the site shows is a publication', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request, { show: true })
      return { reported: { status: 'failed', reason: 'I could not find the post button.' } }
    })
    expect((await sending().send(opp.id)).state).toBe('confirmed')
  })

  it('a "done" from the AI is not a publication: pressed but not found on the site is unknown, and it blocks a resend', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const missions = useMissions(async (request) => {
      await press(request, { show: false })
      return { reported: { status: 'done', reason: 'Posted. I can see it.' } }
    })

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain('did not find the text on the site')
    expect(actionRow(action.id).error).toContain('Posted. I can see it.')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    // The read-back looked more than once, as a site shows a new comment a moment later.
    expect(world.connector.calls.filter((c) => c === 'findPublished')).toHaveLength(4)
    // No second mission, no connector publish: a resend waits for the platform check.
    expect(await blocked(world.opportunity(opp.id))).toMatch(/./)
    expect(missions.requests).toHaveLength(1)
    expect(publishCalls()).toBe(0)
  })

  it('reads the site back only after the mission is over: while the mission still waits for the site to finish sending, nothing is looked for', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let letGo = (): void => undefined
    const stillSending = new Promise<void>((resolve) => (letGo = resolve))
    useMissions(async (request) => {
      await press(request)
      // The mission service is inside its wait for the site (the upload): it has not answered yet.
      await stillSending
      return { sending: { state: 'finished', waitedMs: 45_000, boundMs: 900_000 } }
    })

    const send = sending().send(opp.id)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(world.connector.calls.filter((c) => c === 'findPublished')).toHaveLength(0)
    letGo()

    expect((await send).state).toBe('confirmed')
    expect(world.connector.calls.filter((c) => c === 'findPublished')).toHaveLength(1)
  })

  it('is unknown in plain words when the site was still sending at the end of the wait: nothing is read back, the window stays, and a resend is blocked', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const missions = useMissions(async (request) => {
      await press(request, { show: false })
      return { reported: { status: 'needs_owner', reason: 'The Reel settings window is still open.' }, sending: { state: 'still_sending', waitedMs: 900_000, boundMs: 900_000 } }
    })

    const action = await sending().send(opp.id)

    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain('The site was still sending the post after 15 minutes; the browser window was left open so it can finish. Look at the page and say whether it was published.')
    expect(actionRow(action.id).error).toContain('The Reel settings window is still open.')
    expect(world.connector.calls.filter((c) => c === 'findPublished')).toHaveLength(0)
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
    expect(await blocked(world.opportunity(opp.id))).toMatch(/./)
    expect(missions.requests).toHaveLength(1)
  })

  it('is unknown, with the reason, when the application cannot read the site back at all', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request, { show: true })
      return { reported: { status: 'needs_owner', reason: 'Facebook showed "Something went wrong" after Post.' } }
    })
    world.connector.findPublishedError = new Error('the site did not answer')
    const action = await sending().send(opp.id)
    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain('the site did not answer')
    // The AI's words are the only account of what the press did when the page cannot be read: they are kept for the owner.
    expect(actionRow(action.id).error).toContain('Facebook showed "Something went wrong" after Post.')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
  })

  it('is unknown, and says why, when the channel is one the app does not read: nothing is read back, the owner looks (DEC-034)', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    world.core.db.prepare('UPDATE channels SET reads = 0 WHERE id = ?').run(world.channel.id)
    useMissions(async (request) => {
      await press(request, { show: true })
      return { reported: { status: 'done', reason: 'Posted. I can see it.' } }
    })
    const action = await sending().send(opp.id)
    expect(action.state).toBe('unknown')
    expect(actionRow(action.id).error).toContain('does not read this channel')
    expect(actionRow(action.id).error).toContain('tell the app whether it was published')
    expect(actionRow(action.id).error).toContain('Posted. I can see it.') // the AI's report is shown as what it says, never as the finding
    expect(world.connector.calls).not.toContain('findPublished')
    expect(world.opportunity(opp.id).state).toBe('unknown_result')
  })

  it('does not take a match that belongs to another confirmed send of the account for this one', async () => {
    world = makeWorld()
    const first = await world.readyReply({ text: 'First reply, about charts.' })
    const second = await world.readyReply({ text: 'Second reply, about charts too.', body: 'Another question about charts' })
    let pressed = 0
    useMissions(async (request) => {
      pressed += 1
      await press(request, { show: pressed === 1 })
    })
    const firstAction = await sending().send(first.id)
    expect(firstAction.state).toBe('confirmed')
    // The site's list of the account's own publications still offers the first one, whatever is asked for.
    world.connector.findPublished = async () => ({ url: firstAction.resultUrl as string, externalId: firstAction.resultExternalId as string })

    expect((await sending().send(second.id)).state).toBe('unknown')
  })

  it('keeps going when the engine fails after the press: the site is read and decides', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    useMissions(async (request) => {
      await press(request, { show: true })
      throw new Error('the engine crashed after the press')
    })
    const action = await sending().send(opp.id)
    expect(action.state).toBe('confirmed')
  })
})

describe('the ticket of a submit is bound to exactly this content, account and destination', () => {
  const lend = (make: (grant: GateGrant) => Parameters<typeof world.core.tickets.issue>[0]) =>
    vi.spyOn(SendGate.prototype, 'renewTicket').mockImplementation((grant) => ({ allowed: true, ticket: world.core.tickets.issue(make(grant)) }))

  it.each([
    ['other content', (g: GateGrant) => ({ actionId: g.actionId, contentHash: 'a-hash-of-other-text', accountId: g.account.id, destination: g.request.destination })],
    ['another account', (g: GateGrant) => ({ actionId: g.actionId, contentHash: g.contentHash, accountId: 'another-account', destination: g.request.destination })],
    ['another destination', (g: GateGrant) => ({ actionId: g.actionId, contentHash: g.contentHash, accountId: g.account.id, destination: 'https://fake.test/r/other/comments/zzz/' })]
  ])('refuses a ticket for %s, presses nothing, and the attempt ends as definitely not sent', async (_name, make) => {
    world = makeWorld()
    const opp = await world.readyReply()
    lend(make)
    let used = false
    let result: { ok: boolean; reason?: string } | null = null
    useMissions(async (request) => {
      result = await request.authority.lease(async () => {
        used = true
      })
    })

    const action = await sending().send(opp.id)

    expect(used).toBe(false)
    expect(result).toMatchObject({ ok: false })
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain('Nothing was submitted')
    expect(world.connector.published).toEqual([])
    expect(world.connector.calls).not.toContain('findPublished') // no press, nothing to read back
  })

  it('throws a refused ticket away unused', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const spy = lend((g) => ({ actionId: g.actionId, contentHash: 'other', accountId: g.account.id, destination: g.request.destination }))
    let ticket: SendTicket | null = null
    useMissions(async (request) => {
      await request.authority.lease(async () => undefined)
      ticket = spy.mock.results[0].value.ticket
    })
    await sending().send(opp.id)
    expect(() => world.core.tickets.assertValid(ticket as unknown as SendTicket)).toThrow(TicketError)
  })

  it('gives no second ticket after the control was pressed, and the first is not valid again', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const issue = vi.spyOn(world.core.tickets, 'issue')
    let first: SendTicket | null = null
    let again: { ok: boolean } | null = null
    let reuse: unknown = null
    useMissions(async (request) => {
      const one = await press(request, { show: true })
      first = one.ok ? one.value : null
      const issuedBefore = issue.mock.calls.length
      again = await press(request, { show: true })
      reuse = issue.mock.calls.length - issuedBefore
    })

    await sending().send(opp.id)

    expect(first).not.toBeNull()
    expect(() => world.core.tickets.assertValid(first as unknown as SendTicket)).toThrow(TicketError)
    expect(again).toMatchObject({ ok: false })
    expect(reuse).toBe(0) // the gate was not even asked
    expect(world.connector.published).toHaveLength(1)
  })

  it('presses nothing once the mission is sealed (Stop, the engine ended): no ticket for a new lease, and a lease already given cannot commit', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    const issue = vi.spyOn(world.core.tickets, 'issue')
    let commitRefused = ''
    let again: { ok: boolean } | null = null
    let issuedAfterSeal = -1
    useMissions(async (request) => {
      await request.authority.lease(async (lease) => {
        request.authority.seal() // the owner pressed Stop while this submit was typing
        try {
          lease.commit()
        } catch (error) {
          commitRefused = (error as Error).message
        }
      })
      const before = issue.mock.calls.length
      again = await request.authority.lease(async () => undefined)
      issuedAfterSeal = issue.mock.calls.length - before
    })

    const action = await sending().send(opp.id)

    expect(commitRefused).toContain('over')
    expect(again).toMatchObject({ ok: false })
    expect(issuedAfterSeal).toBe(0) // the gate was not even asked
    // Nothing was pressed, so the answer is a definite failure, and it stays one.
    expect(action.state).toBe('failed')
    expect(actionRow(action.id).error).toContain('Nothing was submitted')
    expect(world.connector.published).toEqual([])
  })

  it('lets a mission press at most once even when the page did not take the first press back (commit is taken back only by the step that knows)', async () => {
    world = makeWorld()
    const opp = await world.readyReply()
    let second: { ok: boolean } | null = null
    useMissions(async (request) => {
      await request.authority.lease(async (lease) => {
        lease.commit()
        expect(() => lease.commit()).toThrow()
      })
      second = await request.authority.lease(async () => undefined)
    })
    await sending().send(opp.id)
    expect(second).toMatchObject({ ok: false })
  })
})

describe('the hosts a mission may work on', () => {
  it('are the platform of the destination and of the channel, without the decoration of a sub-domain', () => {
    expect(missionHosts('https://www.reddit.com/r/astrology/comments/abc/x/', 'https://old.reddit.com/r/astrology')).toEqual(['reddit.com'])
    expect(missionHosts('https://news.ycombinator.com/item?id=1', 'https://news.ycombinator.com/')).toEqual(['news.ycombinator.com'])
    expect(missionHosts('https://www.threads.net/@boris_chart_notebook')).toEqual(['threads.net', 'threads.com'])
    expect(missionHosts('https://www.threads.com/@boris_chart_notebook')).toEqual(['threads.com', 'threads.net'])
    expect(missionHosts('https://www.facebook.com/profile.php?id=1')).toEqual(['facebook.com', 'fb.com'])
    expect(missionHosts('https://x.com/natalmystic')).toEqual(['x.com', 'twitter.com'])
    expect(missionHosts('not an address', 'https://fake.test/r/a')).toEqual(['fake.test'])
    expect(missionHosts()).toEqual([])
  })
})
