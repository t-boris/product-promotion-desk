// The personal values of an account profile (DEC-019): one reader for what the owner types and for what the AI proposes, so both are
// held to the same rules. It returns the problem in words instead of throwing; the owner's screen shows it, the AI gets it back to repair.

import { ageOn } from '../../shared/profile'
import type { ProfileFields, ProfileGender, ProfileKind } from '../../shared/types'

export { ageOn }

export const MIN_AGE = 18
export const MAX_AGE = 80
const MAX_NAME = 40
const MAX_DISPLAY = 60
const MAX_PLACE = 80
const MAX_ABOUT = 500
const MAX_WEBSITE = 200
const MAX_PICTURE_IDEA = 300

export const GENDERS: ProfileGender[] = ['female', 'male', 'other']

type Read<T> = { ok: true; value: T } | { ok: false; error: string }

/** The fields that are plain text; the birth date and the gender have rules of their own. */
type TextValues = Record<Exclude<keyof ProfileFields, 'birthDate' | 'gender'>, string>

const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim()
const hasControl = (text: string): boolean => [...text].some((char) => char.charCodeAt(0) < 32 || (char.charCodeAt(0) >= 127 && char.charCodeAt(0) <= 159))
const PERSON_NAME = /^[\p{L}][\p{L}\p{M}' -]*$/u
const USERNAME = /^[A-Za-z0-9._-]{3,30}$/
const OFFICIAL_LOOK = /official|admin|moderator|verified/i
const STAFF_LOOK = /admin|moderator|verified/i

function text(source: Record<string, unknown>, key: keyof ProfileFields, max: number, label: string): Read<string> {
  const raw = source[key]
  if (raw === undefined || raw === null) return { ok: true, value: '' }
  if (typeof raw !== 'string') return { ok: false, error: `${label} must be text.` }
  const value = tidy(raw)
  if (hasControl(value)) return { ok: false, error: `${label} must not contain control characters.` }
  if ([...value].length > max) return { ok: false, error: `${label} is too long (limit ${max} characters).` }
  return { ok: true, value }
}

/** Reads every plain-text field, in the order of the form; the first one that breaks a rule stops the reading. */
function readTexts(source: Record<string, unknown>, kind: ProfileKind): Read<TextValues> {
  const specs: [keyof TextValues, number, string][] = [
    ['firstName', MAX_NAME, 'The first name'],
    ['lastName', MAX_NAME, 'The last name'],
    ['displayName', MAX_DISPLAY, kind === 'business' ? 'The brand name' : 'The display name'],
    ['username', 30, 'The user name'],
    ['place', MAX_PLACE, 'The place'],
    ['about', MAX_ABOUT, 'The about-text'],
    ['website', MAX_WEBSITE, 'The website'],
    ['pictureIdea', MAX_PICTURE_IDEA, 'The picture description'],
    ['coverIdea', MAX_PICTURE_IDEA, 'The cover description']
  ]
  const value: TextValues = { firstName: '', lastName: '', displayName: '', username: '', place: '', about: '', website: '', pictureIdea: '', coverIdea: '' }
  for (const [key, max, label] of specs) {
    const read = text(source, key, max, label)
    if (!read.ok) return read
    value[key] = read.value
  }
  return { ok: true, value }
}

const personNameProblem = (name: string, label: string): string | null =>
  name && !PERSON_NAME.test(name) ? `${label} may hold letters, spaces, hyphens and apostrophes only.` : null

/** A brand may call itself official; a person may not, and neither may look like the platform's staff. */
function usernameProblem(username: string, kind: ProfileKind): string | null {
  if (!username) return null
  if (!USERNAME.test(username)) return 'The user name is 3 to 30 characters: letters, digits, dot, dash and underscore.'
  if (kind === 'business') {
    return STAFF_LOOK.test(username) ? 'The user name must not imitate platform staff (no "admin", "moderator", "verified").' : null
  }
  return OFFICIAL_LOOK.test(username) ? 'The user name must not look official (no "official", "admin", "moderator", "verified").' : null
}

function isPlainWebAddress(address: string): boolean {
  try {
    const url = new URL(address)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

const websiteProblem = (website: string): string | null =>
  website && !isPlainWebAddress(website) ? 'The website must be a web address (http or https) without a login in it.' : null

/** The first rule the names or the website break, in words; null when they are fine. */
const textsProblem = (texts: TextValues, kind: ProfileKind): string | null =>
  personNameProblem(texts.firstName, 'The first name') ??
  personNameProblem(texts.lastName, 'The last name') ??
  usernameProblem(texts.username, kind) ??
  websiteProblem(texts.website)

function readBirthDate(source: Record<string, unknown>, now: Date): Read<string> {
  const birth = text(source, 'birthDate', 10, 'The birth date')
  if (!birth.ok || !birth.value) return birth
  const age = ageOn(birth.value, now)
  if (age === null) return { ok: false, error: 'The birth date must be a real date written YYYY-MM-DD.' }
  if (age < MIN_AGE) return { ok: false, error: `The person must be an adult (at least ${MIN_AGE}).` }
  if (age > MAX_AGE) return { ok: false, error: `The person must be at most ${MAX_AGE} years old.` }
  return birth
}

function readGender(raw: unknown): Read<ProfileGender> {
  const gender = raw === undefined || raw === null || raw === '' ? 'other' : raw
  if (typeof gender !== 'string' || !GENDERS.includes(gender as ProfileGender)) return { ok: false, error: 'The gender must be "female", "male" or "other".' }
  return { ok: true, value: gender as ProfileGender }
}

/** Reads the values of a profile. Empty values stay empty (a proposal may be incomplete); `missingIdentity` is for approving. */
export function readProfileFields(input: unknown, now: Date, kind: ProfileKind = 'personal'): Read<ProfileFields> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false, error: 'The profile must be an object.' }
  const source = input as Record<string, unknown>
  const texts = readTexts(source, kind)
  if (!texts.ok) return texts
  const problem = textsProblem(texts.value, kind)
  if (problem !== null) return { ok: false, error: problem }
  const birth = readBirthDate(source, now)
  if (!birth.ok) return birth
  const gender = readGender(source.gender)
  if (!gender.ok) return gender
  const { firstName, lastName, displayName, username, place, about, website, pictureIdea, coverIdea } = texts.value
  return {
    ok: true,
    value: {
      firstName,
      lastName,
      displayName,
      username,
      birthDate: birth.value,
      gender: gender.value,
      place,
      about,
      website,
      pictureIdea,
      ...(coverIdea ? { coverIdea } : {})
    }
  }
}

/** What is still missing for the profile to be approved. Empty when it is complete. */
export function missingIdentity(fields: ProfileFields, kind: ProfileKind = 'personal'): string[] {
  const missing: string[] = []
  if (kind === 'business') {
    if (!fields.displayName) missing.push('brand name')
    if (!fields.username) missing.push('user name')
    return missing
  }
  if (!fields.firstName) missing.push('first name')
  if (!fields.lastName) missing.push('last name')
  if (!fields.displayName) missing.push('display name')
  if (!fields.username) missing.push('user name')
  if (!fields.birthDate) missing.push('birth date')
  return missing
}
