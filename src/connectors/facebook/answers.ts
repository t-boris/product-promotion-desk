// What Facebook's answers mean to this application: the ids of its posts and comments, its times, the fields it is asked for, and its refusals in words.
import type { GraphAnswer } from './api'

/** How many posts of the Page one reading looks at, and how many comments of each. */
export const FEED_LIMIT = 25
export const COMMENTS_LIMIT = 100
export const PAGE_FIELDS = 'id,name,username,link,category'
export const POST_FIELDS = 'id,message,created_time,permalink_url,from{id,name}'
export const COMMENT_FIELDS = 'id,message,created_time,permalink_url,from{id,name},parent{id},is_hidden'
/** The Graph's own codes for "the token is not accepted" and for "try again, it is on our side". */
export const TOKEN_REFUSED = 190
export const ON_THEIR_SIDE = [1, 2]
export const WAIT = [4, 17, 32, 613]

/** A post's or a comment's id as the application stores it. The Graph tells the two apart by itself. */
export const externalIdOf = (graphId: string): string => `fb:${graphId}`

export function parseExternalId(id: string | null): string | null {
  return /^fb:(\d+(?:_\d+)*)$/.exec(id ?? '')?.[1] ?? null
}

/** The Graph writes a time as "2026-12-01T10:00:00+0000". */
export function iso(time: string | undefined): string | null {
  if (!time) return null
  const ms = Date.parse(time.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

export type Refusal = Extract<GraphAnswer<unknown>, { ok: false }>

/** What Facebook refused, in words. */
export function refusal(answer: Refusal): string {
  if (answer.code === TOKEN_REFUSED) return 'Facebook does not accept the Page access token: it ended or was withdrawn. Make a new one (the steps on the account\'s page) and save it there.'
  if (WAIT.includes(answer.code)) return `Facebook asks to wait before the next request (${answer.message}).`
  if (answer.code === 10 || (answer.code >= 200 && answer.code <= 299)) return `Facebook says the token has no permission for this (${answer.message}). Add the permission in your app and make the token again.`
  return `Facebook refused it: ${answer.message}`
}

/** A refusal while reading. The name of a refused token makes the monitor read it as a sign-in problem of the account, which it is. */
export function unreadable(answer: Refusal): Error {
  const error = new Error(refusal(answer))
  return answer.code === TOKEN_REFUSED ? Object.assign(error, { name: 'LoginRequiredError' }) : error
}
