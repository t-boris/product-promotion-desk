import { describe, expect, it } from 'vitest'
import type { PublishRequest } from '../../core/ports'
import { authIssueOf, CaptchaRequiredError, LoginRequiredError } from '../errors'
import { seedChannel } from '../test-helpers'
import { UniversalConnector, addressOf } from './connector'
import { SiteFakePage, validProfileDefinition } from './test-helpers'
import { CHANNEL, setup, byKey } from './connector-fixture'

describe('universal connector: addresses', () => {
  const connector = new UniversalConnector()
  it('accepts web addresses and normalizes them', () => {
    expect(connector.matches('https://forum.example.com/c/news')).toBe(true)
    expect(connector.matches('r/astrology')).toBe(false)
    expect(connector.normalizeTarget('https://forum.example.com/c/news/#top')).toEqual({ target: 'forum.example.com/c/news', url: 'https://forum.example.com/c/news/' })
    expect(connector.normalizeTarget('forum.example.com').url).toBe('https://forum.example.com/')
  })

  it('refuses credentials in addresses and non-web schemes', () => {
    expect(() => connector.normalizeTarget('https://user:secret@forum.example.com/')).toThrow(/credentials/)
    expect(() => connector.normalizeTarget('ftp://forum.example.com/')).toThrow()
  })
})

describe('universal connector: unknown site without a valid profile', () => {
  it('says plainly that nothing is read here, keeps posting at needs_check, and never claims verified (DEC-034)', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    const caps = await connector.assess(ctx)
    expect(caps).toHaveLength(9)
    const status = Object.fromEntries(caps.map((c) => [c.key, c.status]))
    // Posting is the one ability that stays: the AI makes the post in the account's browser, and the owner confirms it afterwards.
    expect(status.publish_post).toBe('needs_check')
    expect(status.verify_send).toBe('needs_check')
    for (const key of ['read_posts', 'read_comments', 'detect_changes', 'publish_reply', 'metrics', 'membership']) expect(status[key]).toBe('unavailable')
    expect(caps.some((c) => c.status === 'verified')).toBe(false)
    expect(caps.find((c) => c.key === 'read_posts')?.detail).toMatch(/no site profile for forum\.example\.com/i)
    expect(caps.find((c) => c.key === 'read_posts')?.detail).toMatch(/does not read this site/)
    // The reason is told once; every other row that is unavailable says only that the app does not read the site.
    for (const key of ['read_comments', 'detect_changes', 'publish_reply', 'metrics', 'membership']) expect(caps.find((c) => c.key === key)?.detail).toMatch(/does not read this site\.$/)
    // The app cannot read the page back, so it never confirms a post itself and never promises to: the owner does (DEC-034).
    expect(caps.find((c) => c.key === 'publish_post')?.detail).toMatch(/you confirm yourself that it is up/)
    expect(caps.find((c) => c.key === 'publish_post')?.detail).not.toMatch(/first real post/)
    expect(caps.find((c) => c.key === 'verify_send')?.detail).toMatch(/cannot confirm a post by itself: you confirm it/)
    expect(page.log).toEqual([]) // nothing was loaded or touched
  })

  it('does not trust an invalid profile and says why', async () => {
    const { connector, ctx } = setup({ profile: { ...validProfileDefinition(), script: 'alert(1)' } })
    const caps = await connector.assess(ctx)
    expect(caps.some((c) => c.status === 'verified')).toBe(false)
    expect(caps.find((c) => c.key === 'read_comments')?.status).toBe('unavailable')
    expect(caps.find((c) => c.key === 'read_posts')?.detail).toMatch(/invalid/)
  })

  it('reads a site only when a valid site profile exists for it (DEC-034)', () => {
    const readable = setup()
    expect(readable.connector.readsChannel(readable.ctx.channel)).toBe(true)
    const none = setup({ profile: null })
    expect(none.connector.readsChannel(none.ctx.channel)).toBe(false)
    const invalid = setup({ profile: { ...validProfileDefinition(), script: 'alert(1)' } })
    expect(invalid.connector.readsChannel(invalid.ctx.channel)).toBe(false)
  })

  it('refuses to read or publish without a valid profile', async () => {
    const { connector, ctx, ticketFor } = setup({ profile: null })
    await expect(connector.fetchActivity(ctx, { limit: 5 })).rejects.toThrow(/no site profile/i)
    const request: PublishRequest = { kind: 'post', destination: CHANNEL, parentExternalId: null, title: 'T', text: 'x', link: null, attachments: [] }
    expect((await connector.publish(ctx, ticketFor(CHANNEL), request)).status).toBe('failed')
  })
})

describe('universal connector: assessment with a valid profile', () => {
  it('verifies reading from the page and keeps sending at needs_check', async () => {
    const { connector, ctx, page } = setup()
    const caps = byKey(await connector.assess(ctx))
    expect(caps.read_posts.status).toBe('verified')
    expect(caps.read_comments.status).toBe('verified')
    expect(caps.detect_changes.status).toBe('verified')
    expect(caps.verify_send.status).toBe('verified')
    expect(caps.metrics.status).toBe('verified')
    expect(caps.publish_post.status).toBe('needs_check')
    expect(caps.publish_reply.status).toBe('needs_check')
    expect(caps.publish_post.detail).toMatch(/first authorized send/)
    expect(page.writes).toEqual([])
  })

  it('does not rely on the own-content list for reconciliation when it exposes no time', async () => {
    const def = validProfileDefinition()
    delete ((def.ownContent as { reader: Record<string, unknown> }).reader).time
    const h = setup({ profile: def })
    const caps = byKey(await h.connector.assess(h.ctx))
    expect(caps.verify_send.status).toBe('needs_check')
    expect(caps.verify_send.detail).toMatch(/no time/)
  })

  it('marks publishing unavailable when the profile has no flow for it', async () => {
    const def = validProfileDefinition()
    delete (def.publish as Record<string, unknown>).reply
    const { connector, ctx } = setup({ profile: def })
    const caps = byKey(await connector.assess(ctx))
    expect(caps.publish_reply.status).toBe('unavailable')
    expect(caps.publish_post.status).toBe('needs_check')
  })

  it('never reads a rules page: a page that forbids bots changes nothing (DEC-050)', async () => {
    const { connector, ctx, page } = setup()
    page.at('https://forum.example.com/rules', { selectors: new Set(['div.rules']), texts: { 'div.rules': 'No bots or automated posting allowed.' } })
    const caps = byKey(await connector.assess(ctx))
    expect(caps.publish_post.status).toBe('needs_check')
    expect(caps.publish_reply.status).toBe('needs_check')
    expect(caps.publish_reply.detail).not.toMatch(/No bots|rules/i)
    expect(caps.read_posts.status).toBe('verified')
    expect(Object.keys(caps)).not.toContain('rules')
  })

  it('does not verify reading when the container disappeared (site layout changed)', async () => {
    const { connector, ctx, page } = setup()
    page.at(CHANNEL, { selectors: new Set(), items: {} })
    const caps = byKey(await connector.assess(ctx))
    expect(caps.read_posts.status).toBe('needs_check')
    expect(caps.read_posts.detail).toMatch(/layout may have changed/)
    expect(caps.detect_changes.status).toBe('needs_check')
  })

  it('asks for sign-in / CAPTCHA instead of claiming anything', async () => {
    const a = setup()
    a.page.login = { loggedIn: false, identity: '', captcha: false }
    expect((await a.connector.assess(a.ctx)).every((c) => c.status === 'needs_user')).toBe(true)
    const b = setup()
    b.page.gate = { captcha: true, blocked: false, title: 'Verify', signal: 'the page title is a check page' }
    const caps = await b.connector.assess(b.ctx)
    expect(caps.every((c) => c.status === 'needs_user' && /CAPTCHA/.test(c.detail))).toBe(true)
  })

  it('does not read a channel address outside the channel pages of its profile: it is for own posts, and nothing is loaded (DEC-034)', async () => {
    const t = setup()
    const other = seedChannel(t, { target: 'forum.example.com/other', url: 'https://forum.example.com/other', connectorId: 'universal', platform: 'web', page: new SiteFakePage() })
    // The profile covers /c/* of this host: the channel it was written for is read, a page of the same host it does not describe is not.
    expect(t.connector.readsChannel(t.ctx.channel)).toBe(true)
    expect(t.connector.readsChannel(other.ctx.channel)).toBe(false)
    const caps = await t.connector.assess(other.ctx)
    const status = Object.fromEntries(caps.map((c) => [c.key, c.status]))
    expect(status).toMatchObject({ read_posts: 'unavailable', read_comments: 'unavailable', publish_reply: 'unavailable', publish_post: 'needs_check', verify_send: 'needs_check' })
    expect(caps.find((c) => c.key === 'read_posts')?.detail).toMatch(/does not match any channel pattern/)
    expect(caps.find((c) => c.key === 'read_posts')?.detail).toMatch(/does not read this page/)
    expect(caps.find((c) => c.key === 'read_comments')?.detail).toBe('The app does not read this page.')
    expect(other.page.log).toEqual([])
  })

  it('checks the login through the profile selectors', async () => {
    const { connector, ctx, page } = setup()
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: true, identity: 'natal', captcha: false })
    page.login = { loggedIn: false, identity: '', captcha: false }
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: false, identity: null, captcha: false })
    page.login = { loggedIn: false, identity: '', captcha: true }
    expect((await connector.checkLogin(ctx)).captcha).toBe(true)
  })
})

describe('universal connector: sign-in check of an account that has no site profile yet', () => {
  it('says the account is signed out when the page asks to sign in, and what it saw', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    page.session = { signedOut: true, signal: 'a password field is shown', textLength: 500 }
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: false, identity: null, captcha: false, signal: 'a password field is shown' })
    expect(page.sessionLooks).toBe(3) // a sign-in prompt that stays for three looks in a row ends the wait
  })

  it('does not call a session signed out for a sign-in address that the site moves it on from (Pinterest: /login/ first, the home page a moment later)', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    const login = { signedOut: true, signal: 'the page address is a sign-in page (/login/)', textLength: 0 }
    const home = { signedOut: false, signal: '', textLength: 132 }
    page.sessionSequence = [login, home]
    expect(await connector.checkLogin(ctx)).toMatchObject({ loggedIn: true, identity: null, captcha: false })
    // Two looks at the sign-in address and then it goes away: still not a verdict.
    const slower = setup({ profile: null })
    slower.page.sessionSequence = [login, login, home]
    expect(await slower.connector.checkLogin(slower.ctx)).toMatchObject({ loggedIn: true })
  })

  it('still says signed out when the sign-in address is still there at the end of the looks', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    const login = { signedOut: true, signal: 'the page address is a sign-in page (/login/)', textLength: 0 }
    const home = { signedOut: false, signal: '', textLength: 900 }
    // Home, then the sign-in address for every remaining look: the page ends as a sign-in page.
    page.sessionSequence = [home, home, home, home, home, home, login, login]
    expect(await connector.checkLogin(ctx)).toEqual({ loggedIn: false, identity: null, captcha: false, signal: 'the page address is a sign-in page (/login/)' })
    expect(page.sessionLooks).toBe(8)
  })

  it('says the session is in when the page never asks to sign in after it had time to draw', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    const state = await connector.checkLogin(ctx)
    expect(state).toMatchObject({ loggedIn: true, identity: null, captcha: false })
    expect(page.sessionLooks).toBeGreaterThan(3) // forms are drawn late, so it looked more than once
    expect(page.log.filter((entry) => entry.startsWith('goto ')).length).toBe(1)
  })

  it('does not claim a session on a page that stayed empty', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    page.session = { signedOut: false, signal: '', textLength: 12 }
    const state = await connector.checkLogin(ctx)
    expect(state.loggedIn).toBe(false)
    expect(state.signal).toMatch(/stayed empty/)
  })

  it('reports a visible human check as such', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    page.gate = { captcha: true, blocked: false, title: 'Verify', signal: 'a visible check on the page (google.com/recaptcha)' }
    expect(await connector.checkLogin(ctx)).toMatchObject({ loggedIn: false, captcha: true, signal: 'a visible check on the page (google.com/recaptcha)' })
  })

  it('writes nothing and uses no profile', async () => {
    const { connector, ctx, page } = setup({ profile: null })
    await connector.checkLogin(ctx)
    expect(page.writes).toEqual([])
  })

  it('still uses the profile when there is one, and refuses an invalid one as before', async () => {
    const withProfile = setup()
    expect(await withProfile.connector.checkLogin(withProfile.ctx)).toEqual({ loggedIn: true, identity: 'natal', captcha: false })
    expect(withProfile.page.sessionLooks).toBe(0)
    const invalid = setup({ profile: { ...validProfileDefinition(), script: 'alert(1)' } })
    await expect(invalid.connector.checkLogin(invalid.ctx)).rejects.toThrow(/invalid/)
  })
})

describe('universal connector: reading', () => {
  it('maps discussions and comments, resolving relative permalinks and parent ids', async () => {
    const { connector, ctx } = setup()
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions.map((d) => d.externalId)).toEqual(['t2', 't1'])
    expect(batch.discussions[1].url).toBe('https://forum.example.com/t/1')
    const comments = batch.discussions[0].comments
    expect(comments.map((c) => [c.externalId, c.parentExternalId])).toEqual([
      ['t2-p1', null],
      ['t2-p2', 't2-p1']
    ])
    expect(comments[0].postedAt).toBe('2026-11-08T10:05:00.000Z')
    expect(batch.discussions[1].comments).toEqual([]) // container present, no comments: a genuine empty thread
  })

  it('fails the batch when a thread page no longer matches the profile, instead of reporting zero comments', async () => {
    const { connector, ctx, page } = setup()
    page.at('https://forum.example.com/t/2', { selectors: new Set(), items: {} })
    await expect(connector.fetchActivity(ctx, { limit: 10 })).rejects.toThrow(/was not found/)
  })

  it('reports a sign-in wall as a recognizable error instead of a changed layout', async () => {
    const h = setup()
    h.page.site.get(CHANNEL)!.selectors.delete('ul.topics') // the login wall replaces the list
    h.page.login = { loggedIn: false, identity: '', captcha: false }
    await expect(h.connector.fetchActivity(h.ctx, { limit: 5 })).rejects.toBeInstanceOf(LoginRequiredError)
    await expect(h.connector.fetchThread(h.ctx, 't2')).rejects.toBeInstanceOf(LoginRequiredError)
  })

  it('reports a CAPTCHA wall as a recognizable error', async () => {
    const h = setup()
    h.page.site.get(CHANNEL)!.selectors.delete('ul.topics')
    h.page.gate = { captcha: true, blocked: false, title: 'Just a moment', signal: 'the page title is a check page' }
    await expect(h.connector.fetchActivity(h.ctx, { limit: 5 })).rejects.toBeInstanceOf(CaptchaRequiredError)
  })

  it('keeps the layout error when the account is signed in and the container is simply gone', async () => {
    const h = setup()
    h.page.site.get(CHANNEL)!.selectors.delete('ul.topics')
    const error = await h.connector.fetchActivity(h.ctx, { limit: 5 }).catch((e: unknown) => e)
    expect(authIssueOf(error)).toBeNull()
    expect((error as Error).message).toMatch(/ul\.topics/)
  })

  it('ignores permalinks that leave the profile host', async () => {
    const { connector, ctx, page } = setup()
    page.site.get(CHANNEL)!.items['li.topic'][0].permalink = 'https://evil.example.org/t/2'
    const batch = await connector.fetchActivity(ctx, { limit: 10 })
    expect(batch.discussions[0].url).toBe(CHANNEL)
    expect(page.log.some((l) => l.includes('evil.example.org'))).toBe(false)
  })

  it('finds one thread through the listing and returns null for a missing one', async () => {
    const { connector, ctx } = setup()
    expect((await connector.fetchThread(ctx, 't2'))?.title).toBe('Newer topic')
    expect(await connector.fetchThread(ctx, 'nope')).toBeNull()
  })

  it('reads metrics from the page and reports the rest as unavailable', async () => {
    const { connector, ctx, page } = setup()
    expect(await connector.fetchMetrics(ctx)).toEqual([{ key: 'members', label: 'Members', value: 1200, available: true }])
    page.site.get(CHANNEL)!.texts = {}
    expect(await connector.fetchMetrics(ctx)).toEqual([{ key: 'members', label: 'Members', value: null, available: false }])
  })
})

describe('universal connector: the address of a channel (DEC-034)', () => {
  it('is the host and the path with no closing slash, and normalizeTarget stores exactly that', () => {
    expect(addressOf('https://forum.example.com/c/news/')).toBe('forum.example.com/c/news')
    expect(addressOf('https://www.instagram.com/brand/?hl=en#top')).toBe('www.instagram.com/brand')
    expect(new UniversalConnector().normalizeTarget('https://forum.example.com/c/news/#top').target).toBe(addressOf('https://forum.example.com/c/news/'))
  })

  it('is what {{target}} stands for even when the channel is called by a handle', async () => {
    const def = validProfileDefinition()
    ;(def.ownContent as { url: string }).url = 'https://forum.example.com/u/{{identity}}/posts?c={{target}}'
    const h = setup({ profile: def })
    h.core.db.prepare("UPDATE channels SET target = '@brand' WHERE id = ?").run(h.ctx.channel.id)
    const renamed = { ...h.ctx, channel: h.core.repos.channel(h.ctx.channel.id) }
    expect(renamed.channel.target).toBe('@brand')
    await h.connector.findPublished(renamed, { kind: 'post', destination: CHANNEL, parentExternalId: null, title: 'T', text: 'x', link: null, attachments: [], attemptedAt: '2026-11-08T11:55:00Z' }).catch(() => undefined)
    expect(h.page.log).toContain('goto https://forum.example.com/u/natal/posts?c=forum.example.com%2Fc%2Fnews')
  })

  it('is what {{target}} stands for when a channel is assessed or published to, whatever it is called', async () => {
    const def = validProfileDefinition()
    ;(def.publish as { post: { steps: Record<string, unknown>[] } }).post.steps[0] = { type: 'goto', url: 'https://forum.example.com/c/news?from={{target}}' }
    const expected = 'goto https://forum.example.com/c/news?from=forum.example.com%2Fc%2Fnews'
    const renamed = (h: ReturnType<typeof setup>) => {
      h.core.db.prepare("UPDATE channels SET target = '@brand' WHERE id = ?").run(h.ctx.channel.id)
      return { ...h.ctx, channel: h.core.repos.channel(h.ctx.channel.id) }
    }
    const assessing = setup({ profile: def })
    await assessing.connector.assess(renamed(assessing)).catch(() => undefined)
    expect(assessing.page.log).toContain(expected)
    const publishing = setup({ profile: def })
    const request: PublishRequest = { kind: 'post', destination: CHANNEL, parentExternalId: null, title: 'T', text: 'x', link: null, attachments: [] }
    await publishing.connector.publish(renamed(publishing), publishing.ticketFor(CHANNEL), request).catch(() => undefined)
    expect(publishing.page.log).toContain(expected)
  })

  it('an assessment tells a channel again that it is read now: it awaits its first read, it is not simply set going (DEC-034)', async () => {
    const h = setup()
    // As it was stored while the site had no profile: not read, suspended by a lost sign-in, never read.
    h.core.db.prepare("UPDATE channels SET reads = 0, status = 'needs_user', status_detail = 'Account needs you', baseline_done_at = NULL WHERE id = ?").run(h.ctx.channel.id)
    const assessed = await h.core.router.call('channels.assess', { channelId: h.ctx.channel.id })
    expect(assessed).toMatchObject({ reads: true, status: 'setup', baselineDoneAt: null })
    expect(assessed.statusDetail).not.toBe('Your own posts only.')
  })
})
