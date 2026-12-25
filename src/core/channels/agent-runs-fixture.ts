// Shared set-up for the tests of the AI agent on an account. Not imported by production code.

import type { AgentRun } from '../../shared/types'
import type { McpToolHost } from '../mcp/protocol'
import { makeReadyWorld, type World } from './test-helpers'

export const PASSWORD = 'S3cret-Pa$$w0rd!'
export const EMAIL = 'natal.mystic@example.com'

export const form = {
  url: 'https://fake.test/signup',
  title: 'Sign up',
  text: 'Create your account',
  alerts: [],
  humanCheck: '',
  elements: [
    { ref: 'e1', role: 'input:text', name: 'E-mail' },
    { ref: 'e2', role: 'input:password', name: 'Password' },
    { ref: 'e3', role: 'button', name: 'Sign up' }
  ]
}
export const home = { ...form, url: 'https://fake.test/home', title: 'Home', elements: [{ ref: 'e9', role: 'button', name: 'Profile' }] }

export const PROFILE = {
  firstName: 'Selena',
  lastName: 'Marlowe',
  displayName: 'Selena Marlowe',
  username: 'selena.builds',
  birthDate: '1989-04-02',
  gender: 'female' as const,
  place: 'Lisbon, Portugal',
  about: 'I build Natal Mystic, a natal chart calculator.',
  website: 'https://natal.example/',
  pictureIdea: 'A friendly portrait of a woman at a desk'
}

/** The person the account logs in as (DEC-019): a profile made for this account, filled with the owner's values and approved unless asked not to. Returns its id. */
export async function giveProfile(w: World, approve = true): Promise<string> {
  const made = await w.call('profiles.create', { label: 'Selena, Natal Mystic', productId: w.productId, accountIds: [w.account.id] })
  await w.call('profiles.save', { id: made.id, profile: PROFILE, purpose: 'Be the approachable developer for hobby astrologers' })
  if (approve) await w.call('profiles.approve', { id: made.id })
  return made.id
}

/** The profile the account belongs to now. */
export async function profileOf(w: World): Promise<string> {
  const profileId = (await w.call('accounts.list', undefined)).find((a) => a.id === w.account.id)?.profileId
  if (!profileId) throw new Error('the account has no profile')
  return profileId
}

/** An account with an e-mail and a saved password, and a page that shows the form. The profile is the owner's decision: approved, or absent when asked. */
export async function ready(options: { profile?: boolean } = {}): Promise<World> {
  const w = await makeReadyWorld()
  await w.call('accounts.setEmail', { accountId: w.account.id, email: EMAIL })
  await w.call('vault.savePassword', { accountId: w.account.id, loginName: EMAIL, password: PASSWORD })
  w.t.browser.page(w.account.id).responses = [{ match: 'agent-snapshot', value: form }]
  if (options.profile !== false) await giveProfile(w)
  return w
}
export const page = (w: World) => w.t.browser.page(w.account.id)
export const start = (w: World) => w.call('agent.start', { accountId: w.account.id, kind: 'signup' })
export const state = (w: World) => w.call('agent.state', { accountId: w.account.id })
export const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** What the AI does: a script that uses the tools through the host the application offered, as the engine would. */
export const asTheAI = (w: World, work: (tools: McpToolHost, call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>) => Promise<string | void>): void => {
  w.t.engine.on('agent.signup', async () => {
    const tools = w.t.bridge.host
    return (await work(tools, (name, args = {}) => tools.call(name, args))) ?? 'Done.'
  })
}

/** The mission goes on in the background: wait until it is no longer running. */
export async function finished(w: World): Promise<AgentRun> {
  for (let i = 0; i < 400; i++) {
    const run = await state(w)
    if (run && run.status !== 'running') return run
    await tick()
  }
  throw new Error('the run did not finish')
}

export async function until(condition: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await condition()) return
    await tick()
  }
  throw new Error('the condition never held')
}
