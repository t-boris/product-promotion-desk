// The AI agent on an account (DEC-018): what a mission needs, what it never shows the AI, how it asks the owner, how it ends.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AiError } from '../ports'
import { OWNER_HAS_BROWSER } from '../browser-agent/toolbox'
import { PASSWORD, EMAIL, home, PROFILE, profileOf, ready, page, start, state, tick, asTheAI, finished, until, form } from './agent-runs-fixture'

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
