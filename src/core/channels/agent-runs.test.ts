// The AI agent on an account (DEC-018): what a mission needs, what it never shows the AI, how it asks the owner, how it ends.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentRun } from '../../shared/types'
import { AiError } from '../ports'
import { UniversalConnector } from '../../connectors/universal/connector'
import type { McpToolHost } from '../mcp/protocol'
import { OWNER_HAS_BROWSER } from '../browser-agent/toolbox'
import { makeReadyWorld, type World } from './test-helpers'

const PASSWORD = 'S3cret-Pa$$w0rd!'
const EMAIL = 'natal.mystic@example.com'

const form = {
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
const home = { ...form, url: 'https://fake.test/home', title: 'Home', elements: [{ ref: 'e9', role: 'button', name: 'Profile' }] }

const PROFILE = {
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
async function giveProfile(w: World, approve = true): Promise<string> {
  const made = await w.call('profiles.create', { label: 'Selena, Natal Mystic', productId: w.productId, accountIds: [w.account.id] })
  await w.call('profiles.save', { id: made.id, profile: PROFILE, purpose: 'Be the approachable developer for hobby astrologers' })
  if (approve) await w.call('profiles.approve', { id: made.id })
  return made.id
}

/** The profile the account belongs to now. */
async function profileOf(w: World): Promise<string> {
  const profileId = (await w.call('accounts.list', undefined)).find((a) => a.id === w.account.id)?.profileId
  if (!profileId) throw new Error('the account has no profile')
  return profileId
}

/** An account with an e-mail and a saved password, and a page that shows the form. The profile is the owner's decision: approved, or absent when asked. */
async function ready(options: { profile?: boolean } = {}): Promise<World> {
  const w = await makeReadyWorld()
  await w.call('accounts.setEmail', { accountId: w.account.id, email: EMAIL })
  await w.call('vault.savePassword', { accountId: w.account.id, loginName: EMAIL, password: PASSWORD })
  w.t.browser.page(w.account.id).responses = [{ match: 'agent-snapshot', value: form }]
  if (options.profile !== false) await giveProfile(w)
  return w
}
const page = (w: World) => w.t.browser.page(w.account.id)
const start = (w: World) => w.call('agent.start', { accountId: w.account.id, kind: 'signup' })
const state = (w: World) => w.call('agent.state', { accountId: w.account.id })
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms))

/** What the AI does: a script that uses the tools through the host the application offered, as the engine would. */
const asTheAI = (w: World, work: (tools: McpToolHost, call: (name: string, args?: Record<string, unknown>) => Promise<{ text: string; isError?: boolean }>) => Promise<string | void>): void => {
  w.t.engine.on('agent.signup', async () => {
    const tools = w.t.bridge.host
    return (await work(tools, (name, args = {}) => tools.call(name, args))) ?? 'Done.'
  })
}

/** The mission goes on in the background: wait until it is no longer running. */
async function finished(w: World): Promise<AgentRun> {
  for (let i = 0; i < 400; i++) {
    const run = await state(w)
    if (run && run.status !== 'running') return run
    await tick()
  }
  throw new Error('the run did not finish')
}

async function until(condition: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await condition()) return
    await tick()
  }
  throw new Error('the condition never held')
}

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

describe('a mission', () => {
  it('registers: the AI works the browser itself, the password never reaches it, and the site\'s own login check says it worked', async () => {
    const w = await ready()
    asTheAI(w, async (tools, call) => {
      expect(tools.tools.map((t) => t.name)).toContain('ask_owner')
      await call('browser_navigate', { url: 'https://fake.test/signup' })
      await call('browser_snapshot')
      await call('browser_type', { ref: 'e1', value: '{{EMAIL}}' })
      await call('browser_type', { ref: 'e2', value: '{{PASSWORD}}' })
      page(w).responses = [{ match: 'agent-snapshot', value: home }]
      await call('browser_click', { ref: 'e3' })
      await call('note_value', { label: 'Birth date', value: '14 March 1988' })
      await call('report_result', { status: 'done', reason: 'The account is created' })
      return 'The account is created.'
    })
    const started = await start(w)
    expect(started).toMatchObject({ status: 'running', kind: 'signup', accountId: w.account.id, question: null })
    expect(w.t.browser.agentShown).toEqual([w.account.id])

    const run = await finished(w)
    expect(run.status).toBe('done')
    expect(run.summary).toBe('The account was created and signed in as brand_account.')
    expect(run.finishedAt).not.toBeNull()
    expect(page(w).log[0]).toBe('goto https://fake.test/signup')
    expect(page(w).steps.map((s) => s.step)).toEqual([
      { do: 'type', ref: 'e1', text: EMAIL },
      { do: 'type', ref: 'e2', text: PASSWORD },
      { do: 'click', ref: 'e3' }
    ])
    expect(page(w).steps.every((s) => s.hosts.join() === 'fake.test')).toBe(true)
    expect(w.fake.calls).toContain('checkLogin')
    expect(run.typed).toEqual(expect.arrayContaining([{ label: 'Birth date', value: '14 March 1988' }]))
    expect(run.lines).toContain('Typed the password into "Password"')
    expect(run.lines.some((line) => line.startsWith('The AI: The account is created.'))).toBe(true)
    expect(w.t.bridge.closed).toBe(1)

    // The password is typed and nowhere else: not in what the AI was told, not in what the owner sees, not in the log.
    const everything = JSON.stringify([w.t.engine.calls, run, w.core.db.prepare('SELECT * FROM log_events').all(), w.core.db.prepare('SELECT * FROM accounts').all()])
    expect(everything).not.toContain(PASSWORD)
    expect(JSON.stringify(w.t.engine.calls)).toContain('{{PASSWORD}}')
  })

  it('gives the engine a goal and the MCP server, not a list of steps', async () => {
    const w = await ready()
    // The role is the person's: it lives on the profile, and the account speaks with it (a change needs a new approval).
    const profileId = await profileOf(w)
    await w.call('profiles.save', { id: profileId, profile: PROFILE, role: { name: 'astrologer', voice: 'warm and curious' } })
    await w.call('profiles.approve', { id: profileId })
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'needs_owner', reason: 'stop' })))
    await start(w)
    await finished(w)
    const task = w.t.engine.calls[0]
    expect(task.agent).toEqual({ server: 'ppd', launch: { command: '/fake/ppd', args: ['/fake/shim.js'], env: { PPD_MCP_TOKEN: 'fake-token' } } })
    expect(task.agent).not.toHaveProperty('confined') // only the post mission is confined: the other missions run as they did
    expect(task.timeoutMs).toBe(30 * 60 * 1000)
    expect(task.prompt).toContain('GOAL: Create a new account')
    expect(task.prompt).toContain('Natal Mystic Reddit')
    expect(task.prompt).toContain('astrologer')
    expect(task.prompt).toContain('warm and curious')
    expect(task.prompt).toContain('Natal Mystic')
    expect(task.prompt).toContain('{{EMAIL}}')
    expect(task.prompt).toContain('browser_navigate: https://fake.test/login\n')
    expect(task.prompt).not.toContain(EMAIL)
    expect(task.prompt).not.toContain(PASSWORD)
  })

  it('gives the AI the owner\'s profile to type, and invents nothing: the user name is a value, the password stays a secret', async () => {
    const w = await ready()
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'needs_owner', reason: 'stop' })))
    await start(w)
    await finished(w)
    const prompt = w.t.engine.calls[0].prompt
    expect(prompt).toContain('THE PROFILE')
    expect(prompt).toContain('First name: Selena. Last name: Marlowe. Display name: Selena Marlowe. User name: selena.builds.')
    expect(prompt).toContain('Birth date: 1989-04-02')
    expect(prompt).toContain('Gender: female')
    expect(prompt).toContain('Place: Lisbon, Portugal.')
    expect(prompt).toContain('About-text: I build Natal Mystic, a natal chart calculator.')
    expect(prompt).toContain('What the profile is for: Be the approachable developer for hobby astrologers')
    expect(prompt).toContain('{{USERNAME}}')
    expect(prompt).toContain('never invent a personal detail')
    expect(prompt).not.toContain('invent a believable one')
    expect(prompt).not.toContain(PASSWORD)
    // No picture was made yet: no upload tool and no file are offered.
    expect(prompt).not.toContain('browser_upload')
    expect(prompt).not.toContain('PICTURE')
  })

  it('offers the approved picture by name only, and the AI puts it into a file input without ever seeing a path', async () => {
    const w = await ready()
    const png = join(w.core.dataDir, 'mine.png')
    writeFileSync(png, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'))
    const profileId = await profileOf(w)
    await w.call('profiles.setPicture', { id: profileId, path: png })
    await w.call('profiles.approve', { id: profileId })
    page(w).responses = [
      { match: 'agent-snapshot', value: { ...form, elements: [...form.elements, { ref: 'e4', role: 'input:file', name: 'Profile photo' }] } }
    ]
    let listed: string[] = []
    let result: { text: string; isError?: boolean } = { text: '' }
    asTheAI(w, async (tools, call) => {
      listed = tools.tools.map((t) => t.name)
      await call('browser_snapshot')
      result = await call('browser_upload', { ref: 'e4', file: 'PICTURE' })
      await call('report_result', { status: 'needs_owner', reason: 'stop' })
    })
    await start(w)
    await finished(w)
    expect(listed).toContain('browser_upload')
    expect(result.isError).toBeFalsy()
    const prompt = w.t.engine.calls[0].prompt
    expect(prompt).toContain('PICTURE')
    expect(prompt).not.toContain(w.core.dataDir)
    expect(page(w).steps.at(-1)?.step).toMatchObject({ do: 'upload', ref: 'e4', path: join(w.core.dataDir, 'profiles', profileId, 'picture.png') })
  })

  it('fills in the profile of an account that exists: its own goal, only the profile fields, no password', async () => {
    const w = await ready()
    page(w).responses = [{ match: 'agent-snapshot', value: home }]
    w.t.engine.on('agent.profile', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Saved.' })
      return 'Saved.'
    })
    await w.call('agent.start', { accountId: w.account.id, kind: 'profile' })
    const run = await finished(w)
    expect(run.kind).toBe('profile')
    expect(run.status).toBe('done')
    expect(run.summary).toContain('profile was filled in')
    const task = w.t.engine.calls[0]
    expect(task.label).toBe('agent.profile')
    expect(task.prompt).toContain('already exists and is signed in')
    expect(task.prompt).toContain('Change only the profile fields')
    expect(task.prompt).toContain('Find where this site lets the account edit its own profile')
    expect(task.prompt).toContain('match each value of the profile to the site')
    expect(task.prompt).toContain('even when the site hides it behind a button')
    expect(task.prompt).not.toMatch(/\bhttps?:\/\/\S*(settings|profile)/i)
    expect(task.prompt).toContain('About-text: I build Natal Mystic, a natal chart calculator.')
    expect(task.prompt).not.toContain('{{PASSWORD}}')
    expect(task.prompt).not.toContain(PASSWORD)
    expect(page(w).signIns).toEqual([])
  })

  it('does not call it done when the AI says so but the site does not show a signed-in account', async () => {
    const w = await ready()
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'done', reason: 'I think it is created' })))
    await start(w)
    const run = await finished(w)
    expect(run.status).toBe('needs_owner')
    expect(run.summary).toMatch(/does not show a signed-in account yet/)
  })

  it('hands over what the AI says only a person can do, and leaves the page where the person continues (no check, no automatic sign-in)', async () => {
    const w = await ready()
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'needs_owner', reason: 'The site sent a code to the e-mail' })))
    await start(w)
    expect(await finished(w)).toMatchObject({ status: 'needs_owner', summary: 'The site sent a code to the e-mail' })
    expect(w.fake.calls).not.toContain('checkLogin')
  })

  it('checks the sign-in at the end without starting the automatic sign-in with the saved password', async () => {
    const w = await ready()
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'done', reason: 'created' })))
    await start(w)
    const run = await finished(w)
    expect(run.status).toBe('needs_owner')
    expect(w.fake.calls).toContain('checkLogin')
    await tick(30)
    expect(page(w).signIns).toEqual([])
  })

  it('trusts the site over the AI when the AI gave up but the account is signed in', async () => {
    const w = await ready()
    asTheAI(w, async (_tools, call) => void (await call('report_result', { status: 'failed', reason: 'I could not tell' })))
    await start(w)
    expect(await finished(w)).toMatchObject({ status: 'done' })
  })

  it('does not take an engine that ended without a word for success', async () => {
    const w = await ready()
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    asTheAI(w, async () => 'Hello.')
    await start(w)
    const run = await finished(w)
    expect(run.status).toBe('needs_owner')
    expect(run.summary).toMatch(/ended without saying how it went/)
  })
})

describe('the AI asks the owner', () => {
  it('shows the question as a pop-up, waits, and passes the answer back; the owner may use the browser meanwhile', async () => {
    const w = await ready()
    let answeredWith = ''
    asTheAI(w, async (_tools, call) => {
      const reply = await call('ask_owner', { question: 'Please solve the CAPTCHA, then say done.' })
      answeredWith = reply.text
      await call('report_result', { status: 'done', reason: 'ok' })
    })
    await start(w)
    await until(async () => (await state(w))?.question !== null)

    const asks = await w.call('agent.questions', undefined)
    expect(asks).toEqual([expect.objectContaining({ accountId: w.account.id, accountLabel: w.account.label, text: 'Please solve the CAPTCHA, then say done.' })])
    expect(await state(w)).toMatchObject({ status: 'running', summary: 'The AI asks you: Please solve the CAPTCHA, then say done.' })

    // While the question is open the owner takes the browser, solves the CAPTCHA and gives it back.
    w.t.browser.session(w.account).takeControl()
    w.t.browser.session(w.account).releaseControl()
    const after = await w.call('agent.answer', { accountId: w.account.id, answer: 'done' })
    expect(after?.question).toBeNull()
    const run = await finished(w)
    expect(answeredWith).toBe('The owner answered: done')
    expect(run.status).toBe('done')
    expect(await w.call('agent.questions', undefined)).toEqual([])
  })

  it('puts the open question on the attention list (so a notification reaches the owner), and takes it off when answered', async () => {
    const w = await ready()
    asTheAI(w, async (_tools, call) => void (await call('ask_owner', { question: 'Enter the code from the e-mail' })))
    await start(w)
    await until(async () => (await state(w))?.question !== null)
    const items = await w.call('attention.list', undefined)
    const item = items.find((i) => i.id === `agent-question:${w.account.id}`)
    expect(item).toMatchObject({ kind: 'question', refType: 'account', refId: w.account.id, detail: 'Enter the code from the e-mail' })
    expect(item?.title).toContain(w.account.label)
    await w.call('agent.answer', { accountId: w.account.id, answer: 'done' })
    await finished(w)
    expect((await w.call('attention.list', undefined)).some((i) => i.id.startsWith('agent-question:'))).toBe(false)
  })

  it('brings the browser the AI works in to the front on request, and only while the AI works', async () => {
    const w = await ready()
    asTheAI(w, async (_tools, call) => void (await call('ask_owner', { question: 'Solve the CAPTCHA' })))
    expect(await w.call('agent.showBrowser', { accountId: w.account.id })).toEqual({ shown: false })
    await start(w)
    await until(async () => (await state(w))?.question !== null)
    expect(await w.call('agent.showBrowser', { accountId: w.account.id })).toEqual({ shown: true })
    expect(w.t.browser.agentFocused).toEqual([w.account.id])
    await w.call('agent.stop', { accountId: w.account.id })
    expect(await w.call('agent.showBrowser', { accountId: w.account.id })).toEqual({ shown: false })
  })

  it('tells the AI to wait with ask_owner when the owner has the browser, and lets it work again when they are done', async () => {
    const w = await ready()
    const seen: string[] = []
    asTheAI(w, async (_tools, call) => {
      w.t.browser.session(w.account).takeControl()
      seen.push((await call('browser_snapshot')).text)
      w.t.browser.session(w.account).releaseControl()
      seen.push((await call('browser_snapshot')).text)
      await call('report_result', { status: 'done', reason: 'ok' })
    })
    await start(w)
    await finished(w)
    expect(seen[0]).toBe(OWNER_HAS_BROWSER)
    expect(seen[1]).toContain('Address: https://fake.test/signup')
  })

  it('stops the waiting AI when the owner presses Stop', async () => {
    const w = await ready()
    let reply: { text: string; isError?: boolean } = { text: '' }
    asTheAI(w, async (_tools, call) => {
      reply = await call('ask_owner', { question: 'Code?' })
    })
    await start(w)
    await until(async () => (await state(w))?.question !== null)
    const stopped = await w.call('agent.stop', { accountId: w.account.id })
    expect(stopped).toMatchObject({ status: 'stopped', question: null })
    expect(stopped?.summary).toMatch(/You stopped the AI/)
    await until(() => reply.text !== '')
    expect(reply.isError).toBe(true)
    expect(await w.call('agent.questions', undefined)).toEqual([])
  })
})

describe('stopping and failing', () => {
  it('can be stopped, and what the AI does afterwards is not shown or done', async () => {
    const w = await ready()
    let late: { text: string; isError?: boolean } | null = null
    let release = (): void => undefined
    asTheAI(w, async (_tools, call) => {
      await new Promise<void>((resolve) => (release = resolve))
      late = await call('browser_click', { ref: 'e3' })
    })
    await start(w)
    await tick(5)
    const stopped = await w.call('agent.stop', { accountId: w.account.id })
    expect(stopped).toMatchObject({ status: 'stopped' })
    release()
    await tick(10)
    expect(await state(w)).toMatchObject({ status: 'stopped' })
    expect(late).toMatchObject({ isError: true, text: expect.stringContaining('stopped') })
    expect(page(w).steps).toEqual([])
  })

  it('does not start a second mission for the same account while one is going', async () => {
    const w = await ready()
    w.t.engine.on('agent.signup', () => new Promise<string>(() => undefined))
    await start(w)
    expect(await w.refusal('agent.start', { accountId: w.account.id, kind: 'signup' })).toBe('agent_running')
  })

  it('hands over to the owner when the owner holds the browser at the end', async () => {
    const w = await ready()
    asTheAI(w, async (_tools, call) => {
      await call('report_result', { status: 'done', reason: 'ok' })
      w.t.browser.session(w.account).takeControl()
    })
    await start(w)
    const run = await finished(w)
    expect(run.status).toBe('needs_owner')
    expect(run.summary).toMatch(/in your hands/)
  })

  it('reports an engine that failed, without any secret', async () => {
    const w = await ready()
    w.t.engine.on('agent.signup', () => {
      throw new Error(`engine crashed while holding ${PASSWORD}`)
    })
    await start(w)
    const run = await finished(w)
    expect(run.status).toBe('failed')
    expect(w.t.bridge.closed).toBe(1)
  })

  it('stops a mission that runs out of time and hands it to the owner', async () => {
    const w = await ready()
    w.t.engine.on('agent.signup', () => {
      throw new AiError('timeout', 'did not finish in time')
    })
    await start(w)
    expect(await finished(w)).toMatchObject({ status: 'needs_owner', summary: expect.stringContaining('half an hour') })
  })
})

describe('creating a Facebook Page through a signed-in personal Facebook browser (0.110.0)', () => {
  it('refuses non-facebook or unsigned-in accounts, and runs create_page using brand details from the Business profile without overwriting the new Page tab', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    // Non-facebook account is refused cleanly.
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'create_page' })).toMatchObject({ ready: false, reason: expect.stringContaining('personal Facebook browser account') })

    // Create a personal Facebook browser account (not signed in yet) + a Business profile with brand info + a Facebook Page API account.
    const fbPersonal = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Boris On Facebook', access: 'browser', kind: 'profile' })
    const biz = await w.call('profiles.create', { kind: 'business', label: 'Natal Mystic', productId: w.productId, platforms: ['facebook'] })
    await w.call('profiles.save', {
      id: biz.id,
      kind: 'business',
      profile: {
        firstName: '',
        lastName: '',
        displayName: 'Natal Mystic',
        username: 'natalmystic.official',
        birthDate: '',
        gender: 'other',
        place: 'Austin, TX',
        about: 'Clear natal chart readings and practical sky guides.',
        website: 'https://natal.example',
        pictureIdea: 'Golden crescent emblem'
      }
    })
    const fbPage = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Natal Mystic · Facebook', profileId: biz.id, access: 'browser' })

    // Unsigned-in personal Facebook is refused.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })).toMatchObject({ ready: false, reason: expect.stringContaining('not signed in') })

    // Mark personal Facebook as signed in -> ready!
    w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'Boris Velnarov' WHERE id = ?").run(fbPersonal.id)
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })).toEqual({ ready: true, reason: null })

    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Created Facebook Page Natal Mystic at https://www.facebook.com/natalmystic' })
      return 'Page created.'
    })

    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })
    let run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({
      kind: 'create_page',
      status: 'done',
      summary: 'Created Facebook Page Natal Mystic at https://www.facebook.com/natalmystic'
    })
    const prompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(prompt).toContain('https://www.facebook.com/pages/create')
    expect(prompt).toContain('Page name to enter: Natal Mystic')
    expect(prompt).toContain('Clear natal chart readings and practical sky guides.')
    expect(prompt).toContain('Website: https://natal.example')
  })

  it('creates and fills a Personal Founder Facebook Page (Entrepreneur / Public Figure) with avatar and cover files', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    const fbPersonal = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Personal Facebook', access: 'browser', kind: 'profile' })
    w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'Boris Tsekinovsky' WHERE id = ?").run(fbPersonal.id)

    const founder = await w.call('profiles.create', {
      kind: 'personal',
      label: 'Boris Tsekinovsky',
      productId: w.productId,
      platforms: ['facebook'],
      purpose: 'Co-founder public page for Vivaa'
    })
    await w.call('profiles.save', {
      id: founder.id,
      kind: 'personal',
      profile: {
        firstName: 'Boris',
        lastName: 'Tsekinovsky',
        displayName: 'Boris Tsekinovsky',
        username: 'boris.vivaa',
        birthDate: '1984-05-10',
        gender: 'male',
        place: 'Chicago, USA',
        about: 'Co-founder of Vivaa. Sharing how we build it and what we learn from users.',
        website: 'https://vivaa.example',
        pictureIdea: 'Natural founder portrait',
        coverIdea: 'Warm calm desk workspace at sunrise'
      }
    })
    const founderFbPage = await w.call('accounts.create', {
      productId: w.productId,
      platform: 'facebook',
      label: 'Boris Tsekinovsky · Facebook',
      profileId: founder.id,
      access: 'browser',
      kind: 'page'
    })

    // 1. create_page on a Personal profile uses founder displayName + Entrepreneur/Public Figure guidance.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: founderFbPage.id })).toEqual({ ready: true, reason: null })
    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Created founder Page Boris Tsekinovsky' })
      return 'done'
    })
    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: founderFbPage.id })
    let run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({ kind: 'create_page', status: 'done' })
    const createPrompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(createPrompt).toContain('Page name to enter: Boris Tsekinovsky')
    expect(createPrompt).toContain('Entrepreneur')
    expect(createPrompt).toContain('Public Figure')

    // 2. fill_page opens the Pages list (or connected Page URL) and updates bio, website and media.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'fill_page', sourceAccountId: founderFbPage.id })).toEqual({ ready: true, reason: null })
    w.t.engine.on('agent.fill_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Updated Page bio, avatar and cover' })
      return 'done'
    })
    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'fill_page', sourceAccountId: founderFbPage.id })
    run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({ kind: 'fill_page', status: 'done', summary: 'Updated Page bio, avatar and cover' })
    const fillPrompt = w.t.engine.calls.find((c) => c.label === 'agent.fill_page')?.prompt ?? ''
    expect(fillPrompt).toContain('https://www.facebook.com/pages/?category=your_pages')
    expect(fillPrompt).toContain('Boris Tsekinovsky')
    expect(fillPrompt).toContain('Co-founder of Vivaa. Sharing how we build it and what we learn from users.')
    expect(fillPrompt).toContain('Signed-in Facebook')
    expect(fillPrompt).toContain('never edit a different Page')
  })

  it('runs create_page and fill_page directly in an API Facebook account’s own companion browser with strict identity verification', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    const founder = await w.call('profiles.create', {
      kind: 'personal',
      label: 'Boris CoFounder',
      productId: w.productId,
      platforms: ['facebook'],
      purpose: 'Co-founder of Vivaa'
    })
    await w.call('profiles.save', {
      id: founder.id,
      kind: 'personal',
      profile: {
        firstName: 'Boris',
        lastName: 'Marenko',
        displayName: 'Boris Marenko',
        username: 'boris.marenko',
        birthDate: '1978-03-15',
        gender: 'male',
        place: 'Miami, FL',
        about: 'Co-founder and developer of Vivaa.',
        website: 'https://vivaa.ai/',
        pictureIdea: 'Founder headshot'
      }
    })
    const personalApiFb = await w.call('accounts.create', {
      productId: w.productId,
      platform: 'facebook',
      label: 'Personal Boris',
      profileId: founder.id,
      email: 't.boris@gmail.com',
      access: 'browser'
    })
    // Simulate a Facebook API account (e.g. before or after saving a Page token) using Chrome as its companion browser.
    w.core.db.prepare("UPDATE accounts SET access = 'api', browser = 'chrome', status = 'login_required' WHERE id = ?").run(personalApiFb.id)

    expect(await w.call('agent.canStart', { accountId: personalApiFb.id, kind: 'create_page', sourceAccountId: personalApiFb.id })).toEqual({ ready: true, reason: null })
    expect(await w.call('agent.canStart', { accountId: personalApiFb.id, kind: 'fill_page', sourceAccountId: personalApiFb.id })).toEqual({ ready: true, reason: null })

    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('note_value', { label: 'Signed-in Facebook', value: 'Boris Marenko' })
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Verified signed-in account and created Boris Marenko Page' })
      return 'done'
    })
    await w.call('agent.start', { accountId: personalApiFb.id, kind: 'create_page', sourceAccountId: personalApiFb.id })
    let run = await w.call('agent.state', { accountId: personalApiFb.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: personalApiFb.id })
    }
    expect(run).toMatchObject({ kind: 'create_page', status: 'done' })
    expect(run?.typed).toContainEqual({ label: 'Signed-in Facebook', value: 'Boris Marenko' })
    const prompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(prompt).toContain('Personal Boris')
    expect(prompt).toContain('Google Chrome')
    expect(prompt).toContain('t.boris@gmail.com')
    expect(prompt).toContain('Signed-in Facebook')
    expect(prompt).toContain('STOP immediately without creating anything')
  })
})
