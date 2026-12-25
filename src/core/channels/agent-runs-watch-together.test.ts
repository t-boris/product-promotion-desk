// DEC-042: several looks of one account at the same time.

import { describe, expect, it } from 'vitest'
import { type Looking, ready, service, state, tick, asTheAI } from './agent-runs-watch-fixture'

describe('looks of one account side by side', () => {
  /** Two looks at two channels of one account, both waiting inside the AI until `release()`; returns what each saw. */
  async function twoLooks(x: Looking) {
    const releases: Array<() => void> = []
    const seen: Array<'snapshot' | 'failed'> = []
    asTheAI(x.w, async (call) => {
      seen.push((await call('browser_snapshot')).isError ? 'failed' : 'snapshot')
      await new Promise<void>((resolve) => releases.push(resolve))
      await call('report_result', { status: 'done', reason: 'Looked.' })
    })
    const first = service(x.w).watch({ ...x.request, channelId: 'channel-1' })
    await tick(5)
    const second = service(x.w).watch({ ...x.request, channelId: 'channel-2' })
    await tick(5)
    return { first, second, seen, releaseAll: () => releases.forEach((release) => release()), releases }
  }

  it('looks at two channels of one account at the same time, each with a tool server and a window of its own', async () => {
    const x = await ready()
    const both = await twoLooks(x)

    expect(both.releases).toHaveLength(2) // both are inside the AI now: neither waited for the other
    expect(both.seen).toEqual(['snapshot', 'snapshot'])
    expect(x.w.t.bridge.opened).toHaveLength(2)
    expect(x.w.t.browser.agentShown).toEqual([x.w.account.id, x.w.account.id])
    expect(x.w.t.browser.agentFocused).toEqual([])
    // the owner tells the windows apart by what each is looking at
    expect(x.w.t.browser.agentTitles).toEqual(['the AI is looking at @natalmystic', 'the AI is looking at @natalmystic'])
    expect(await service(x.w).watchReady(x.w.account.id)).toEqual({ ready: true, reason: null })
    // the screen of the account shows the look that began last
    expect(await state(x.w)).toMatchObject({ kind: 'watch', status: 'running', channelId: 'channel-2' })
    expect(x.w.core.services.agent?.working(x.w.account.id)).toBe(true)

    both.releaseAll()
    expect(await both.first).toMatchObject({ ended: 'finished', reported: { status: 'done' } })
    expect(await both.second).toMatchObject({ ended: 'finished', reported: { status: 'done' } })
    expect(x.w.t.bridge.closed).toBe(2)
    expect(x.w.t.browser.page(x.w.account.id).disposed).toBe(2) // each look closed its own window
    expect(x.w.core.services.agent?.working(x.w.account.id)).toBe(false)
    expect(await state(x.w)).toMatchObject({ kind: 'watch', status: 'done' })
  })

  it('Stop on the account stops every look of it', async () => {
    const x = await ready()
    const both = await twoLooks(x)

    expect(await x.w.call('agent.stop', { accountId: x.w.account.id })).toMatchObject({ status: 'stopped' })
    both.releaseAll()

    expect(await both.first).toMatchObject({ ended: 'stopped' })
    expect(await both.second).toMatchObject({ ended: 'stopped' })
    expect(x.w.core.services.agent?.working(x.w.account.id)).toBe(false)
  })

  it('one look ending does not end the other, and the account stays busy until the last one is over', async () => {
    const x = await ready()
    const both = await twoLooks(x)

    both.releases[0]?.()
    expect(await both.first).toMatchObject({ ended: 'finished' })
    expect(x.w.core.services.agent?.working(x.w.account.id)).toBe(true)
    expect(x.w.t.browser.page(x.w.account.id).disposed).toBe(1)

    both.releases[1]?.()
    await both.second
    expect(x.w.core.services.agent?.working(x.w.account.id)).toBe(false)
  })

})
