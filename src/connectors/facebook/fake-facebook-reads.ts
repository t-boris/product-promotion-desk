// What the Graph API of the tests answers to a GET. Each part answers what is asked of its subject and gives null for the rest.
import type { HttpResponse } from '../../core/ports'
import type { FakeFacebook } from './fake-facebook'
import { aboutReel, listReels } from './fake-facebook-reels'
import { commentJson, no, ok, postJson, type FakeCall } from './fake-facebook-shapes'

export function answerRead(fake: FakeFacebook, call: FakeCall): HttpResponse {
  return (
    aboutPage(fake, call) ??
    aboutReel(fake, call) ??
    viewsOfPost(fake, call) ??
    commentsUnder(fake, call) ??
    postOrComment(fake, call.path) ??
    no(100, `Unsupported get request. Object with ID '${call.path}' does not exist`)
  )
}

const limitOf = (params: Record<string, string>): number => Number(params.limit ?? 25)

function aboutPage(fake: FakeFacebook, { path, params }: FakeCall): HttpResponse | null {
  const { id } = fake.page
  switch (path) {
    case 'me':
      return ok(pageJson(fake))
    case id:
      return ok({ id, followers_count: 321 })
    case `${id}/feed`:
      return ok({ data: fake.lookAtFeed().slice(0, limitOf(params)).map((p) => postJson(fake, p)) })
    case `${id}/scheduled_posts`:
      return ok({ data: fake.kept.slice(0, limitOf(params)).map((p) => postJson(fake, p)) })
    case 'pages/search':
      return foundPages(fake, params)
    case `${id}/video_reels`:
      return listReels(fake, limitOf(params))
    default:
      return null
  }
}

function pageJson({ page }: FakeFacebook): Record<string, unknown> {
  const link = page.link ?? `https://www.facebook.com/${page.username ?? page.id}`
  return { id: page.id, name: page.name, ...(page.username ? { username: page.username } : {}), link, category: 'Astrologist' }
}

function foundPages(fake: FakeFacebook, params: Record<string, string>): HttpResponse {
  if (fake.searchRefusal) return no(fake.searchRefusal.code, fake.searchRefusal.message)
  const words = (params.q ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const fields = (params.fields ?? 'id,name').split(',')
  const found = fake.places.filter((p) => words.some((word) => p.name.toLowerCase().includes(word)))
  return ok({ data: found.map((p) => Object.fromEntries(Object.entries(p).filter(([name]) => fields.includes(name)))) })
}

function viewsOfPost(fake: FakeFacebook, { path, params }: FakeCall): HttpResponse | null {
  const id = /^(\d+_\d+)\/insights$/.exec(path)?.[1]
  if (id === undefined) return null
  const seen = fake.posts.find((p) => p.id === id)
  if (!seen) return no(100, `Unsupported get request. Object with ID '${id}' does not exist`)
  if (!fake.givesViews) return no(200, '(#200) Requires the read_insights permission')
  if (params.metric !== 'post_media_view') return no(100, `(#100) The value must be a valid insights metric`)
  return ok({ data: [{ name: 'post_media_view', period: 'lifetime', values: [{ value: seen.views }], title: 'Views', description: 'Lifetime', id: `${seen.id}/insights/post_media_view/lifetime` }] })
}

function commentsUnder(fake: FakeFacebook, { path, params }: FakeCall): HttpResponse | null {
  const id = /^(\d+(?:_\d+)?)\/comments$/.exec(path)?.[1]
  if (id === undefined) return null
  const post = fake.posts.find((p) => p.id === id)
  if (!post && !fake.comments.some((c) => c.id === id)) return no(100, `Unsupported get request. Object with ID '${id}' does not exist`)
  const under = fake.comments.filter((c) => (post ? c.postId : c.parentId) === id)
  const ordered = params.order === 'reverse_chronological' ? [...under].reverse() : under
  const limit = limitOf(params)
  return ok({ data: ordered.slice(0, limit).map((c) => commentJson(fake, c)), ...(ordered.length > limit ? { paging: { next: 'https://graph.facebook.com/next' } } : {}) })
}

function postOrComment(fake: FakeFacebook, id: string): HttpResponse | null {
  const post = fake.posts.find((p) => p.id === id)
  if (post) return ok(postJson(fake, post))
  const comment = fake.comments.find((c) => c.id === id)
  return comment ? ok(commentJson(fake, comment)) : null
}
