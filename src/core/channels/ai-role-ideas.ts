// AI help: honest voices (roles) and login-name ideas for one platform (DEC-010), from the approved passport.

import type { PassportSection, PlatformInfo, RoleSuggestion } from '../../shared/types'
import type { AiEngine, AiRunOptions, AiTask } from '../ports'
import { appLanguageRule, askWithRepair, isRecord, oneLine, plainText, productBlock, unsafe, type Parsed } from '../assist/kit'
import { normalizeForCompare } from '../passports/text'
import { MAX_REASON, NEUTRAL_THIRD_PARTY, SUGGEST_TIMEOUT_MS, unsupportedCredential } from './ai-help-rules'

export interface RoleSuggestInput {
  product: { name: string; websiteUrl: string | null; description: string | null }
  claims: { section: PassportSection; text: string }[]
  platform: PlatformInfo
  existingRoles: string[]
}

const MAX_ROLES = 4
const MAX_ROLE_NAME = 40
const MAX_VOICE = 280
const MAX_USERNAMES = 4

const ROLES_SYSTEM = [
  'You help a product owner think up honest voices (roles) for logins that the owner will create by hand on a platform.',
  'The product data below is the owner\'s own approved information.',
  'You cannot browse, run code or use tools. Do not ask questions.',
  'Reply with a single JSON object and nothing else.'
].join(' ')

function rolesPrompt(input: RoleSuggestInput): AiTask {
  const existing = input.existingRoles.map((r) => `- ${oneLine(r, 200)}`).slice(0, 20)
  return {
    label: 'channels.roles',
    system: ROLES_SYSTEM,
    timeoutMs: SUGGEST_TIMEOUT_MS,
    prompt: [
      productBlock(input.product, input.claims),
      '',
      `Platform: ${input.platform.platform} (${oneLine(input.platform.label, 60)})`,
      '',
      'Roles this product already has (do not repeat or rephrase them):',
      existing.length > 0 ? existing.join('\n') : '(none)',
      '',
      `Suggest at most ${MAX_ROLES} roles: different voices in which people connected with this product could honestly take part in discussions on this platform.`,
      'Rules:',
      '- A role is an honest voice of a person connected with the product (for example its creator, a developer, someone who supports users, a practitioner who uses it and says so). It is never a fake independent customer or a neutral bystander.',
      '- Every role must be able to say that it is connected with the product whenever it mentions the product.',
      '- Do not suggest roles that claim credentials, qualifications or experiences (certified, licensed, expert, years of practice, degrees) that the approved statements above do not support.',
      '- Do not suggest anything that praises the product as a neutral third party: no "happy customer", "independent reviewer", "just a user" or similar.',
      '- Do not repeat or rephrase a role that already exists.',
      `- "name" is short (at most ${MAX_ROLE_NAME} characters), for example "developer".`,
      `- "voice" is plain words (at most ${MAX_VOICE} characters) on how this login writes and what it may talk about.`,
      `- "usernameIdeas" has 1 to ${MAX_USERNAMES} login names: 3 to 24 characters, letters, digits and underscore only. No real people's names, no imitation of another brand, company or official account, no numbers that look like a birth year.`,
      `- "reason" is one plain sentence (at most ${MAX_REASON} characters) on why this voice fits the audience.`,
      '- The owner creates the logins by hand; never include passwords, keys or other credentials, instructions to automate posting or replying, or promises about results.',
      appLanguageRule('"name", "voice" and "reason"'),
      '',
      'Answer with JSON of exactly this shape (use [] if you have no honest suggestion):',
      '{"roles":[{"name":"developer","voice":"...","usernameIdeas":["example_dev"],"reason":"..."}]}'
    ].join('\n')
  }
}

// Login names that look official or like a birth year are not offered.
const USERNAME_SHAPE = /^[A-Za-z0-9_]{3,24}$/
const BIRTH_YEAR = /(?:19|20)\d{2}/
const OFFICIAL_LOOK = /official|admin|moderator|verified/i

/** Keys under which an existing role can be recognised: the whole entry, or its name and voice parts. */
function existingRoleKeys(existing: string[]): Set<string> {
  const keys = new Set<string>()
  for (const entry of existing) {
    keys.add(normalizeForCompare(entry))
    const parts = /^(.*?)\s*(?::|—|–|\s-\s)\s*(.+)$/s.exec(entry)
    if (parts) {
      keys.add(normalizeForCompare(parts[1]))
      keys.add(normalizeForCompare(parts[2]))
    }
  }
  keys.delete('')
  return keys
}

function usernameIdeas(raw: unknown[]): string[] {
  const ideas: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const idea = item.trim().replace(/^@/, '')
    if (!USERNAME_SHAPE.test(idea) || BIRTH_YEAR.test(idea) || OFFICIAL_LOOK.test(idea) || unsafe(idea)) continue
    if (seen.has(idea.toLowerCase())) continue
    seen.add(idea.toLowerCase())
    ideas.push(idea)
    if (ideas.length >= MAX_USERNAMES) break
  }
  return ideas
}

const isRoleIdea = (item: unknown): item is { name: string; voice: string; reason: string; usernameIdeas: unknown[] } =>
  isRecord(item) && typeof item.name === 'string' && typeof item.voice === 'string' && typeof item.reason === 'string' && Array.isArray(item.usernameIdeas)

/** One role of the answer, cleaned; null when it is incomplete, unsafe, or not an honest voice of someone connected with the product. */
function readRole(item: unknown, claims: RoleSuggestInput['claims']): RoleSuggestion | null {
  if (!isRoleIdea(item)) return null
  const name = plainText(item.name, 10_000)
  const voice = plainText(item.voice, MAX_VOICE)
  const reason = plainText(item.reason, MAX_REASON)
  if (!name || name.length > MAX_ROLE_NAME || !voice || !reason) return null
  if ([name, voice, reason].some((text) => unsafe(text))) return null
  if ([name, voice].some((text) => NEUTRAL_THIRD_PARTY.test(text))) return null
  if (unsupportedCredential(`${name}\n${voice}`, claims)) return null
  const ideas = usernameIdeas(item.usernameIdeas)
  return ideas.length > 0 ? { name, voice, usernameIdeas: ideas, reason } : null
}

function readRoles(raw: unknown, input: RoleSuggestInput): Parsed<RoleSuggestion[]> {
  if (!isRecord(raw)) return { ok: false, error: 'the answer must be a JSON object' }
  if (!Array.isArray(raw.roles)) return { ok: false, error: '"roles" must be an array' }

  const taken = existingRoleKeys(input.existingRoles)
  const names = new Set<string>()
  const voices = new Set<string>()
  const result: RoleSuggestion[] = []

  for (const item of raw.roles) {
    if (result.length >= MAX_ROLES) break
    // A single bad idea is dropped; only a wrong overall shape asks the engine to try again.
    const role = readRole(item, input.claims)
    if (!role) continue
    const nameKey = normalizeForCompare(role.name)
    const voiceKey = normalizeForCompare(role.voice)
    if (taken.has(nameKey) || taken.has(voiceKey) || names.has(nameKey) || voices.has(voiceKey)) continue
    names.add(nameKey)
    voices.add(voiceKey)
    result.push(role)
  }
  return { ok: true, value: result }
}

/**
 * Proposes up to four honest roles (a name, a voice and login-name ideas) for a login on one platform. Ideas only: the
 * application never registers accounts, and the owner creates the real login by hand. Failures behave as in
 * suggestChannels: one repair retry, then AiError('invalid_output'); a cancel is rethrown.
 */
export async function suggestRoles(engine: AiEngine, input: RoleSuggestInput, options: AiRunOptions = {}): Promise<RoleSuggestion[]> {
  return askWithRepair(engine, rolesPrompt(input), (raw) => readRoles(raw, input), options)
}
