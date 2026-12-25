// DEC-105: the account check outside a mission that publishes: before a look at the owner's own place, and alone on the owner's press.

import { describe, expect, it } from 'vitest'
import { AiError } from '../ports'
import type { ChannelAccountView } from '../../shared/channel-account'
import type { WatchOutcome } from '../browser-agent/watch'
import { PAGE, VIVAA, BORIS, STRANGER, type Checking, ready, checkAs, honest, post, labels, count, view, run, minutes } from './account-check-run-fixture'

describe('looks at the owner\'s own place', () => {
  const watch = (x: Checking, checkAccount: boolean): Promise<WatchOutcome> =>
    (x.w.core.services.watchMissions as NonNullable<typeof x.w.core.services.watchMissions>).watch({
      accountId: x.w.account.id,
      channelId: x.channelId,
      hosts: ['facebook.com'],
      checkAccount,
      brief: {
        platform: 'Facebook',
        languages: ['en'],
        channelTarget: 'VIVAA',
        channelUrl: PAGE,
        accountLabel: 'Main',
        accountIdentity: null,
        product: { name: 'Natal Mystic', websiteUrl: null, description: null },
        goals: [],
        topics: [],
        queries: [],
        places: [{ label: 'The channel', url: PAGE }],
        firstLook: false,
        lookBackDays: 30,
        since: '2026-11-01T00:00:00.000Z',
        known: [],
        maxPosts: 10,
        maxCalls: 20
      },
      record: () => ({ stored: 0, known: 0 })
    })

  it('are checked first when the flow says the look is of the owner\'s own place, and a stop is the owner\'s to see', async () => {
    const x = await ready()
    x.w.t.engine.on('agent.watch', async () => 'Looked.')
    checkAs(x, honest(x.site))
    await watch(x, false)
    expect(labels(x)).toEqual(['agent.watch'])
    await watch(x, true)
    expect(labels(x)).toEqual(['agent.watch', 'agent.accountCheck', 'agent.watch'])

    x.site.actingAs = STRANGER
    x.w.t.clock.advance(minutes(31))
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const stopped = await watch(x, true)
    expect(stopped.account?.message).toMatch(/^The browser is acting as "Someone Else", and this channel posts as "VIVAA"/)
    expect(stopped.reported).toMatchObject({ status: 'needs_owner' })
    expect(count(x, 'agent.watch')).toBe(2)
  })
})

describe('"Check the account now" (the check alone, on the owner\'s press)', () => {
  const checkNow = (x: Checking): Promise<ChannelAccountView> => x.w.call('channels.runAccountCheck', { channelId: x.channelId })
  const activity = (x: Checking) => x.w.core.aiActivity.list().filter((task) => task.title === 'Checking the account in the browser')

  it('runs the step in a window of its own, starts no mission, publishes nothing and answers with the channel\'s rows', async () => {
    const x = await ready()
    const titles: (string | undefined)[] = []
    x.site.onReveal = (_focus, title) => void titles.push(title)
    x.site.actingAs = BORIS
    checkAs(x, honest(x.site))

    const shown = await checkNow(x)

    expect(labels(x)).toEqual(['agent.accountCheck'])
    expect(titles).toEqual(['the AI is checking the account of VIVAA'])
    // The check switched the profile, and it is left that way: nothing is put back, and the window it worked in is closed, as a mission's is.
    expect(x.site.actingAs).toBe(VIVAA)
    expect(x.site.disposed).toBeGreaterThan(0)
    expect(shown).toMatchObject({ cannotCheck: null, lastCheck: { passed: true, result: 'The browser acts as "VIVAA", the profile this channel posts as.' } })
    expect(await run(x)).toMatchObject({ kind: 'check', channelId: x.channelId, status: 'done', summary: 'The browser acts as "VIVAA", the profile this channel posts as.' })
    expect(activity(x)).toHaveLength(1)
    // Only the owner's earlier post that makes the Page the owner's own: the check sent nothing.
    expect(x.w.core.db.prepare("SELECT COUNT(*) AS n FROM send_actions WHERE draft_id NOT IN (SELECT id FROM drafts WHERE text = 'An earlier post.')").get()).toEqual({ n: 0 })
  })

  it('does not take a pass of the last half hour on trust: the owner asked for a check now', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])

    x.w.t.clock.advance(minutes(5))
    x.site.actingAs = STRANGER
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const shown = await checkNow(x)

    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post', 'agent.accountCheck'])
    expect(shown.lastCheck).toMatchObject({ passed: false, seenName: 'Someone Else' })
    expect(await run(x)).toMatchObject({ kind: 'check', status: 'needs_owner' })
    // The pass of five minutes ago is forgotten with the failed check: the next post is checked again, and it is not sent as the wrong profile.
    expect((await post(x)).accountCheck?.message).toMatch(/^The browser is acting as "Someone Else"/)
    expect(count(x, 'agent.post')).toBe(1)
  })

  it('is refused in a plain sentence for an account connected through its key, and nothing is opened', async () => {
    const x = await ready()
    x.w.core.db.prepare("UPDATE accounts SET access = 'api' WHERE id = ?").run(x.w.account.id)
    const refusal = `${x.w.account.label} is connected through its key, not through a browser, so there is no browser to check.`

    expect((await view(x)).cannotCheck).toBe(refusal)
    await expect(checkNow(x)).rejects.toThrow(refusal)
    expect(labels(x)).toEqual([])
    expect(x.site.log).toEqual([])
    expect(await run(x)).toBeNull()
  })

  it('is stopped from the AI activity panel: the run says so, the press is answered in words, and the last check is kept as it was', async () => {
    const x = await ready()
    x.w.t.engine.on('agent.accountCheck', async () => {
      const [task] = activity(x)
      x.w.core.aiActivity.stop(task?.id as string)
      // The engine process ends when its run is stopped; the fake says what a real one says.
      throw new AiError('cancelled', 'cancelled')
    })

    await expect(checkNow(x)).rejects.toThrow("You stopped the account check. Nothing more was done in the account's browser.")

    expect(await run(x)).toMatchObject({ kind: 'check', status: 'stopped' })
    expect(activity(x)[0]?.status).toBe('stopped')
    expect((await view(x)).lastCheck).toBeNull()
    expect(labels(x)).toEqual(['agent.accountCheck'])
  })

  it('cannot be started as a mission of the owner\'s: only the channel\'s button starts it', async () => {
    const x = await ready()
    await expect(x.w.call('agent.start', { accountId: x.w.account.id, kind: 'check' as never })).rejects.toThrow('This kind of task is not known.')
  })
})
