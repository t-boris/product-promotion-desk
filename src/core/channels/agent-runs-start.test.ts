// The AI agent on an account (DEC-018): what a mission needs before it starts, and what the screen is told about it.

import { describe, expect, it } from 'vitest'
import { makeReadyWorld, type World } from './test-helpers'
import { PASSWORD, EMAIL, giveProfile, ready, page, start, state, tick, PROFILE } from './agent-runs-fixture'

describe('one mission on an account at a time, also while both are still being prepared', () => {
  it('lets only one of two starts that both waited for the engine go on', async () => {
    const w = await ready()
    let open = (): void => undefined
    const gate = new Promise<void>((resolve) => (open = resolve))
    const check = w.t.engine.check.bind(w.t.engine)
    w.t.engine.check = async () => {
      await gate
      return check()
    }
    w.t.engine.on('agent.signup', () => new Promise<string>(() => undefined))

    const first = start(w)
    const second = start(w)
    const refusal = expect(second).rejects.toMatchObject({ code: 'agent_running' })
    open()
    await refusal
    expect(await first).toMatchObject({ status: 'running' })
    await tick(5)
    expect(w.t.engine.calls.filter((c) => c.label === 'agent.signup')).toHaveLength(1)
  })
})

describe('what a mission needs before it starts', () => {
  it('needs the e-mail of the account', async () => {
    const w = await makeReadyWorld()
    await w.call('vault.savePassword', { accountId: w.account.id, loginName: 'x', password: PASSWORD })
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('no_email')
  })

  it('needs a saved password', async () => {
    const w = await makeReadyWorld()
    await w.call('accounts.setEmail', { accountId: w.account.id, email: EMAIL })
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('no_password')
  })

  it('does not need an engine that can be held to the browser tools: only the mission that publishes does', async () => {
    const w = await ready()
    w.t.engine.confinesAgent = false
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'signup' })).toEqual({ ready: true, reason: null })
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'profile' })).not.toMatchObject({ reason: expect.stringContaining('browser tools alone') })
  })

  it('needs an engine that can work the browser, and says which ones can', async () => {
    const w = await ready()
    w.t.engine.supportsAgent = false
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('engine_cannot_drive')
    expect(page(w).log).toEqual([])
    w.t.engine.supportsAgent = true
    w.core.settings.updateApp({ engineId: null })
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('no_engine')
  })

  it('does not need a tool-free engine any more: Codex can do it too', async () => {
    const w = await ready()
    w.t.engine.toolFree = false
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'signup' })).toEqual({ ready: true, reason: null })
  })

  it('needs an engine that is installed and ready', async () => {
    const w = await ready()
    w.t.engine.installed = false
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('engine_unavailable')
  })

  it('needs the profile the owner approved: none, a proposal and an edited profile are not enough (DEC-019)', async () => {
    const w = await ready({ profile: false })
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('no_profile')
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'signup' })).toMatchObject({ ready: false, reason: expect.stringContaining('does not belong to a profile') })
    const id = await giveProfile(w, false)
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('profile_not_approved')
    await w.call('profiles.approve', { id })
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'signup' })).toEqual({ ready: true, reason: null })
    // The owner changes a value: the profile is a proposal again until it is approved on purpose.
    await w.call('profiles.save', { id, profile: { ...PROFILE, about: 'Changed' } })
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'profile' })).toBe('profile_not_approved')
    expect(w.t.engine.calls).toEqual([])
    expect(page(w).log).toEqual([])
  })

  it('does not know any other kind of task', async () => {
    const w = await ready()
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'post' as never })).toBe('invalid_input')
  })

  it('has no state before a mission, and refuses an account that does not exist', async () => {
    const w = await ready()
    expect(await state(w)).toBeNull()
    expect(await w.refusal('agent.start', { accountId: 'nope', kind: 'signup' })).toBe('not_found')
  })
})

describe('what the screen is told before the click', () => {
  const can = (w: World) => w.call('agent.canStart', { accountId: w.account.id, kind: 'signup' })

  it('says ready when everything is there, and does nothing else', async () => {
    const w = await ready()
    expect(await can(w)).toEqual({ ready: true, reason: null })
    expect(w.t.engine.calls).toEqual([])
    expect(page(w).log).toEqual([])
    expect(await state(w)).toBeNull()
  })

  it('does not read the password to answer, so opening an account never asks the keychain (BUG-041)', async () => {
    const w = await ready()
    w.t.secrets.touches = 0
    // Even a keychain that would refuse the app does not change the answer: only starting a run needs the password itself.
    w.t.secrets.encryptable = false
    for (let i = 0; i < 3; i++) expect(await can(w)).toEqual({ ready: true, reason: null })
    expect(w.t.secrets.touches).toBe(0)

    const bare = await makeReadyWorld()
    await bare.call('accounts.setEmail', { accountId: bare.account.id, email: EMAIL })
    expect(await bare.call('agent.canStart', { accountId: bare.account.id, kind: 'signup' })).toMatchObject({ ready: false, reason: expect.stringContaining('saved for') })
    expect(bare.t.secrets.touches).toBe(0)
  })

  it('reads the password only when the run starts, and a keychain that refuses stops the start with the honest reason', async () => {
    const w = await ready()
    w.t.secrets.touches = 0
    w.t.secrets.encryptable = false
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('vault_unavailable')
    expect(w.t.secrets.touches).toBe(1)
    expect(w.t.engine.calls).toEqual([])
    expect(page(w).log).toEqual([])
    expect(await state(w)).toBeNull()
  })

  it('says what is missing, in words, one thing at a time', async () => {
    const w = await makeReadyWorld()
    expect(await can(w)).toMatchObject({ ready: false, reason: expect.stringContaining('e-mail') })
    await w.call('accounts.setEmail', { accountId: w.account.id, email: EMAIL })
    expect(await can(w)).toMatchObject({ ready: false, reason: expect.stringContaining('saved for') })
    await w.call('vault.savePassword', { accountId: w.account.id, loginName: EMAIL, password: PASSWORD })
    w.t.engine.installed = false
    expect(await can(w)).toMatchObject({ ready: false })
    w.t.engine.installed = true
    w.t.engine.supportsAgent = false
    expect(await can(w)).toMatchObject({ ready: false, reason: expect.stringContaining('cannot work the browser') })
    w.core.settings.updateApp({ engineId: null })
    expect(await can(w)).toEqual({ ready: false, reason: 'No AI engine is selected. Choose Claude Code or Codex in Settings.' })
  })
})
