import { afterEach, describe, expect, it } from 'vitest'
import { newId } from '../../core/db/database'
import { apiKeyKey } from '../../core/vault'
import { guideSteps } from '../../shared/connection-guide'
import { handleOf, parseExternalId } from './connector'
import { FAKE_IG_TOKEN, IG_ACCOUNT_ID } from './fake-instagram'
import { closeWorld, PROFILE_URL, DAY, world, connected, picture, made } from './instagram-fixture'

afterEach(closeWorld)

describe('the address of an Instagram profile', () => {
  it('is the profile itself, as an address or a handle, and never a post or a page of Instagram', () => {
    expect(handleOf('https://www.instagram.com/NatalMystic/')).toBe('natalmystic')
    expect(handleOf('instagram.com/natal.mystic')).toBe('natal.mystic')
    expect(handleOf('@natal_mystic')).toBe('natal_mystic')
    expect(handleOf('https://www.instagram.com/p/Cabc123/')).toBeNull()
    expect(handleOf('https://www.instagram.com/explore/')).toBeNull()
    expect(handleOf('https://www.instagram.com/reel/Cabc/')).toBeNull()
    expect(handleOf('https://www.threads.net/@natalmystic')).toBeNull()
    expect(parseExternalId('ig:m:17900000000000001')).toEqual({ kind: 'post', id: '17900000000000001' })
    expect(parseExternalId('ig:c:17900000000000002')).toEqual({ kind: 'comment', id: '17900000000000002' })
    expect(parseExternalId('th:1')).toBeNull()
  })
})

describe('an Instagram account that works through the Instagram API (DEC-082)', () => {
  it('is offered for Instagram beside the browser account, with the steps that get the token; the API connector is never chosen by an address alone', async () => {
    const w = world()
    const info = (await w.call('platforms.list', undefined as never)).find((p) => p.platform === 'instagram')
    expect(info).toMatchObject({ connectorId: 'universal', api: { accountKind: 'developer app', keyLabel: 'Instagram access token', renews: true } })
    expect(info?.api).not.toHaveProperty('onceSecret')
    expect(w.core.connectors.resolve(PROFILE_URL)?.id).toBe('universal')
    const steps = guideSteps(info, { kind: null, access: 'api' })
    expect(steps.length).toBe(8)
    expect(steps.filter((s) => s.url).every((s) => s.link)).toBe(true)
    expect(steps.map((s) => s.text).join(' ')).toMatch(/professional.*API setup with Instagram login.*instagram_business_content_publish.*Generate token.*Go live.*A place for files/s)
  })

  it('keeps the token in the vault only, and becomes ready under the profile\'s name, whichever of its two shapes Instagram answers in', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Instagram', access: 'api' })
    expect(account).toMatchObject({ access: 'api', status: 'login_required' })
    await expect(w.call('vault.saveApiKey', { accountId: account.id, key: 'not a token' })).rejects.toMatchObject({ code: 'invalid_input' })
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: ` ${FAKE_IG_TOKEN} ` })
    expect(ready).toMatchObject({ status: 'ready', identity: '@natalmystic', identityUrl: 'https://www.instagram.com/natalmystic/' })
    expect(w.secrets.values.get(apiKeyKey(account.id))).toBe(FAKE_IG_TOKEN)
    expect(w.logged()).not.toContain(FAKE_IG_TOKEN)
    w.instagram.profileInList = true
    expect(await w.call('accounts.checkLogin', { accountId: account.id })).toMatchObject({ status: 'ready', identity: '@natalmystic' })
    // A read carries the token as a parameter, as Meta's pages show it.
    expect(w.instagram.calls.every((c) => c.auth === 'query')).toBe(true)
  })

  it('renews the token a day after it was saved and a week after each renewal, by the times the application remembers', async () => {
    const w = await connected()
    const keys = w.core.services.keys as { renewDue(): Promise<number> }
    const now = (): void => {
      w.instagram.nowMs = w.core.clock.now().getTime()
    }
    // Saved a moment ago: Instagram renews only a token that is at least a day old.
    expect(await keys.renewDue()).toBe(0)
    w.clock.advance(DAY + 60_000)
    now()
    expect(await keys.renewDue()).toBe(1)
    const first = w.secrets.values.get(apiKeyKey(w.account.id)) as string
    expect(first).not.toBe(FAKE_IG_TOKEN)
    expect(w.logged()).toMatch(/The Instagram access token of Natal Mystic on Instagram was renewed; it lasts until/)
    expect(w.logged()).not.toContain(first)
    expect((await w.call('accounts.checkLogin', { accountId: w.account.id })).status).toBe('ready')
    // Not again for a week.
    w.clock.advance(6 * DAY)
    now()
    expect(await keys.renewDue()).toBe(0)
    w.clock.advance(2 * DAY)
    now()
    expect(await keys.renewDue()).toBe(1)
    const second = w.secrets.values.get(apiKeyKey(w.account.id)) as string
    expect(second).not.toBe(first)
    // A Mac that was off for longer than the token lasts: the account's page says it, the key stays.
    w.clock.advance(61 * DAY)
    now()
    expect(await keys.renewDue()).toBe(0)
    expect(w.secrets.values.get(apiKeyKey(w.account.id))).toBe(second)
    expect(w.logged()).toMatch(/could not be renewed: Instagram does not accept the access token/)
    // What is remembered of a key goes with its account.
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM api_key_times').get()).toEqual({ n: 1 })
  })

  it('checks that the token is of the profile that was connected, and reads its posts and comments before saying it can', async () => {
    const w = await connected()
    const caps = Object.fromEntries((await w.call('channels.assess', { channelId: w.channel.id })).capabilities.map((c) => [c.key, c]))
    expect(caps.read_posts).toMatchObject({ status: 'verified' })
    expect(caps.read_comments).toMatchObject({ status: 'needs_check' })
    expect(caps.publish_post?.detail).toMatch(/one picture, one video.*place for files.*JPEG copy of a PNG.*Go live/s)
    expect(w.channel).toMatchObject({ status: 'active', connectorId: 'instagram-api', reads: true })
    // The publishing addresses carry the id of the professional account, not the id inside the app.
    expect(w.instagram.calls.some((c) => c.path === `${IG_ACCOUNT_ID}/media`)).toBe(true)

    w.instagram.profile = { ...w.instagram.profile, username: 'somebodyelse' }
    const other = await w.call('channels.assess', { channelId: w.channel.id })
    expect(other.capabilities.find((c) => c.key === 'publish_post')).toMatchObject({ status: 'needs_user', detail: expect.stringMatching(/is the key of the profile @somebodyelse .+ use an Instagram account that works in the browser/) })
  })
})

describe('a channel connected with a browser login, moved to the API account (the owner, 2026-12-03)', () => {
  it('works through the API from then on, keeps its drafts, takes a first look again and posts nothing', async () => {
    const w = world()
    const browser = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Founder · Instagram' })
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: browser.id, target: PROFILE_URL })
    expect(channel.connectorId).toBe('universal')
    const now = w.core.clock.now().toISOString()
    const opp = newId()
    w.core.db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'standalone', 'draft', ?, ?, ?)").run(opp, channel.id, w.productId, channel.url, now, now)
    w.core.db.prepare("INSERT INTO drafts (id, opportunity_id, text, author, created_at) VALUES (?, ?, 'Hello.', 'ai', ?)").run(newId(), opp, now)
    w.core.db.prepare('UPDATE channels SET baseline_done_at = ? WHERE id = ?').run(now, channel.id)
    const api = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic on Instagram', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: api.id, key: FAKE_IG_TOKEN })

    const moved = await w.call('channels.setAccount', { channelId: channel.id, accountId: api.id })

    expect(moved).toMatchObject({ id: channel.id, accountId: api.id, connectorId: 'instagram-api', baselineDoneAt: null, status: 'setup' })
    expect(moved.capabilities.find((c) => c.key === 'read_posts')).toMatchObject({ status: 'verified' })
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM drafts d JOIN opportunities o ON o.id = d.opportunity_id WHERE o.channel_id = ?').get(channel.id)).toEqual({ n: 1 })
    expect(made(w)).toEqual([])
  })
})

describe('comments and numbers', () => {
  it('reads a comment under the account\'s post as an item to answer, answers it under the comment, and takes the account\'s own words as nobody to answer', async () => {
    const w = await connected()
    const post = w.instagram.ownerPosts('What does a natal chart show?')
    const first = w.instagram.comment(post.id, 'Does it need the exact birth time?', 'ann.lee')
    w.instagram.nowMs += 60_000
    const second = w.instagram.comment(post.id, 'Beautiful.', 'bo')
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const items = w.core.db.prepare('SELECT c.external_id AS comment, c.author FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE o.channel_id = ? ORDER BY c.external_id').all(w.channel.id)
    expect(items).toEqual([
      { comment: `ig:c:${first.id}`, author: '@ann.lee' },
      { comment: `ig:c:${second.id}`, author: '@bo' }
    ])

    const sent = await w.send({ kind: 'reply', parentExternalId: `ig:c:${first.id}`, text: 'An hour either way changes the houses.' })
    expect(sent).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(/^ig:c:\d+$/) })
    expect(made(w).at(-1)).toMatchObject({ path: `${first.id}/replies`, params: { message: 'An hour either way changes the houses.' } })
    // A comment of the account's own under its post goes to the post's comments.
    expect(await w.send({ kind: 'reply', parentExternalId: `ig:m:${post.id}`, text: 'Thank you all.' })).toMatchObject({ status: 'confirmed' })
    expect(made(w).at(-1)?.path).toBe(`${post.id}/comments`)

    // The conversation is kept in the order it was written, a reply under its comment.
    const thread = await w.connector.fetchThread(w.ctx, `ig:m:${post.id}`)
    expect(thread?.comments.map((c) => [c.author, c.parentExternalId])).toEqual([
      ['@ann.lee', `ig:m:${post.id}`],
      ['@natalmystic', `ig:c:${first.id}`],
      ['@bo', `ig:m:${post.id}`],
      ['@natalmystic', `ig:m:${post.id}`]
    ])
    await w.monitor.runChannel(w.channel.id)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(w.channel.id)).toEqual({ n: 2 })
  })

  it('does not ask for the comments of a post that has none, says when Instagram gave only its 50 newest, and refuses a reply to what it never read or one with a picture', async () => {
    const w = await connected()
    const quiet = w.instagram.ownerPosts('Quiet.')
    const busy = w.instagram.ownerPosts('Busy.')
    for (let i = 0; i < 55; i += 1) w.instagram.comment(busy.id, `Comment ${i}`, `user${i}`)
    const batch = await w.connector.fetchActivity(w.ctx, { limit: 10 })
    expect(w.instagram.calls.filter((c) => c.path === `${quiet.id}/comments`)).toHaveLength(0)
    expect(batch.discussions.find((d) => d.externalId === `ig:m:${busy.id}`)).toMatchObject({ incomplete: true })
    expect(batch.discussions.find((d) => d.externalId === `ig:m:${busy.id}`)?.comments).toHaveLength(50)
    expect(batch.discussions.find((d) => d.externalId === `ig:m:${quiet.id}`)).not.toHaveProperty('incomplete')

    expect(await w.send({ kind: 'reply', parentExternalId: 't1_abc', text: 'Hello.' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/was not read through the Instagram API/) })
    expect(await w.send({ kind: 'reply', parentExternalId: `ig:m:${quiet.id}`, text: 'Look.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/words only/) })
    expect(await w.connector.fetchThread(w.ctx, 'ig:m:1')).toBeNull()
  })

  it('finds a reply whose answer was lost under the comment it answered', async () => {
    const w = await connected()
    const post = w.instagram.ownerPosts('A post.')
    const comment = w.instagram.comment(post.id, 'A question?', 'ann')
    w.instagram.failNext = 'lost'
    const request = { kind: 'reply' as const, parentExternalId: `ig:c:${comment.id}`, text: 'An answer.' }
    expect(await w.send(request)).toMatchObject({ status: 'unknown' })
    const lost = { destination: w.channel.url, title: null, link: null, attachments: [], attemptedAt: w.core.clock.now().toISOString(), ...request }
    expect(await w.connector.findPublished(w.ctx, lost)).toMatchObject({ externalId: expect.stringMatching(/^ig:c:\d+$/) })
    expect(await w.connector.findPublished(w.ctx, { ...lost, text: 'Another answer.' })).toBeNull()
  })

  it('counts likes and comments from the post and views from its insights, gives no views when Instagram refuses them, and followers as the channel\'s number', async () => {
    const w = await connected()
    const sent = await w.send({ text: 'Full moon tonight.', attachments: [picture('moon.jpg')] })
    if (sent.status !== 'confirmed') throw new Error('not sent')
    const post = w.instagram.media[0]
    if (!post) throw new Error('no post')
    post.likes = 7
    post.views = 140
    w.instagram.comment(post.id, 'Beautiful.', 'ann')
    const asked = [{ externalId: sent.externalId, url: sent.url }, { externalId: 'ig:m:1', url: null }, { externalId: 'ig:c:5', url: null }, { externalId: 't3_x', url: null }]
    expect(await w.connector.readPostNumbers?.(w.ctx, asked)).toEqual({ [sent.externalId]: { likes: 7, comments: 1, views: 140 } })
    w.instagram.givesInsights = false
    expect(await w.connector.readPostNumbers?.(w.ctx, asked)).toEqual({ [sent.externalId]: { likes: 7, comments: 1, views: null } })
    expect(await w.call('results.posts', { channelId: w.channel.id })).toMatchObject({ readable: true, byAi: false })
    expect(await w.connector.fetchMetrics(w.ctx)).toEqual([{ key: 'followers', label: 'Followers', value: 340, available: true }])
  })

  it('reads an ended token as a sign-in problem of the account', async () => {
    const w = await connected()
    w.instagram.tokens.clear()
    await expect(w.connector.fetchActivity(w.ctx, { limit: 5 })).rejects.toMatchObject({ name: 'LoginRequiredError', message: expect.stringMatching(/does not accept the access token/) })
    expect((await w.call('accounts.checkLogin', { accountId: w.account.id })).status).not.toBe('ready')
  })
})

describe('hiding a comment (DEC-089)', () => {
  it('hides a comment or a reply under the account\'s post on the owner\'s press and shows it again; what Instagram says of a hidden comment is kept', async () => {
    const w = await connected()
    const post = w.instagram.ownerPosts('What does a natal chart show?')
    const top = w.instagram.comment(post.id, 'Buy followers at example.com', 'spam.bot')
    const under = w.instagram.comment(post.id, 'Me too.', 'bo', top.id)
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const item = (commentId: string): string => (w.core.db.prepare('SELECT o.id FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE c.external_id = ?').get(`ig:c:${commentId}`) as { id: string }).id

    expect(await w.call('opportunities.get', { id: item(top.id) })).toMatchObject({ commentHiding: 'alone', comment: { hidden: false } })
    expect(await w.call('opportunities.get', { id: item(under.id) })).toMatchObject({ commentHiding: 'alone' })

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: true })).toMatchObject({ comment: { hidden: true } })
    expect(w.instagram.calls.at(-1)).toEqual({ method: 'POST', path: top.id, params: { hide: true }, auth: 'bearer' })
    expect(top.hidden).toBe(true)

    w.instagram.failNext = { code: 10, message: '(#10) Application does not have permission for this action' }
    await expect(w.call('opportunities.hideComment', { id: item(under.id), hidden: true })).rejects.toThrow(/Instagram refused it: .*The comment is as it was on Instagram\./)
    expect(under.hidden).toBeUndefined()

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: false })).toMatchObject({ comment: { hidden: false } })
    expect(top.hidden).toBe(false)

    // Hidden on Instagram itself: the next reading of the account says so here.
    under.hidden = true
    await w.monitor.runChannel(w.channel.id)
    expect(await w.call('opportunities.get', { id: item(under.id) })).toMatchObject({ comment: { hidden: true } })
  })
})

describe('daily publishing limit on Instagram (DEC-096)', () => {
  it('reads the 24-hour publishing quota through channels.publishingQuota, and returns supported:false for browser channels', async () => {
    const w = await connected()
    w.instagram.quotaUsage = 14
    w.instagram.quotaTotal = 100
    const info = await w.call('channels.publishingQuota', { channelId: w.channel.id })
    expect(info).toEqual({
      supported: true,
      problem: null,
      quota: { used: 14, limit: 100, windowHours: 24, readAt: w.core.clock.now().toISOString() }
    })
    expect(w.instagram.calls.at(-1)).toMatchObject({ method: 'GET', path: `${IG_ACCOUNT_ID}/content_publishing_limit` })

    const browserAcc = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'IG Browser' })
    const browserCh = await w.call('channels.connect', { productId: w.productId, accountId: browserAcc.id, target: 'https://www.instagram.com/browserbrand/' })
    expect(await w.call('channels.publishingQuota', { channelId: browserCh.id })).toEqual({ supported: false, quota: null, problem: null })
  })
})
