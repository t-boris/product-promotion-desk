import { describe, expect, it } from 'vitest'
import type { ControlledSession } from '../../core/browser-session'
import { TicketError, type PublishRequest } from '../../core/ports'
import { authIssueOf, LoginRequiredError } from '../errors'
import type { UniversalConnector } from './connector'
import { item, validProfileDefinition } from './test-helpers'
import { CHANNEL, setup } from './connector-fixture'

describe('universal connector: publishing', () => {
  const reply = (over: Partial<PublishRequest> = {}): PublishRequest => ({
    kind: 'reply',
    destination: 'https://forum.example.com/t/2',
    parentExternalId: 't2-p1',
    title: null,
    text: 'Thanks for asking!',
    link: null,
    attachments: [],
    ...over
  })
  const post = (over: Partial<PublishRequest> = {}): PublishRequest => ({ kind: 'post', destination: CHANNEL, parentExternalId: null, title: 'Birth chart basics', text: 'Body', link: null, attachments: [], ...over })

  it('runs the reply steps with placeholders filled in, using the ticket for every write', async () => {
    const h = setup()
    h.page.afterSubmitUrl = 'https://forum.example.com/t/2'
    h.page.site.get('https://forum.example.com/t/2')!.selectors.add('div.post.mine')
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(reply().destination), reply())
    expect(outcome.status).toBe('confirmed')
    expect(h.page.log).toContain('goto https://forum.example.com/t/2')
    expect(h.page.writes).toEqual([
      'click div.post[data-id="t2-p1"] button.reply',
      'fill textarea.editor Thanks for asking!',
      'click button.submit'
    ])
  })

  it('confirms a post by URL pattern and captures its id', async () => {
    const h = setup()
    h.page.afterSubmitUrl = 'https://forum.example.com/t/77'
    h.page.at('https://forum.example.com/t/77', { pageText: 'Birth chart basics — first post', selectors: new Set() })
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
    expect(outcome).toEqual({ status: 'confirmed', url: 'https://forum.example.com/t/77', externalId: '77' })
  })

  it('does not confirm when only part of the verification holds', async () => {
    const h = setup()
    h.page.afterSubmitUrl = 'https://forum.example.com/t/77'
    h.page.at('https://forum.example.com/t/77', { pageText: 'something else entirely', selectors: new Set() })
    expect((await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())).status).toBe('unknown')
  })

  it('maps the site rejection message to a definite failure', async () => {
    const h = setup()
    h.page.errors = ['You are posting too fast']
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/too fast/) })
  })

  it('stops with a definite failure, and no submit click, when the owner used a sign-out page of the account in their own window while the flow typed (DEC-038)', async () => {
    const h = setup()
    h.page.afterSubmitUrl = 'https://forum.example.com/t/2'
    h.page.site.get('https://forum.example.com/t/2')!.selectors.add('div.post.mine')
    const fill = h.page.fill.bind(h.page)
    h.page.fill = async (selector: string, text: string) => {
      await fill(selector, text)
      ;(h.ctx.session as ControlledSession).noteIdentityActivity()
    }
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(reply().destination), reply())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/sign-in may have changed/) })
    expect(h.page.writes.some((w) => w.startsWith('click button.submit'))).toBe(false)
  })

  it('reports unknown when the page breaks after the submit click', async () => {
    const h = setup()
    h.page.failOnClickAt = 2 // the submit click of the post flow
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
    expect(outcome).toMatchObject({ status: 'unknown', error: expect.stringMatching(/page crashed/) })
  })

  it('reports a definite failure when a step fails before the submit click', async () => {
    const h = setup()
    h.page.site.get(CHANNEL)!.selectors.delete('button.new-topic') // layout changed: the flow cannot start
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
    expect(outcome).toMatchObject({ status: 'failed', error: expect.stringMatching(/layout may have changed/) })
    expect(h.page.writes).toEqual([])
  })

  it('refuses an unsafe parent id instead of building a selector from it', async () => {
    const h = setup()
    const outcome = await h.connector.publish(h.ctx, h.ticketFor(reply().destination), reply({ parentExternalId: '"] , body , ["' }))
    expect(outcome.status).toBe('failed')
    expect(h.page.writes).toEqual([])
  })

  it('requires a valid ticket for the exact destination', async () => {
    const h = setup()
    await expect(h.connector.publish(h.ctx, undefined as never, post())).rejects.toBeInstanceOf(TicketError)
    await expect(h.connector.publish(h.ctx, h.ticketFor('https://forum.example.com/other'), post())).rejects.toThrow(/destination/)
    expect(h.page.log).toEqual([])
  })

  it('refuses destinations outside the profile host and attachments', async () => {
    const h = setup()
    const outside = post({ destination: 'https://evil.example.org/' })
    expect((await h.connector.publish(h.ctx, h.ticketFor(outside.destination), outside)).status).toBe('failed')
    const withFile = post({ attachments: [{ name: 'a.png', path: '/x/a.png', mime: 'image/png', sha256: 'aa' }] })
    expect((await h.connector.publish(h.ctx, h.ticketFor(withFile.destination), withFile)).status).toBe('failed')
    expect(h.page.log).toEqual([])
  })

  describe('session checks before the first write', () => {
    const failureOf = (outcome: Awaited<ReturnType<UniversalConnector['publish']>>): string => (outcome.status === 'failed' ? outcome.error : `not failed: ${outcome.status}`)

    it('refuses with a recognizable sign-in error when the account is not signed in', async () => {
      const h = setup()
      h.page.login = { loggedIn: false, identity: '', captcha: false }
      const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
      expect(outcome.status).toBe('failed')
      expect(authIssueOf(failureOf(outcome))).toBe('login')
      expect(h.page.writes).toEqual([])
    })

    it('refuses with a recognizable CAPTCHA error when the site shows a human check', async () => {
      const h = setup()
      h.page.login = { loggedIn: true, identity: 'natal', captcha: true }
      const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
      expect(authIssueOf(failureOf(outcome))).toBe('captcha')
      expect(h.page.writes).toEqual([])
    })

    it('refuses when someone else is signed in than the configured account', async () => {
      const h = setup()
      h.page.login = { loggedIn: true, identity: 'someone_else', captcha: false }
      const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
      expect(failureOf(outcome)).toMatch(/someone_else.*natal/)
      expect(h.page.writes).toEqual([])
    })

    it('refuses when the site does not reveal who is signed in although the account has a confirmed identity', async () => {
      const h = setup()
      h.page.login = { loggedIn: true, identity: '', captcha: false }
      const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
      expect(failureOf(outcome)).toMatch(/who is signed in/)
      expect(h.page.writes).toEqual([])
    })

    it('refuses when the profile cannot read the signed-in name but the account identity is known', async () => {
      const def = validProfileDefinition({ login: { loggedInSelector: '#current-user', captchaSelector: '.captcha' } })
      const h = setup({ profile: def })
      const outcome = await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())
      expect(failureOf(outcome)).toMatch(/who is signed in/)
      expect(h.page.writes).toEqual([])
    })

    it('compares the name ignoring case and spacing, and publishes', async () => {
      const h = setup()
      h.page.login = { loggedIn: true, identity: '  NATAL ', captcha: false }
      h.page.afterSubmitUrl = 'https://forum.example.com/t/77'
      h.page.at('https://forum.example.com/t/77', { pageText: 'Birth chart basics', selectors: new Set() })
      expect((await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())).status).toBe('confirmed')
    })

    it('does not block an account whose identity is not known yet', async () => {
      const h = setup()
      h.core.db.prepare('UPDATE accounts SET identity = NULL WHERE id = ?').run(h.accountId)
      h.page.login = { loggedIn: true, identity: 'anyone', captcha: false }
      h.page.afterSubmitUrl = 'https://forum.example.com/t/77'
      h.page.at('https://forum.example.com/t/77', { pageText: 'Birth chart basics', selectors: new Set() })
      const { ctx } = h.core.connectorContext(h.channel.id)
      expect((await h.connector.publish(ctx, h.ticketFor(CHANNEL), post())).status).toBe('confirmed')
    })
  })

  it('stops with a definite failure when the profile has no flow for the action', async () => {
    const def = validProfileDefinition()
    delete (def.publish as Record<string, unknown>).post
    const h = setup({ profile: def })
    expect((await h.connector.publish(h.ctx, h.ticketFor(CHANNEL), post())).status).toBe('failed')
  })
})

describe('universal connector: resolving unknown outcomes', () => {
  const attemptedAt = '2026-11-08T11:55:00Z' // the own item "mine-1" was created at 12:00, i.e. after the attempt
  const request: PublishRequest = { kind: 'reply', destination: 'https://forum.example.com/t/2', parentExternalId: 't2-p1', title: null, text: 'My earlier  reply', link: null, attachments: [], attemptedAt }
  const OWN = 'https://forum.example.com/u/natal/posts'
  const ownItems = (h: ReturnType<typeof setup>, items: ReturnType<typeof item>[]): void => {
    h.page.site.get(OWN)!.items['div.post'] = items
  }

  it('finds own content that matches the request body, parent and time', async () => {
    const { connector, ctx } = setup()
    expect(await connector.findPublished(ctx, request)).toEqual({ url: 'https://forum.example.com/t/2#9', externalId: 'mine-1' })
    expect(await connector.findPublished(ctx, { ...request, text: 'never sent' })).toBeNull()
  })

  it('never matches older content with identical text', async () => {
    const h = setup()
    ownItems(h, [item({ id: 'old', body: 'Thanks!', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#1', time: '2026-10-01T09:00:00Z' })])
    expect(await h.connector.findPublished(h.ctx, { ...request, text: 'Thanks!' })).toBeNull()
  })

  it('does not match a comment under another parent', async () => {
    const h = setup()
    ownItems(h, [item({ id: 'x', body: 'My earlier reply', parentId: 't2-p2', permalink: 'https://forum.example.com/t/2#2', time: '2026-11-08T12:00:00Z' })])
    expect(await h.connector.findPublished(h.ctx, request)).toBeNull()
  })

  it('picks the new comment among older identical ones', async () => {
    const h = setup()
    ownItems(h, [
      item({ id: 'old', body: 'My earlier reply', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#1', time: '2026-10-01T09:00:00Z' }),
      item({ id: 'new', body: 'My earlier reply', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#3', time: '2026-11-08T12:01:00Z' })
    ])
    expect(await h.connector.findPublished(h.ctx, request)).toMatchObject({ externalId: 'new' })
  })

  it('allows a few minutes of clock skew but not more', async () => {
    const h = setup()
    ownItems(h, [item({ id: 'a', body: 'My earlier reply', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#1', time: '2026-11-08T11:52:00Z' })])
    expect(await h.connector.findPublished(h.ctx, request)).toMatchObject({ externalId: 'a' })
    ownItems(h, [item({ id: 'b', body: 'My earlier reply', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#1', time: '2026-11-08T11:40:00Z' })])
    expect(await h.connector.findPublished(h.ctx, request)).toBeNull()
  })

  it('does not match an item whose time is missing or unreadable', async () => {
    const h = setup()
    ownItems(h, [item({ id: 'a', body: 'My earlier reply', parentId: 't2-p1', permalink: 'https://forum.example.com/t/2#1', time: 'yesterday-ish' })])
    expect(await h.connector.findPublished(h.ctx, request)).toBeNull()
  })

  it('finds a post by title and time, not by title alone', async () => {
    const h = setup()
    const postRequest: PublishRequest = { kind: 'post', destination: CHANNEL, parentExternalId: null, title: 'Birth chart basics', text: 'Body', link: null, attachments: [], attemptedAt }
    ownItems(h, [
      item({ id: 'old-topic', title: 'Birth chart basics', body: 'Body', permalink: 'https://forum.example.com/t/5', time: '2026-09-01T09:00:00Z' }),
      item({ id: 'other', title: 'Another title', body: 'Body', permalink: 'https://forum.example.com/t/6', time: '2026-11-08T12:00:00Z' })
    ])
    expect(await h.connector.findPublished(h.ctx, postRequest)).toBeNull()
    ownItems(h, [item({ id: 'fresh', title: 'Birth chart basics', body: 'Body', permalink: 'https://forum.example.com/t/7', time: '2026-11-08T12:00:00Z' })])
    expect(await h.connector.findPublished(h.ctx, postRequest)).toMatchObject({ externalId: 'fresh' })
  })

  it('refuses to guess when the time of the attempt is unknown', async () => {
    const { connector, ctx } = setup()
    await expect(connector.findPublished(ctx, { ...request, attemptedAt: undefined })).rejects.toThrow(/time of the send attempt/)
  })

  it('throws when the profile cannot tell new content from old (no time, or no parent for a reply), instead of answering "not published"', async () => {
    const noTime = validProfileDefinition()
    delete ((noTime.ownContent as { reader: Record<string, unknown> }).reader).time
    const a = setup({ profile: noTime })
    await expect(a.connector.findPublished(a.ctx, request)).rejects.toThrow(/time/)

    const noParent = validProfileDefinition()
    delete ((noParent.ownContent as { reader: Record<string, unknown> }).reader).parentId
    const b = setup({ profile: noParent })
    await expect(b.connector.findPublished(b.ctx, request)).rejects.toThrow(/parent/)
  })

  it('throws when the profile cannot look up own content, so "cannot look" is never "not published"', async () => {
    const def = validProfileDefinition()
    delete def.ownContent
    const { connector, ctx } = setup({ profile: def })
    await expect(connector.findPublished(ctx, request)).rejects.toThrow(/cannot look up/)
  })

  it('throws a recognizable sign-in error when the own-content page is a login wall', async () => {
    const h = setup()
    h.page.site.get(OWN)!.selectors.delete('div.mine')
    h.page.login = { loggedIn: false, identity: '', captcha: false }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toBeInstanceOf(LoginRequiredError)
  })
})
