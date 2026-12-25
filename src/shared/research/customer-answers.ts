// What customers told the owner in person (DEC-007 of marketing-assistant).

import type { Id, IsoTime } from '../types'
import type { Assumption } from './analysis'

/**
 * What a customer told the owner in person. It cannot be checked by a link, so it is a record of its own with its own count and is never
 * part of the public stories.
 */
export interface CustomerAnswer {
  id: Id
  studyId: Id
  /** Who answered, without personal data ("a mother, a party for 20 children"). */
  who: string
  /** YYYY-MM-DD */
  answeredOn: string
  text: string
  /** The assumption it relates to, in the words it had then; null when it relates to none. */
  assumption: Assumption | null
  createdAt: IsoTime
  updatedAt: IsoTime
}
export interface CustomerAnswerInput {
  id?: Id
  who: string
  answeredOn: string
  text: string
  assumptionId: Id | null
}
export const CUSTOMER_ANSWER_LIMITS = { who: 160, text: 1500 } as const
