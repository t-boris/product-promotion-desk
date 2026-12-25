// AI help: the whole profile of an account as a strategy for a purpose (DEC-019). A proposal only: the owner edits and approves it.

import type { AccountRole, PassportSection, ProfileFields, ProfileKind } from '../../shared/types'
import type { AiEngine, AiRunOptions, AiTask } from '../ports'
import { appLanguageRule, askWithRepair, fence, isRecord, oneLine, plainText, productBlock, unsafe, type Parsed } from '../assist/kit'
import { normalizeForCompare } from '../passports/text'
import { NEUTRAL_THIRD_PARTY, unsupportedCredential } from './ai-help-rules'
import { MAX_AGE, MIN_AGE, missingIdentity, readProfileFields } from './profile-fields'

export interface ProfileProposeInput {
  /** Whether this profile is an individual human ('personal', default) or an official product/brand identity ('business'). */
  kind?: ProfileKind
  /** Optional profile label given by the owner (e.g. "Boris Tsekinovsky" or "Natal Mystic"). */
  label?: string
  /** Optional existing display/full name already entered by the owner. */
  existingName?: string
  /** What the account is for, in the owner's words; may be empty, then the AI states the purpose itself from the product and the role. */
  purpose: string
  product: { name: string; websiteUrl: string | null; description: string | null } | null
  claims: { section: PassportSection; text: string }[]
  /** The platforms the person is meant for; empty means any platform. */
  platforms: { platform: string; label: string }[]
  role: AccountRole | null
  /** The other profiles the owner has: a new one must be a different person. */
  others: { displayName: string; gender: string; birthYear: string; place: string; about: string }[]
  /** The accounts this person already has: they exist, the person must fit them. `identity` is the name the account shows on its platform, when known. */
  accounts: { platform: string; label: string; identity: string | null; email: string | null }[]
  /** Today, YYYY-MM-DD: ages are counted from it. */
  today: string
  /** What the run is about (the profile id), so the progress panel shows it where it was started. */
  subject?: string
}

export interface ProfileProposal {
  purpose: string
  strategy: string
  fields: ProfileFields
  reasons: Partial<Record<keyof ProfileFields, string>>
}

const MAX_STRATEGY = 700
const MAX_PURPOSE = 300
const MAX_REASON_TEXT = 220
const PERSONA_TIMEOUT_MS = 180_000
/** A note in a value that is typed onto a platform as it is ("Madison, Wisconsin — fictional setting"). */
const TYPED_NOTE = /\b(fictional|fictitious|persona|invented|made[- ]up|pseudonym|placeholder|ai[- ]generated)\b|[|—–]/i

const PROFILE_PROPOSE_SYSTEM = [
  'You are the strategist of a product owner who runs honest, product-connected logins on online platforms.',
  'The owner will read your proposal and decide; you only propose.',
  'You cannot browse, run code or use tools. Do not ask questions.',
  'Reply with a single JSON object and nothing else.'
].join(' ')

const REASON_KEYS: (keyof ProfileFields)[] = ['firstName', 'lastName', 'displayName', 'username', 'birthDate', 'gender', 'place', 'about', 'website', 'pictureIdea']

const BUSINESS_REASON_KEYS: (keyof ProfileFields)[] = ['displayName', 'username', 'place', 'about', 'website', 'pictureIdea']

function profilePurposeBlock(input: ProfileProposeInput): string {
  const isBusiness = input.kind === 'business'
  const subjectNoun = isBusiness ? 'brand profile' : 'person'
  const existing = input.accounts.slice(0, 12).map((a) => `- ${oneLine(a.platform, 40)}: called "${oneLine(a.label, 60)}" by the owner${a.identity ? `; shows the name/user name "${oneLine(a.identity, 60)}"` : ''}${a.email ? `; e-mail address ${oneLine(a.email, 80)}` : ''}`)
  const others = input.others.slice(0, 12).map((o) => `- ${oneLine(o.displayName, 60)}; ${o.gender}; born ${o.birthYear || '?'}; ${oneLine(o.place, 60)}; ${oneLine(o.about, 120)}`)
  return [
    input.product ? productBlock(input.product, input.claims) : fence('product_data', 'The profile is not tied to a product yet.'),
    '',
    `Platforms the ${subjectNoun} is meant for: ${input.platforms.length > 0 ? input.platforms.map((p) => oneLine(p.label, 40)).join(', ') : 'not chosen: think of the platforms where this purpose is served best'}`,
    `Role (the voice of the ${subjectNoun}): ${input.role ? `${oneLine(input.role.name, 60)}: ${oneLine(input.role.voice, 280)}` : 'none chosen'}`,
    `What the owner says this ${subjectNoun} is for: ${input.purpose ? oneLine(input.purpose, 400) : '(not said: state it yourself from the product, the platforms and the role)'}`,
    `Today: ${input.today}`,
    '',
    `Accounts this ${subjectNoun} ALREADY has (they exist and are used as they are; the ${subjectNoun} must fit them):`,
    existing.length > 0 ? existing.join('\n') : '(none)',
    '',
    `Profiles that already exist (the new ${subjectNoun} must clearly differ from every one of them):`,
    others.length > 0 ? others.join('\n') : '(none)'
  ].join('\n')
}

/** The brief for an official business or brand profile of the product. */
function businessBrief(input: ProfileProposeInput): string {
  return [
    profilePurposeBlock(input),
    '',
    'Task: propose an official Business / Brand Profile for this product (for official brand Pages, Professional accounts, and Platform API accounts across the chosen platforms).',
    'First decide who the product must reach on the platforms named above and how the brand should introduce itself cleanly and honestly.',
    'Then propose the brand identity: brand display name, clean handle (username), optional region/place, concise bio (about), product website, and brand avatar/emblem description. Do NOT invent a fictional human name, age, birth date, or gender.',
    'Rules:',
    '- This is the official business/brand profile of the product itself (not a fictional human persona). Speak honestly as the brand/team behind the product.',
    '- Do not claim credentials, certifications, awards or results that the approved statements above do not support. Do not present the brand as an independent customer or neutral bystander.',
    '- "displayName", "username", "place" and "website" are typed onto platforms exactly as you give them: only the brand name, handle, city/region (or "") or address itself, with no notes, labels, separators or comments, and never the words fictional, persona, invented or AI.',
    '- Leave "firstName", "lastName" and "birthDate" as empty strings "" and set "gender" to "other".',
    '- "username" is 3 to 30 characters (letters, digits, dot, dash, underscore), clean and fitting the product/brand. Never include "admin", "moderator" or "verified".',
    '- Differ clearly from the profiles that already exist (do not reuse an existing profile\'s display name).',
    '- The accounts listed as already existing are real and keep their names. Make the brand profile consistent with them.',
    `- "purpose" is one sentence (at most ${MAX_PURPOSE} characters): what this official brand profile is for. "strategy" is at most ${MAX_STRATEGY} characters: the target audience, brand positioning, and why this brand presence fits the chosen platforms (Pages / Professional / API channels).`,
    '- "about" is the brand bio, at most 500 characters, plain clear words grounded only in the approved product facts. "website" is the product website address (http/https) or "".',
    '- "pictureIdea" describes a clean, recognizable square brand avatar or emblem in one or two sentences (shapes, colors, mood, minimalism) suitable for small profile circles. Do not include text, watermarks, logos of other companies, or a real person\'s likeness.',
    '- "coverIdea" (optional) describes a wide 16:9 Page cover banner matching the brand aesthetic in one sentence (no text or watermarks).',
    `- "reasons" has one short sentence (at most ${MAX_REASON_TEXT} characters) for each of: ${BUSINESS_REASON_KEYS.join(', ')}.`,
    '- Never include passwords, keys or other credentials.',
    appLanguageRule('every text of the answer, the about-text of the profile included'),
    '',
    'Answer with JSON of exactly this shape:',
    '{"purpose":"...","strategy":"...","firstName":"","lastName":"","displayName":"...","username":"...","birthDate":"","gender":"other","place":"","about":"...","website":"https://...","pictureIdea":"...","coverIdea":"...","reasons":{"displayName":"...","username":"...","place":"...","about":"...","website":"...","pictureIdea":"..."}}'
  ].join('\n')
}

/** The brief for the profile of a person: the owner under their own name, or a persona for a login of theirs. */
function personBrief(input: ProfileProposeInput): string {
  const ownerIdentityHint =
    input.existingName || input.label
      ? `Owner's label / entered name for this profile: "${oneLine(input.existingName || input.label || '', 80)}". If the owner says this profile represents themselves (e.g. founder, co-founder, CEO, creator, "myself") or entered their own real full name, KEEP that exact real name as firstName/lastName/displayName instead of inventing a fictional name.`
      : ''
  return [
    profilePurposeBlock(input),
    ...(ownerIdentityHint ? ['', ownerIdentityHint] : []),
    '',
    'Task: propose the whole profile of the person who will use this login (or public founder Page), thinking it through as a strategy.',
    'First decide what the profile is for and who it must reach on the platforms named above: who the audience is, what they trust, how people of that kind introduce themselves there.',
    'Then choose the person to fit that, so that the same person can hold a login or public creator/founder Page on each of those platforms: age, gender, place, name, user name, the about-text, the picture and an optional wide cover banner. Every choice must serve the purpose and be explainable in one sentence.',
    'Rules:',
    '- The person is either the product owner themselves (when the purpose/label indicates founder, co-founder, CEO, or the owner\'s real name) or a fictional persona for a login that belongs to the product owner, and the login speaks honestly: the about-text says how the person is connected with the product when it mentions the product at all.',
    '- Do not claim credentials, qualifications, jobs or experience that the approved statements above do not support. Do not present the login as an independent customer or neutral bystander.',
    '- "firstName", "lastName", "displayName", "username", "place" and "website" are typed onto the platform exactly as you give them: only the name, the user name, the city and country or the address itself, with no notes, labels, separators or comments, and never the words fictional, persona, invented or AI.',
    '- When inventing a persona (not the owner\'s own name), invent a name that belongs to nobody famous. Do not use a famous person, brand or company as the name, the look or the story. The user name must not look official.',
    `- The person is an adult: age ${MIN_AGE} to ${MAX_AGE}. Choose the age and gender that make the purpose credible on those platforms, not a default.`,
    '- Differ clearly from the profiles that already exist (name, age, place, voice).',
    '- The accounts listed as already existing are real and keep their names. Make the person fit them: where an account shows a name or user name, or an e-mail address that contains a name, the first name, last name, display name and user name you choose must be consistent with it (the same name, or the same base). Never propose a person whose name contradicts an existing account. Say in the reason when an existing account decided a choice.',
    '- "birthDate" is YYYY-MM-DD. "gender" is "female", "male" or "other".',
    `- "purpose" is one sentence (at most ${MAX_PURPOSE} characters): what this account is for. "strategy" is at most ${MAX_STRATEGY} characters: the audience, and why this person fits it.`,
    '- "about" is the text of the profile in the person\'s own voice, at most 500 characters, plain words. "website" is an address or "".',
    '- "pictureIdea" describes the picture in one or two sentences: who or what it shows, the style, the light, the mood, chosen for this audience. It must not show a real person\'s likeness, a logo of another company or any text.',
    '- "coverIdea" (optional) describes a wide 16:9 Page cover banner suitable for a public founder/creator Facebook or LinkedIn Page in one sentence (no text or watermarks).',
    `- "reasons" has one short sentence (at most ${MAX_REASON_TEXT} characters) for each of: ${REASON_KEYS.join(', ')}.`,
    '- Never include passwords, keys or other credentials.',
    appLanguageRule('every text of the answer, the about-text of the profile included'),
    '',
    'Answer with JSON of exactly this shape:',
    '{"purpose":"...","strategy":"...","firstName":"...","lastName":"...","displayName":"...","username":"...","birthDate":"1988-03-14","gender":"female","place":"...","about":"...","website":"","pictureIdea":"...","coverIdea":"...","reasons":{"firstName":"...","lastName":"...","displayName":"...","username":"...","birthDate":"...","gender":"...","place":"...","about":"...","website":"...","pictureIdea":"..."}}'
  ].join('\n')
}

function profileProposePrompt(input: ProfileProposeInput): AiTask {
  return {
    label: 'accounts.profile',
    subject: input.subject,
    system: PROFILE_PROPOSE_SYSTEM,
    timeoutMs: PERSONA_TIMEOUT_MS,
    prompt: input.kind === 'business' ? businessBrief(input) : personBrief(input)
  }
}

/**
 * Why the proposed profile cannot be offered, or null. The same backstops as for roles: nothing that claims what the statements do not support,
 * nothing that looks like an outside voice or a secret.
 */
function profileProblem(value: ProfileFields, strategy: string, claims: ProfileProposeInput['claims']): string | null {
  for (const [key, text] of Object.entries({ about: value.about, strategy, pictureIdea: value.pictureIdea })) {
    if (unsafe(text)) return `"${key}" contains something that must not be offered (a secret, a promise or an automation instruction)`
  }
  if (unsupportedCredential(`${value.about}\n${value.displayName}`, claims)) return 'the about-text claims a credential or experience that the approved statements do not support'
  for (const [key, text] of Object.entries({ firstName: value.firstName, lastName: value.lastName, displayName: value.displayName, username: value.username, place: value.place, website: value.website })) {
    if (TYPED_NOTE.test(text)) return `"${key}" is typed onto the platform as it is: give only the value itself, without notes or words like fictional, persona or invented`
  }
  if (NEUTRAL_THIRD_PARTY.test(value.about)) return 'the about-text presents the login as an independent third party'
  return null
}

function readReasons(raw: unknown, keys: (keyof ProfileFields)[]): ProfileProposal['reasons'] {
  const reasons: ProfileProposal['reasons'] = {}
  if (!isRecord(raw)) return reasons
  for (const key of keys) {
    const reason = raw[key]
    if (typeof reason === 'string' && reason.trim()) reasons[key] = plainText(reason, MAX_REASON_TEXT)
  }
  return reasons
}

/** The values of the profile, complete for its kind; a business profile has no name, birth date or gender of a person. */
function readIdentity(raw: Record<string, unknown>, today: string, kind: ProfileKind): Parsed<ProfileFields> {
  const fields = readProfileFields(raw, new Date(`${today}T12:00:00Z`), kind)
  if (!fields.ok) return { ok: false, error: fields.error }
  const missing = missingIdentity(fields.value, kind)
  if (missing.length > 0) return { ok: false, error: `missing: ${missing.join(', ')}` }
  return { ok: true, value: kind === 'business' ? { ...fields.value, firstName: '', lastName: '', birthDate: '', gender: 'other' } : fields.value }
}

/** What differs between the two kinds of profile when the answer is read: what the reasons are asked for, and the words of a refusal. */
const READ_AS: Record<ProfileKind, { reasonKeys: (keyof ProfileFields)[]; subject: string; another: string }> = {
  business: { reasonKeys: BUSINESS_REASON_KEYS, subject: 'brand profile', another: 'name' },
  personal: { reasonKeys: REASON_KEYS, subject: 'person', another: 'person' }
}

const readText = (raw: unknown, max: number): string => (typeof raw === 'string' ? plainText(raw, max) : '')

function readProfileProposal(raw: unknown, input: ProfileProposeInput): Parsed<ProfileProposal> {
  if (!isRecord(raw)) return { ok: false, error: 'the answer must be a JSON object' }
  const kind: ProfileKind = input.kind === 'business' ? 'business' : 'personal'
  const { reasonKeys, subject, another } = READ_AS[kind]
  const strategy = readText(raw.strategy, MAX_STRATEGY)
  if (!strategy) return { ok: false, error: `"strategy" is missing: say who the audience is and why this ${subject} fits it` }
  const identity = readIdentity(raw, input.today, kind)
  if (!identity.ok) return identity
  const fields = identity.value
  const problem = profileProblem(fields, strategy, input.claims)
  if (problem) return { ok: false, error: problem }
  const sameName = input.others.some((o) => normalizeForCompare(o.displayName) === normalizeForCompare(fields.displayName))
  if (sameName) return { ok: false, error: `the display name is already used by another profile; choose a different ${another}` }
  const purpose = readText(raw.purpose, MAX_PURPOSE) || oneLine(input.purpose, MAX_PURPOSE)
  return { ok: true, value: { purpose, strategy, fields, reasons: readReasons(raw.reasons, reasonKeys) } }
}

/**
 * Proposes the whole profile of an account as a strategy for a purpose (DEC-019): the audience first, then the person who fits it.
 * A proposal only: the owner edits and approves it, and nothing is typed anywhere. Failures behave as in suggestChannels:
 * one repair attempt, then AiError('invalid_output'); a cancel is rethrown.
 */
export async function proposeProfile(engine: AiEngine, input: ProfileProposeInput, options: AiRunOptions = {}): Promise<ProfileProposal> {
  return askWithRepair(engine, profileProposePrompt(input), (raw) => readProfileProposal(raw, input), options)
}
