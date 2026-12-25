// What the Instagram of the tests answers to a GET. Each part answers what is asked of its subject and gives null for the rest.
import type { HttpResponse } from '../../core/ports'
import type { FakeInstagram } from './fake-instagram'
import { commentJson, FAKE_TOKEN_LIFE_MS, findComment, mediaJson, ok, onlyFields, refused, type FakeCall, type FakeMedia } from './fake-instagram-shapes'

export function answerRead(fake: FakeInstagram, call: FakeCall): HttpResponse {
  if (call.path === 'refresh_access_token') return renewedToken(fake, call)
  if (!call.versioned) return refused(400, 100, 'Unsupported get request')
  return (
    aboutToken(fake, call) ??
    (fake.host === 'graph.facebook.com' ? aboutFacebook(fake, call) : null) ??
    aboutAccount(fake, call) ??
    aboutContainer(fake, call) ??
    aboutPost(fake, call) ??
    aboutComment(fake, call) ??
    refused(400, 100, `Unsupported get request. Object with ID '${call.first}' does not exist`)
  )
}

function renewedToken(fake: FakeInstagram, call: FakeCall): HttpResponse {
  if (fake.host !== 'graph.instagram.com' || call.versioned || call.query.grant_type !== 'ig_refresh_token') return refused(400, 100, 'Unsupported request')
  return ok({ access_token: fake.mintToken(), token_type: 'bearer', expires_in: FAKE_TOKEN_LIFE_MS / 1000 })
}

function aboutToken(fake: FakeInstagram, { path, fields }: FakeCall): HttpResponse | null {
  if (path !== 'me') return null
  if (fake.host === 'graph.facebook.com' && fields.includes('username')) {
    return refused(400, 12, '(#12) cannot_access_user_username_field is not available')
  }
  const said = onlyFields(fake.profile, fields)
  return ok(fake.profileInList ? { data: [said] } : said)
}

/** What only graph.facebook.com answers: the accounts of a Unified Login token, and Pages Search. */
function aboutFacebook(fake: FakeInstagram, { first, second, query, fields }: FakeCall): HttpResponse | null {
  if (first === 'me' && second === 'assigned_instagram_accounts') return assignedAccounts(fake, fields)
  if (first === 'pages' && second === 'search') return foundPages(fake, query.q ?? '', fields)
  if (first === 'me' && second === 'accounts') {
    return ok({ data: fake.pageLinkedAccounts.map((item, idx) => ({ id: `page-${idx + 1}`, instagram_business_account: item })) })
  }
  return null
}

function assignedAccounts(fake: FakeInstagram, fields: string[]): HttpResponse {
  if (fake.assignedEndpointError) return refused(400, fake.assignedEndpointError.code, fake.assignedEndpointError.message)
  const { user_id: id, username, name, followers_count } = fake.profile
  const list = fake.assignedAccounts ?? [{ id, username, name, followers_count }]
  return ok({ data: list.map((item) => onlyFields(item, fields)) })
}

function foundPages(fake: FakeInstagram, asked: string, fields: string[]): HttpResponse {
  if (fake.searchRefusal) return refused(400, fake.searchRefusal.code, fake.searchRefusal.message)
  const words = asked.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const found = fake.places.filter((p) => words.some((word) => p.name.toLowerCase().includes(word)))
  return ok({ data: found.map((p) => onlyFields(p, fields)) })
}

function aboutAccount(fake: FakeInstagram, { first, second, fields }: FakeCall): HttpResponse | null {
  if (!fake.isAccount(first)) return null
  const listed = (posts: FakeMedia[]): Record<string, unknown>[] => posts.map((m) => mediaJson(fake.profile.username, m, fields))
  if (second === 'media') return ok({ data: listed(fake.media.filter((m) => !m.story)), paging: { cursors: { before: 'b', after: 'a' } } })
  if (second === 'stories') return ok({ data: listed(fake.media.filter((m) => m.story)) })
  return second === 'content_publishing_limit' ? publishingLimit(fake) : null
}

function publishingLimit(fake: FakeInstagram): HttpResponse {
  const config = { quota_total: fake.quotaTotal, quota_duration: 86_400 }
  return ok({ data: [{ quota_usage: fake.quotaUsage, config }] })
}

function aboutContainer(fake: FakeInstagram, { first, second }: FakeCall): HttpResponse | null {
  const container = fake.containers.find((c) => c.id === first)
  if (!container || second !== undefined) return null
  const state = fake.containerStates.shift() ?? container.status
  const words = state === 'ERROR' ? 'Error: the aspect ratio of the picture is not supported' : state === 'IN_PROGRESS' ? fake.containerMessage : null
  return ok({ id: container.id, status_code: state, ...(words ? { status: words } : {}) })
}

function aboutPost(fake: FakeInstagram, { first, second, query, fields }: FakeCall): HttpResponse | null {
  const item = fake.media.find((m) => m.id === first)
  if (!item) return null
  const { username } = fake.profile
  if (second === undefined) return ok(mediaJson(username, item, fields))
  if (second === 'comments') {
    const withReplies = (query.fields ?? '').includes('replies{')
    return ok({ data: item.comments.slice(0, 50).map((c) => commentJson(username, c, null, withReplies)) })
  }
  return second === 'insights' ? insightsOf(fake, item, query.metric) : null
}

function insightsOf(fake: FakeInstagram, item: FakeMedia, metric: string | undefined): HttpResponse {
  if (!fake.givesInsights) return refused(400, 10, '(#10) Application does not have permission for this action')
  // Instagram gives an empty list in place of a zero.
  if (metric !== 'views' || item.views <= 0) return ok({ data: [] })
  const views = { name: 'views', period: 'lifetime', values: [{ value: item.views }], id: `${item.id}/insights/views/lifetime` }
  return ok({ data: [views] })
}

function aboutComment(fake: FakeInstagram, { first, second }: FakeCall): HttpResponse | null {
  const found = findComment(fake.media, first)
  if (!found || second !== 'replies') return null
  return ok({ data: found.top.replies.map((r) => commentJson(fake.profile.username, r, found.top.id, false)) })
}
