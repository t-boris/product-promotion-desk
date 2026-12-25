// What every send to a Page shares: the post on its way, the request that publishes with the post's place, and what an answer that is lost or
// that refuses says of the send. "Not known" is said whenever Facebook may have acted (DEC-001).
import type { LocationOutcome } from '../../shared/post-location'
import { HttpNoAnswerError } from '../../core/net/http'
import type { ConnectorContext, HttpFile, PublishedRef, PublishOutcome, PublishRequest } from '../../core/ports'
import { asSent, sentence, type PlacePlan } from '../place'
import { ON_THEIR_SIDE, refusal, TOKEN_REFUSED, WAIT, type Refusal } from './answers'
import type { GraphAnswer, GraphApi, GraphPage } from './api'

/** A post on its way to a Page. */
export interface Outgoing {
  ctx: ConnectorContext
  api: GraphApi
  page: GraphPage
  request: PublishRequest
  /** The post's text with its link, as it is sent. */
  words: string
  /** Looks on Facebook for what an attempt made. */
  find(attempt: PublishRequest): Promise<PublishedRef | null>
}

export const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

export const asFile = (file: { path: string; name: string; mime: string }): HttpFile => ({ path: file.path, name: file.name, mime: file.mime })

/** No answer came to a request that may have been carried out. `doubt`: what is not known, after "whether". */
export const noAnswer = (lost: string, doubt: string): PublishOutcome => ({ status: 'unknown', error: `Facebook did not answer (${lost}), so it is not known whether ${doubt}.` })

/** A refusal of a request that publishes: an error of Facebook's own side may follow a made post, any other made nothing. */
export function notAccepted(answer: Refusal, doubt: string): PublishOutcome {
  if (answer.status >= 500 || ON_THEIR_SIDE.includes(answer.code)) return { status: 'unknown', error: `Facebook answered with an error of its own (${answer.message}), so it is not known whether ${doubt}.` }
  return failed(`${refusal(answer)} Nothing was sent.`)
}

/**
 * A refusal the place may have caused: an error answer that made nothing. Not one that would refuse anything (the token, a request to wait), and
 * not one that may follow a made post (an error of Facebook's own side).
 */
const mayBeThePlace = (answer: Refusal): boolean => answer.status < 500 && !ON_THEIR_SIDE.includes(answer.code) && answer.code !== TOKEN_REFUSED && !WAIT.includes(answer.code)

/** What came back from the request that publishes: Facebook's answer, or none at all, and then nobody knows whether Facebook acted. */
export type Sent<T> = { answer: GraphAnswer<T> } | { lost: string }

/**
 * The request that publishes, with the post's place when its id is known (`place`, DEC-004). Refused with the place, the same request goes once
 * more without it, and the place is said not attached in Facebook's words (DEC-001): a post is never held back by its place. Nothing is sent again
 * after an answer that may follow a made post.
 */
export async function withPlace<T>(send: (place: Record<string, string>) => Promise<GraphAnswer<T>>, plan: PlacePlan | null): Promise<{ sent: Sent<T>; location: LocationOutcome | undefined }> {
  const once = async (place: Record<string, string>): Promise<Sent<T>> => {
    try {
      return { answer: await send(place) }
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return { lost: error.message }
      throw error
    }
  }
  if (plan === null || plan.id === null) return { sent: await once({}), location: asSent(plan) }
  const first = await once({ place: plan.id })
  if ('lost' in first || first.answer.ok || !mayBeThePlace(first.answer)) return { sent: first, location: asSent(plan) }
  return { sent: await once({}), location: { attached: false, place: plan.place, reason: `Facebook refused the post with this place: ${sentence(first.answer.message)}` } }
}
