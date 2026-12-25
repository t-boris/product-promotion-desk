import { afterEach, describe, expect, it } from 'vitest'
import { apiKeyKey } from '../../core/vault'
import { guideSteps } from '../../shared/connection-guide'
import { renderForPlatform, sendProblems } from '../../shared/post-format'
import { pageOf, parseExternalId } from './connector'
import { FAKE_PAGE_TOKEN, FAKE_USER_TOKEN, PAGE_ID } from './fake-facebook'
import { closeWorld, PAGE_URL, world, connected, picture } from './facebook-fixture'

afterEach(closeWorld)

describe('the address of a Page', () => {
  it('is the Page\'s own address, by name or by number, and nothing else on Facebook', () => {
    expect(pageOf('https://www.facebook.com/NatalMystic/')).toBe('natalmystic')
    expect(pageOf('facebook.com/natal.mystic')).toBe('natal.mystic')
    expect(pageOf('https://www.facebook.com/profile.php?id=100200300400')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/people/Natal-Mystic/100200300400/')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/p/Natal-Mystic-100200300400/')).toBe('100200300400')
    expect(pageOf('https://m.facebook.com/Natal-Mystic-100200300400')).toBe('100200300400')
    expect(pageOf('https://www.facebook.com/share/19h1CygGyN')).toBeNull()
    expect(pageOf('https://www.facebook.com/groups/astrologyclub')).toBeNull()
    expect(pageOf('https://www.facebook.com/natalmystic/posts/123')).toBeNull()
    expect(pageOf('https://www.instagram.com/natalmystic')).toBeNull()
    expect(parseExternalId('fb:100200300400_5001')).toBe('100200300400_5001')
    expect(parseExternalId('tg:-100:5')).toBeNull()
  })
})

describe('a Facebook account that works through a Page\'s access token (DEC-076)', () => {
  it('is offered for Facebook beside the browser account, with the steps that get the token; the Page connector is never chosen by an address alone', async () => {
    const w = world()
    const info = (await w.call('platforms.list', undefined as never)).find((p) => p.platform === 'facebook')
    expect(info).toMatchObject({ connectorId: 'universal', api: { accountKind: 'Page', keyLabel: 'Page access token' } })
    // A Page's token does not end: nothing is said about renewing it.
    expect(info?.api).not.toHaveProperty('renews')
    expect(w.core.connectors.resolve(PAGE_URL)?.id).toBe('universal')
    const steps = guideSteps(info, { kind: null, access: 'api' })
    expect(steps.length).toBe(9)
    expect(steps[0]?.url).toBe('https://www.facebook.com/pages/create')
    expect(steps.slice(1).filter((s) => s.url).every((s) => s.url?.startsWith('https://developers.facebook.com/') && s.link)).toBe(true)
    expect(steps.map((s) => s.text).join(' ')).toMatch(/no separate email or password.*pages_show_list.*pages_manage_posts.*me\/accounts.*business_management.*Go live/s)
    // business_management is asked for with the first token, before me/accounts lists the Pages: Facebook does not ask about Pages again.
    const token = steps.findIndex((s) => /“User Token”/.test(s.text))
    const list = steps.findIndex((s) => /type me\/accounts/.test(s.text))
    expect(steps[token]?.text).toMatch(/business_management/)
    expect(token).toBeGreaterThan(0)
    expect(token).toBeLessThan(list)
    // A browser account of Facebook keeps its browser and the steps of its kind.
    const browser = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'My profile', kind: 'profile' })
    expect(browser).toMatchObject({ access: 'browser', kind: 'profile' })
    expect(guideSteps(info, browser)[0]?.text).toMatch(/Sign in to Facebook/)
  })

  it('becomes ready under the Page\'s name when its token is saved; a person\'s token and an ended one are said in words, and no line holds the token', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Page', access: 'api' })
    expect(account).toMatchObject({ access: 'api', status: 'login_required' })
    await expect(w.call('vault.saveApiKey', { accountId: account.id, key: 'not a token' })).rejects.toMatchObject({ code: 'invalid_input' })
    const person = await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_USER_TOKEN })
    expect(person.status).not.toBe('ready')
    const ready = await w.call('vault.saveApiKey', { accountId: account.id, key: `  ${FAKE_PAGE_TOKEN} ` })
    expect(ready).toMatchObject({ status: 'ready', identity: 'Natal Mystic' })
    expect(w.secrets.values.get(apiKeyKey(account.id))).toBe(FAKE_PAGE_TOKEN)
    expect(JSON.stringify(ready)).not.toContain(FAKE_PAGE_TOKEN)

    w.facebook.token = 'EAAanotherTokenThatReplacedTheOldOne0123456789abcdefghijklmnopqrstuv'
    expect((await w.call('accounts.checkLogin', { accountId: account.id })).status).not.toBe('ready')
    const log = JSON.stringify(w.core.db.prepare('SELECT * FROM log_events').all())
    expect(log).not.toContain(FAKE_PAGE_TOKEN)
    expect(log).not.toContain(FAKE_USER_TOKEN)
    expect(log).toMatch(/not the token of a Page/)
  })

  it('checks that the token is of the Page that was connected, and reads its posts and comments before saying it can', async () => {
    const w = world()
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Page', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: account.id, key: FAKE_PAGE_TOKEN })
    await expect(w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.facebook.com/share/19h1CygGyN' })).rejects.toMatchObject({ code: 'platform_mismatch' })

    // Somebody else's public Page is refused when it is connected, with what does watch it; so is moving such a channel to this account.
    const refusal = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: 'https://www.facebook.com/someoneelse' }).catch((error: unknown) => error)
    expect(refusal).toMatchObject({ code: 'another_place' })
    expect((refusal as Error).message).toBe(
      'Page works with the key of the Page “Natal Mystic” (https://www.facebook.com/natalmystic), and a key reads and posts only on its own Page. https://www.facebook.com/someoneelse is another one. To watch a Page that is not yours, use a Facebook account that works in the browser; if it is yours, save its own key on the account\'s page.'
    )
    expect(w.core.repos.listChannels()).toHaveLength(0)
    const browser = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Me', access: 'browser' })
    const watched = await w.call('channels.connect', { productId: w.productId, accountId: browser.id, target: 'https://www.facebook.com/someoneelse' })
    expect(watched).toMatchObject({ connectorId: 'universal' })
    await expect(w.call('channels.setAccount', { channelId: watched.id, accountId: account.id })).rejects.toMatchObject({ code: 'another_place' })

    // A channel that was there before the key (or before the rule) is told the same at its check.
    const later = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Later', access: 'api' })
    const other = await w.call('channels.connect', { productId: w.productId, accountId: later.id, target: 'https://www.facebook.com/someoneelse' })
    await w.call('vault.saveApiKey', { accountId: later.id, key: FAKE_PAGE_TOKEN })
    const wrong = await w.call('channels.assess', { channelId: other.id })
    expect(wrong.capabilities.find((c) => c.key === 'publish_post')).toMatchObject({
      status: 'needs_user',
      detail: expect.stringMatching(/is the key of the Page “Natal Mystic” .+ this channel is https:\/\/www\.facebook\.com\/someoneelse\. To watch a Page that is not yours, use a Facebook account that works in the browser/)
    })

    const channel = await w.call('channels.connect', { productId: w.productId, accountId: account.id, target: `https://www.facebook.com/profile.php?id=${PAGE_ID}` })
    expect(channel).toMatchObject({ connectorId: 'facebook-page', target: `facebook.com/${PAGE_ID}`, reads: true, watchedInBrowser: false })
    const cap = async (key: string) => (await w.call('channels.assess', { channelId: channel.id })).capabilities.find((c) => c.key === key)
    expect(await cap('read_posts')).toMatchObject({ status: 'verified' })
    expect(await cap('read_comments')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/no post yet/) })
    w.facebook.ownerPosts('Hello.')
    expect(await cap('read_comments')).toMatchObject({ status: 'verified' })
    // A send is proven by a send, never by a check.
    expect(await cap('publish_post')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/Go live/) })
  })
})

describe('posting as the Page', () => {
  it('sends an approved post by itself at its time, confirmed with the post Facebook made, with no browser', async () => {
    const w = await connected()
    const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text: 'Mercury turns direct today.' } })
    await w.call('publications.schedule', { id: opportunity.id, at: new Date(w.core.clock.now().getTime() + 60_000).toISOString() })
    await w.call('opportunities.approve', { id: opportunity.id })
    w.clock.advance(2 * 60_000)
    expect(await w.sending.sendDuePublications()).toBe(1)
    const action = w.core.db.prepare('SELECT state, result_url AS url, result_external_id AS id FROM send_actions').get() as { state: string; url: string; id: string }
    expect(action).toMatchObject({ state: 'confirmed', url: expect.stringMatching(/^https:\/\/www\.facebook\.com\/natalmystic\/posts\/\d+$/), id: expect.stringMatching(new RegExp(`^fb:${PAGE_ID}_\\d+$`)) })
    expect(w.facebook.calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/feed`, params: { message: 'Mercury turns direct today.' }, files: [] }])
  })

  it('gives Facebook the link as the link of the post, one photo as a photo with the words, and several photos as one post', async () => {
    const w = await connected()
    expect(await w.send({ text: 'Read the guide.', link: 'https://natalmystic.com/guide' })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.at(-2)).toMatchObject({ path: `${PAGE_ID}/feed`, params: { message: 'Read the guide.\n\nhttps://natalmystic.com/guide', link: 'https://natalmystic.com/guide' } })

    expect(await w.send({ text: 'Chart of the day.', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'confirmed', externalId: expect.stringMatching(new RegExp(`^fb:${PAGE_ID}_`)) })
    expect(w.facebook.calls.at(-2)).toMatchObject({ path: `${PAGE_ID}/photos`, params: { caption: 'Chart of the day.' }, files: ['source:a.jpg'] })

    const before = w.facebook.posts.length
    expect(await w.send({ text: 'Three charts.', attachments: [picture('a.jpg'), picture('b.jpg'), picture('c.jpg')] })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.posts.length).toBe(before + 1)
    expect(w.facebook.posts[0]).toMatchObject({ message: 'Three charts.', photos: 3 })
    expect(w.facebook.calls.filter((c) => c.params.published === 'false')).toHaveLength(3)
  })

  it('sends one video with the post\'s words in one request, and takes the post Facebook makes of it from the Page\'s posts', async () => {
    const w = await connected()
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    // Facebook answers with the number of the video and shows the post only when it has processed it: here, at the third look.
    w.facebook.videoLooks = 2
    const asked = w.facebook.calls.length
    const sent = await w.send({ text: 'A reel.', attachments: [video] })
    const post = w.facebook.posts[0]
    expect(sent).toEqual({ status: 'confirmed', url: `https://www.facebook.com/natalmystic/posts/${post?.id.split('_')[1]}`, externalId: `fb:${post?.id}` })
    const calls = w.facebook.calls.slice(asked)
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'A reel.' }, files: ['source:a.mp4'] }])
    expect([...w.facebook.videos.values()]).toEqual(['a.mp4'])
    expect(calls.filter((c) => c.method === 'GET' && c.path === `${PAGE_ID}/feed`)).toHaveLength(3)
    // The number of the video is never taken for the number of the post.
    expect([...w.facebook.videos.keys()]).not.toContain(post?.id.split('_')[1])
  })

  it('sends the cover the owner chose beside the video as its picture, and no picture with a video that has no cover', async () => {
    const w = await connected()
    expect(await w.call('channels.sendWays', { channelId: w.channel.id })).toMatchObject({ api: true, videoCover: true })
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    let asked = w.facebook.calls.length
    expect(await w.send({ text: 'With a cover.', attachments: [video], videoCover: { atMs: 1_500, picture: picture('cover.jpg') } })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: `${PAGE_ID}/videos`, params: { description: 'With a cover.' }, files: ['source:a.mp4', 'thumb:cover.jpg'] }])

    asked = w.facebook.calls.length
    expect(await w.send({ text: 'Without one.', attachments: [video] })).toMatchObject({ status: 'confirmed' })
    expect(await w.send({ text: 'Taken away.', attachments: [video], videoCover: null })).toMatchObject({ status: 'confirmed' })
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'POST').map((c) => c.files)).toEqual([['source:a.mp4'], ['source:a.mp4']])
  })

  it('leaves a video whose post has not appeared in three minutes as not known, and finds it on the next look; a refusal of the video is a failure', async () => {
    const w = await connected()
    const video = { name: 'long.mp4', path: '/tmp/long.mp4', mime: 'video/mp4', sha256: 'x' }
    const request = { kind: 'post' as const, destination: w.channel.url, parentExternalId: null, title: null, text: 'A long reel.', link: null, attachments: [video], attemptedAt: w.core.clock.now().toISOString() }
    // Facebook shows the post at the 38th look: the send looks 36 times.
    w.facebook.videoLooks = 37
    const asked = w.facebook.calls.length
    const sent = await w.send(request)
    expect(sent).toMatchObject({ status: 'unknown', error: expect.stringMatching(/Facebook took the video, and the post is not on the Page yet/) })
    expect(w.facebook.calls.filter((c) => c.path === `${PAGE_ID}/videos`)).toHaveLength(1)
    expect(w.facebook.calls.slice(asked).filter((c) => c.method === 'GET' && c.path === `${PAGE_ID}/feed`)).toHaveLength(36)
    // Not found yet: nothing is concluded from that.
    expect(await w.connector.findPublished(w.ctx, request)).toBeNull()
    expect(await w.connector.findPublished(w.ctx, request)).toMatchObject({ externalId: `fb:${w.facebook.posts[0]?.id}` })

    w.facebook.failNext = { code: 100, message: '(#100) The video file is not supported' }
    const before = w.facebook.posts.length
    expect(await w.send({ text: 'Another.', attachments: [video] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Nothing was sent/) })
    w.facebook.failNext = 'lost'
    expect(await w.send({ text: 'A third.', attachments: [video] })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/not known whether it took the video/) })
    expect(w.facebook.posts.length).toBe(before + 1)
  })

  it('refuses a video with photos, two videos and an empty post before anything is asked of Facebook, and says the mix before the owner approves', async () => {
    const w = await connected()
    const asked = w.facebook.calls.length
    const video = { name: 'a.mp4', path: '/tmp/a.mp4', mime: 'video/mp4', sha256: 'x' }
    expect(await w.send({ text: 'A reel.', attachments: [video, picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/photos or one video, not both and not two videos/) })
    expect(await w.send({ text: 'A reel.', attachments: [video, { ...video, name: 'b.mp4' }] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/not two videos/) })
    expect(await w.send({ text: 'A reel.', attachments: [video], publishAt: new Date(w.core.clock.now().getTime() + 3_600_000).toISOString() })).toMatchObject({ status: 'failed', error: expect.stringMatching(/not given to Facebook's own schedule/) })
    expect(await w.send({ text: '  ' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/empty/) })
    expect(w.facebook.calls.length).toBe(asked)
    const rendered = { ...renderForPlatform({ title: null, text: 'A reel.', link: null, attachments: [] } as never, 'facebook'), attachments: [video] }
    // One video goes through the Page's API; a video beside a photo does not, and the preview says so.
    expect(sendProblems('facebook', rendered, { aiBrowser: false, api: true })).toEqual([])
    expect(sendProblems('facebook', { ...rendered, attachments: [video, picture('a.jpg')] }, { aiBrowser: false, api: true }).join(' ')).toMatch(/Facebook takes pictures or one video in a post through its API, not both/)
    expect(sendProblems('telegram', { ...rendered, attachments: [video] }, { aiBrowser: false, api: true }).join(' ')).not.toMatch(/video is not sent/)
    // A post with a video is not given to Facebook's own schedule; one without a video is.
    const request = { kind: 'post' as const, destination: w.channel.url, parentExternalId: null, title: null, text: 'A reel.', link: null, attachments: [video] }
    expect(w.connector.ownSchedule?.takes?.(request)).toBe(false)
    expect(w.connector.ownSchedule?.takes?.({ ...request, attachments: [picture('a.jpg')] })).toBe(true)
  })

  it('says a refusal as a failure, an error of Facebook\'s own side and a lost answer as unknown, and finds the lost post in the Page\'s feed', async () => {
    const w = await connected()
    const make = async (text: string) => {
      const { opportunity } = await w.call('publications.create', { channelId: w.channel.id, draft: { title: null, text } })
      await w.call('opportunities.approve', { id: opportunity.id })
      return opportunity.id
    }
    w.facebook.failNext = { code: 200, message: '(#200) The user hasn\'t authorized the application to perform this action' }
    expect(await w.sending.send(await make('First.'))).toMatchObject({ state: 'failed', error: expect.stringMatching(/no permission for this.*Nothing was sent/) })

    w.facebook.failNext = { status: 500, code: 2, message: 'An unexpected error has occurred. Please retry your request later.' }
    expect(await w.send({ text: 'Half.' })).toMatchObject({ status: 'unknown', error: expect.stringMatching(/error of its own/) })

    w.facebook.failNext = 'lost'
    const lostId = await make('Second.')
    expect(await w.sending.send(lostId)).toMatchObject({ state: 'unknown', error: expect.stringMatching(/did not answer/) })
    // Facebook did make the post: the re-check finds it among the Page's posts.
    expect(await w.sending.reconcile(lostId)).toMatchObject({ state: 'confirmed', resultExternalId: expect.stringMatching(/^fb:/) })

    // A photo that fails among several leaves nothing published, and that is a plain failure.
    const posts = w.facebook.posts.length
    w.facebook.failNext = { code: 100, message: '(#100) Invalid image' }
    expect(await w.send({ text: 'Two.', attachments: [picture('a.jpg'), picture('b.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/Nothing was published/) })
    expect(w.facebook.posts.length).toBe(posts)
  })
})

describe('comments, replies and numbers', () => {
  it('reads a comment under the Page\'s post as an item to answer, and the Page\'s own words as nobody to answer', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const comment = w.facebook.comment(post.id, 'Does it need the exact birth time?', 'Ann Lee')
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const items = w.core.db.prepare('SELECT c.external_id AS comment, c.author, c.body FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE o.channel_id = ?').all(w.channel.id)
    expect(items).toEqual([{ comment: `fb:${comment.id}`, author: 'Ann Lee', body: 'Does it need the exact birth time?' }])
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(w.channel.id)).toEqual({ n: 1 })

    const sent = await w.send({ kind: 'reply', parentExternalId: `fb:${comment.id}`, text: 'An hour either way changes the houses.' })
    expect(sent).toMatchObject({ status: 'confirmed', url: expect.stringContaining('comment_id=') })
    expect(w.facebook.calls.at(-2)).toMatchObject({ method: 'POST', path: `${comment.id}/comments`, params: { message: 'An hour either way changes the houses.' } })
    const thread = await w.connector.fetchThread(w.ctx, `fb:${post.id}`)
    expect(thread?.comments.map((c) => [c.author, c.parentExternalId])).toEqual([
      ['Ann Lee', `fb:${post.id}`],
      ['Natal Mystic', `fb:${comment.id}`]
    ])
    // The Page's own answer makes no item at the next reading.
    await w.monitor.runChannel(w.channel.id)
    expect(w.core.db.prepare('SELECT COUNT(*) AS n FROM opportunities WHERE channel_id = ?').get(w.channel.id)).toEqual({ n: 1 })
  })

  it('names nobody when Facebook leaves the commenter out, says a long thread is not whole, and refuses a reply to what it never read', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('Chart of the day.')
    w.facebook.namesAuthors = false
    for (let i = 0; i < 101; i++) w.facebook.comment(post.id, `Comment ${i}`, 'Bo')
    const thread = await w.connector.fetchThread(w.ctx, `fb:${post.id}`)
    expect(thread).toMatchObject({ incomplete: true, author: 'Natal Mystic' })
    expect(thread?.comments).toHaveLength(100)
    expect(thread?.comments[0]?.author).toBe('Somebody on Facebook')
    expect(await w.connector.fetchThread(w.ctx, 'fb:100200300400_1')).toBeNull()
    expect(await w.send({ kind: 'reply', parentExternalId: 't1_abc', text: 'Hi' })).toMatchObject({ status: 'failed', error: expect.stringMatching(/was not read through the Page/) })
    expect(await w.send({ kind: 'reply', parentExternalId: `fb:${post.id}`, text: 'Hi', attachments: [picture('a.jpg')] })).toMatchObject({ status: 'failed', error: expect.stringMatching(/words only/) })
  })

  it('counts reactions, comments and views under a post through the Results reading, and followers as the channel\'s number', async () => {
    const w = await connected()
    const sent = await w.send({ text: 'Full moon tonight.' })
    if (sent.status !== 'confirmed') throw new Error('not sent')
    const graphId = sent.externalId.slice(3)
    w.facebook.react(graphId, 7)
    const first = w.facebook.comment(graphId, 'Beautiful.', 'Ann')
    w.facebook.comment(graphId, 'Agreed.', 'Bo', first.id)
    w.facebook.seen(graphId, 140)
    const asked = [{ externalId: sent.externalId, url: sent.url }, { externalId: 'fb:100200300400_1', url: null }, { externalId: 't3_x', url: null }]
    expect(await w.connector.readPostNumbers?.(w.ctx, asked)).toEqual({ [sent.externalId]: { likes: 7, comments: 2, views: 140 } })
    expect(w.facebook.calls.find((c) => c.path.endsWith('/insights'))?.params).toEqual({ metric: 'post_media_view' })
    expect(await w.call('results.posts', { channelId: w.channel.id })).toMatchObject({ readable: true, byAi: false })
    expect(await w.connector.fetchMetrics(w.ctx)).toEqual([{ key: 'followers', label: 'Followers', value: 321, available: true }])
  })

  it('reads reactions and comments all the same when Facebook does not give views, and asks for views once in a reading', async () => {
    const w = await connected()
    const one = await w.send({ text: 'One.' })
    const two = await w.send({ text: 'Two.' })
    if (one.status !== 'confirmed' || two.status !== 'confirmed') throw new Error('not sent')
    w.facebook.react(two.externalId.slice(3), 3)
    w.facebook.givesViews = false
    w.facebook.calls.length = 0
    expect(await w.connector.readPostNumbers?.(w.ctx, [{ externalId: one.externalId, url: one.url }, { externalId: two.externalId, url: two.url }])).toEqual({
      [one.externalId]: { likes: 0, comments: 0, views: null },
      [two.externalId]: { likes: 3, comments: 0, views: null }
    })
    expect(w.facebook.calls.filter((c) => c.path.endsWith('/insights'))).toHaveLength(1)
  })
})

describe('hiding a comment on a Facebook Page (DEC-096)', () => {
  it('hides a comment or reply on the owner\'s press, shows it again, refuses errors cleanly, and syncs hidden state from Facebook', async () => {
    const w = await connected()
    const post = w.facebook.ownerPosts('What does a natal chart show?')
    const top = w.facebook.comment(post.id, 'Buy followers at example.com', 'Spam Bot')
    const reply = w.facebook.comment(post.id, 'Me too.', 'Bo', top.id)
    expect((await w.monitor.runChannel(w.channel.id)).status).toBe('ok')
    const item = (commentId: string): string =>
      (w.core.db.prepare('SELECT o.id FROM opportunities o JOIN comments c ON c.id = o.comment_id WHERE c.external_id = ?').get(`fb:${commentId}`) as { id: string }).id

    expect(await w.call('opportunities.get', { id: item(top.id) })).toMatchObject({ commentHiding: 'alone', comment: { hidden: false } })
    expect(await w.call('opportunities.get', { id: item(reply.id) })).toMatchObject({ commentHiding: 'alone' })

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: true })).toMatchObject({ comment: { hidden: true } })
    expect(w.facebook.calls.at(-1)).toMatchObject({ method: 'POST', path: top.id, params: { is_hidden: 'true' } })
    expect(top.hidden).toBe(true)

    w.facebook.failNext = { code: 200, message: '(#200) Requires pages_manage_engagement' }
    await expect(w.call('opportunities.hideComment', { id: item(reply.id), hidden: true })).rejects.toThrow(/permission.*The comment is as it was on Facebook\./)
    expect(reply.hidden).toBeUndefined()

    expect(await w.call('opportunities.hideComment', { id: item(top.id), hidden: false })).toMatchObject({ comment: { hidden: false } })
    expect(w.facebook.calls.at(-1)).toMatchObject({ method: 'POST', path: top.id, params: { is_hidden: 'false' } })
    expect(top.hidden).toBe(false)

    // Hidden directly on Facebook: the next reading syncs it here.
    reply.hidden = true
    await w.monitor.runChannel(w.channel.id)
    expect(await w.call('opportunities.get', { id: item(reply.id) })).toMatchObject({ comment: { hidden: true } })
  })
})
