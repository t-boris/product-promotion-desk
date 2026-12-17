// The place of a post sent through Meta's APIs (feature default-location-on-published-posts-miami-fl, DEC-004): the Instagram and Facebook connectors
// both put the id of a place's Facebook Page on a post, find it through Pages Search, and say what became of it on the outcome. What they share is
// here; how each sends it (`place` on a Page post, `location_id` on an Instagram container) stays in its own connector.

import type { LocationOutcome } from '../shared/post-location'
import { samePlace } from '../shared/post-location'
import type { PublishOutcome, PublishRequest } from '../core/ports'

/** What Pages Search is asked of each Page it finds: a place must be a Page with a location (DEC-004). */
export const PLACE_FIELDS = 'id,name,location'
const NO_PLACE_ID = 'no Facebook place is known for it.'

/** A Page as Pages Search gives it (`GET pages/search?fields=id,name,location`); a place is one with a location. */
export interface FoundPlace {
  id: string
  name?: string
  location?: { city?: string; state?: string; country?: string; latitude?: number; longitude?: number }
}

/** The place a post goes out with: the id of the place's Facebook Page that is sent, or why none is sent. */
export type PlacePlan = { place: string; id: string } | { place: string; id: null; reason: string }

/** The place of a post, never of a reply; null when it has none to put. `instead`: why this form of post takes no place at all. */
export function placePlan(request: PublishRequest, instead?: string): PlacePlan | null {
  const location = request.kind === 'post' ? request.location : null
  if (!location) return null
  if (instead) return { place: location.name, id: null, reason: instead }
  return location.facebookId ? { place: location.name, id: location.facebookId } : { place: location.name, id: null, reason: location.missing ?? NO_PLACE_ID }
}

/** What the outcome says of a place as it was sent: on the post when its id went with the request, otherwise why not. */
export const asSent = (plan: PlacePlan | null): LocationOutcome | undefined =>
  plan === null ? undefined : plan.id === null ? { attached: false, place: plan.place, reason: plan.reason } : { attached: true, place: plan.place }

/** The outcome with what became of the post's place. A failure says nothing of it: nothing went out. */
export function located(outcome: PublishOutcome, location: LocationOutcome | undefined): PublishOutcome {
  return location && outcome.status !== 'failed' ? { ...outcome, location } : outcome
}

/** The place Pages Search found for a name: the same place by its name (never a likeness), and a Page that has the coordinates a place needs. */
export const placeNamed = <T extends FoundPlace>(found: T[], name: string): T | undefined =>
  found.find((page) => typeof page.name === 'string' && samePlace(page.name, name) && typeof page.location?.latitude === 'number' && typeof page.location?.longitude === 'number')

/** Words that end as a sentence: Meta's own messages sometimes have no full stop. */
export const sentence = (text: string): string => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)
