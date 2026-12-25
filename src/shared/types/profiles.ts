// Profiles: the people and brands whose logins the accounts are (DEC-019).

import type { AccountRole } from './accounts'
import type { Id, IsoTime } from './basics'

export type ProfileKind = 'personal' | 'business'
export type ProfileGender = 'female' | 'male' | 'other'
export type ProfileStatus = 'proposed' | 'approved'

/** The personal values of a profile: what the owner edits and approves, and what every mission takes from the account instead of making things up. */
export interface ProfileFields {
  firstName: string
  lastName: string
  /** The name shown on the platform. */
  displayName: string
  username: string
  /** YYYY-MM-DD; the person is an adult. */
  birthDate: string
  gender: ProfileGender
  /** City and country, in words. */
  place: string
  /** The text "about me" / bio. */
  about: string
  /** An address shown on the profile, or empty. */
  website: string
  /** What the picture shows and how it looks, as one description; the picture is made from it. */
  pictureIdea: string
  /** What the wide Page cover banner shows and how it looks; optional (used for Facebook/LinkedIn Pages). */
  coverIdea?: string
}

/**
 * A profile (DEC-019): a person the owner makes up once, for a PURPOSE, and proposed by the AI. Accounts are the logins of a profile on platforms:
 * one profile has many accounts (one per platform), and a platform can have many profiles. `strategy` is the AI's reading of the purpose (the
 * audience, why this person fits); `reasons` says why for each choice, so the owner can overrule it.
 */
export interface Profile extends ProfileFields {
  id: Id
  /** Whether this profile is an individual human ('personal') or an official product/brand identity ('business'). */
  kind: ProfileKind
  /** The owner's own name for it ("Mara, Natal Mystic" or "Natal Mystic"). */
  label: string
  /** The product the person speaks for, if any: its passport feeds the proposal. */
  productId: Id | null
  /** Who this person speaks as: the same voice on every platform. Accounts of the profile use it. */
  role: AccountRole | null
  /** The platforms the person is meant for (platform keys): the strategy covers all of them. */
  platforms: string[]
  purpose: string
  strategy: string
  reasons: Partial<Record<keyof ProfileFields, string>>
  /** A picture exists for this profile (made by the AI or chosen by the owner). */
  hasPicture: boolean
  /** A wide cover banner exists for this profile (made by the AI or chosen by the owner). */
  hasCover: boolean
  status: ProfileStatus
  createdAt: IsoTime
  updatedAt: IsoTime
}
