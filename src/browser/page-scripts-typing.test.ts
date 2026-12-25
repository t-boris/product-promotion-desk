import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { prepareTypingScript, setValueScript, typedScript, typingGuardScript } from './page-scripts'
import { FakeInput, makeRoot, run } from './page-scripts-fixture'
import { makeLexicalEnv } from './page-scripts-lexical-fixture'

describe('typingGuardScript (asked right before text is typed)', () => {
  const REF = '[data-ppd-ref="e1"]'
  /** Runs the guard on a page at `host` whose focus is whatever `focus` returns for the element. */
  function guard(hosts: string[], host: string, focus: (el: FakeInput) => unknown = (el) => el): { ok: boolean; reason?: string; host?: string } {
    const el = new FakeInput()
    const document = { ...makeRoot({ [REF]: el }), activeElement: focus(el) }
    return run(typingGuardScript('e1', hosts), document, { location: { hostname: host } })
  }

  it('passes only on a host of the platform with the cursor in the element', () => {
    expect(guard(['instagram.com'], 'www.instagram.com')).toEqual({ ok: true })
    expect(guard(['instagram.com'], 'INSTAGRAM.com')).toEqual({ ok: true })
    expect(guard(['facebook.com', 'instagram.com'], 'm.instagram.com')).toEqual({ ok: true })
  })

  it('refuses any other host, a look-alike, and a host that only ends with the same letters, and names the host', () => {
    for (const host of ['threads.net', 'instagram.com.evil.example', 'notinstagram.com', 'evilinstagram.com', '', 'instagram.co']) {
      expect(guard(['instagram.com'], host), host).toEqual({ ok: false, reason: 'wrong_host', host })
    }
    expect(guard([], 'instagram.com')).toMatchObject({ ok: false, reason: 'wrong_host' })
  })

  it('refuses when the cursor is in another element, or nowhere', () => {
    expect(guard(['instagram.com'], 'instagram.com', () => new FakeInput())).toEqual({ ok: false, reason: 'not_focused' })
    expect(guard(['instagram.com'], 'instagram.com', () => null)).toEqual({ ok: false, reason: 'not_focused' })
    expect(guard(['instagram.com'], 'instagram.com', () => ({}))).toEqual({ ok: false, reason: 'not_focused' })
  })

  it('follows the cursor into an open shadow root, and into nested ones', () => {
    expect(guard(['instagram.com'], 'instagram.com', (el) => ({ shadowRoot: { activeElement: el } }))).toEqual({ ok: true })
    expect(guard(['instagram.com'], 'instagram.com', (el) => ({ shadowRoot: { activeElement: { shadowRoot: { activeElement: el } } } }))).toEqual({ ok: true })
    expect(guard(['instagram.com'], 'instagram.com', () => ({ shadowRoot: { activeElement: new FakeInput() } }))).toEqual({ ok: false, reason: 'not_focused' })
  })

  it('says the element is gone when it is not in the page, whatever the host', () => {
    const result = run<{ ok: boolean; reason?: string }>(typingGuardScript('e9', ['instagram.com']), { ...makeRoot({}), activeElement: null }, { location: { hostname: 'instagram.com' } })
    expect(result).toEqual({ ok: false, reason: 'not_found' })
  })

  it('treats the hosts as data: quotes and code in them cannot break out of the script', () => {
    const sandbox: Record<string, unknown> = {}
    const hostile = `x"]; globalThis.pwned = true; ["`
    expect(guard([hostile], 'instagram.com').ok).toBe(false)
    run(typingGuardScript('e1', [hostile]), { ...makeRoot({ [REF]: new FakeInput() }), activeElement: null }, { location: { hostname: 'a.b' }, globalThis: sandbox })
    expect(sandbox.pwned).toBeUndefined()
  })
})

describe('Lexical and rich contenteditable typing scripts', () => {
  it('activates an empty Lexical editor with click/focus and a collapsed caret inside <p>', async () => {
    const env = makeLexicalEnv()
    const res = await (runInNewContext(prepareTypingScript('e7'), env.ctx) as Promise<{ ok: boolean }>)
    expect(res).toEqual({ ok: true })
    expect(env.events).toContain('mousedown')
    expect(env.events).toContain('click')
    expect(env.events).toContain('focus')
    expect(env.events).toContain('doc:selectionchange')
    expect(env.rangeOps).toEqual(['setStart:p:0', 'collapse:true'])
  })

  it('typedScript accepts normalized multi-line text only when Lexical actually reconciled [data-lexical-text="true"]', () => {
    const env = makeLexicalEnv()
    env.setState('Line 1\n\nLine 2\u200b', true)
    expect(runInNewContext(typedScript('e7', 'Line 1\n\nLine 2'), env.ctx)).toEqual({ ok: true })

    // Raw DOM text without [data-lexical-text="true"] must NOT pass on a Lexical editor.
    env.setState('Line 1\n\nLine 2', false)
    expect(runInNewContext(typedScript('e7', 'Line 1\n\nLine 2'), env.ctx)).toEqual({ ok: false })
  })

  it('setValueScript pastes into Lexical asynchronously and verifies reconciliation without ever writing textContent', async () => {
    const env = makeLexicalEnv({ acceptPaste: true })
    const res = await (runInNewContext(setValueScript('e7', 'Every year I forget how early it gets dark in Chicago.'), env.ctx) as Promise<{ ok: boolean }>)
    expect(res).toEqual({ ok: true })
    expect(env.events).toContain('paste')
    expect(env.rawTextContentWrites).toBe(0)
  })

  it('setValueScript refuses instead of clobbering textContent when a Lexical editor rejects paste and beforeinput', async () => {
    const env = makeLexicalEnv({ acceptPaste: false, acceptBeforeInput: false })
    const res = await (runInNewContext(setValueScript('e7', 'Caption text'), env.ctx) as Promise<{ ok: boolean; reason?: string }>)
    expect(res.ok).toBe(false)
    expect(res.reason).toMatch(/^rich_editor_rejected:div role=textbox/)
    expect(env.rawTextContentWrites).toBe(0)
  })

  it('refuses to confirm typing when an Instagram dialog caption counter stays at 0/2,200, and passes once the counter updates', async () => {
    // Non-Lexical contenteditable inside an Instagram dialog where DOM text appeared but React state stayed at 0/2,200.
    const stuck = makeLexicalEnv({ lexical: false, acceptPaste: false, dialogText: 'Create new post\n0/2,200\nShare' })
    stuck.setState('Caption text', false)
    expect(runInNewContext(typedScript('e7', 'Caption text'), stuck.ctx)).toEqual({ ok: false })
    const refused = await (runInNewContext(setValueScript('e7', 'Caption text'), stuck.ctx) as Promise<{ ok: boolean; reason?: string }>)
    expect(refused.ok).toBe(false)
    expect(refused.reason).toMatch(/^caption_counter_zero:/)

    // When paste updates Instagram's counter from 0/2,200 to 12/2,200, setValueScript succeeds.
    const working = makeLexicalEnv({ lexical: true, acceptPaste: true, dialogText: 'Create new post\n0/2,200\nShare' })
    const ok = await (runInNewContext(setValueScript('e7', 'Caption text'), working.ctx) as Promise<{ ok: boolean }>)
    expect(ok).toEqual({ ok: true })

    // Even when Instagram omits role="dialog" on the modal wrapper (closest returns null), body text 0/2,200 is still caught.
    const noRoleDialog = makeLexicalEnv({ lexical: false, acceptPaste: false, dialogText: '' })
    ;(noRoleDialog.ctx.document as unknown as { body: { innerText: string } }).body = { innerText: 'Create new post Add a caption... 0/2,200 Share' }
    noRoleDialog.setState('Caption text', false)
    expect(runInNewContext(typedScript('e7', 'Caption text'), noRoleDialog.ctx)).toEqual({ ok: false })

    // Even when el.closest('[role="dialog"]') matches a smaller inner dialog without 0/2,200, document.body's 0/2,200 is still caught.
    const nestedDialog = makeLexicalEnv({ lexical: false, acceptPaste: false, dialogText: 'Inner wrapper without counter' })
    ;(nestedDialog.ctx.document as unknown as { body: { innerText: string } }).body = { innerText: 'Create new post Add a caption... 0/2,200 Share' }
    nestedDialog.setState('Caption text', false)
    expect(runInNewContext(typedScript('e7', 'Caption text'), nestedDialog.ctx)).toEqual({ ok: false })
  })
})
