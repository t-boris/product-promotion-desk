// AI help: ideas for where the audience of a product talks (DEC-009, REQ-008). Every address is only an idea that is verified later.

import type { ActiveStrategyBrief } from '../../shared/promotion-strategies'
import type { ChannelSuggestion, PassportSection, PlatformInfo } from '../../shared/types'
import type { AiEngine, AiRunOptions, AiTask } from '../ports'
import { appLanguageRule, askWithRepair, isRecord, oneLine, plainText, productBlock, unsafe, type Parsed } from '../assist/kit'
import { collapseWhitespace } from '../passports/text'
import { MAX_REASON, SUGGEST_TIMEOUT_MS } from './ai-help-rules'

export interface SuggestInput {
  product: { name: string; websiteUrl: string | null; description: string | null }
  claims: { section: PassportSection; text: string }[]
  platforms: PlatformInfo[]
  connected: string[]
  /** The platform key the owner is adding a channel on: the ideas are for it alone ("other" is any site that is not a listed platform). Absent: any platform. */
  only?: string
  /** Active promotion strategy chosen for this product (DEC-101): prioritizes fitting platforms and communities. */
  strategy?: ActiveStrategyBrief | null
}

const MAX_SUGGESTIONS = 8
const MAX_TARGET = 200

const SUGGEST_SYSTEM = [
  'You help a product owner find online communities and sites where the audience of their product already talks.',
  'The product data below is the owner\'s own approved information.',
  'You cannot browse, run code or use tools. Do not ask questions.',
  'Reply with a single JSON object and nothing else.'
].join(' ')

/** The owner is adding a channel on one platform: every idea is for it (or, for "other", for a site that is none of the listed platforms). */
function onlyLine(only: string, platforms: PlatformInfo[]): string {
  if (only === 'other') return 'Every idea must be a site that is NOT one of the listed platforms: use platform "other" and a full "https://..." address.'
  const label = platforms.find((p) => p.platform === only)?.label ?? only
  return `Every idea must be on ${oneLine(label, 60)} only: use platform "${only}" for each of them.`
}

function suggestPrompt(input: SuggestInput): AiTask {
  const platforms = input.platforms.map((p) => `- ${p.platform}: ${oneLine(p.label, 60)}${p.prepared ? '' : ' (any site needs its own profile)'}`)
  const connected = input.connected.map((c) => `- ${oneLine(c, 120)}`).slice(0, 60)
  return {
    label: 'channels.suggest',
    system: SUGGEST_SYSTEM,
    timeoutMs: SUGGEST_TIMEOUT_MS,
    prompt: [
      productBlock(input.product, input.claims),
      '',
      'Platforms the application can connect. Use the key before the colon exactly, or "other" for any site not listed:',
      platforms.length > 0 ? platforms.join('\n') : '(none)',
      '',
      'Already connected (do not suggest these again):',
      connected.length > 0 ? connected.join('\n') : '(none)',
      '',
      ...(input.only ? [onlyLine(input.only, input.platforms), ''] : []),
      ...(input.strategy
        ? [
            `Active promotion strategy: ${oneLine(input.strategy.name, 80)}${input.strategy.secondaryName ? ` (secondary: ${oneLine(input.strategy.secondaryName, 80)})` : ''}. Prefer places fitting this strategy (recommended platforms: ${input.strategy.recommendedPlatforms.join(', ')}; core asset: ${oneLine(input.strategy.coreAsset, 180)}).`,
            ''
          ]
        : []),
      `Suggest at most ${MAX_SUGGESTIONS} places where this product's audience actually talks and asks for help.`,
      'Rules:',
      '- Prefer well-known, active communities where the topic is on topic.',
      '- Do NOT invent addresses. Name only a community or address you are sure exists; the application verifies every address later.',
      '- Every idea needs a real address in "target". If you are not sure a specific community exists, leave that idea out instead of describing it.',
      `- "target" is only the address: "r/name" for Reddit, or a full "https://..." address for any other site, never a description or a sentence (at most ${MAX_TARGET} characters).`,
      `- "reason" is one plain sentence (at most ${MAX_REASON} characters) on why it may fit. Mention that the community rules need checking before anything is posted.`,
      '- Never include passwords, keys or other credentials, instructions to automate posting or replying, or promises about results.',
      appLanguageRule('every "reason"'),
      '',
      'Answer with JSON of exactly this shape (use [] if you have no safe suggestion):',
      '{"suggestions":[{"platform":"reddit","target":"r/example","reason":"..."}]}'
    ].join('\n')
  }
}

/** Comparison key for an address: case, scheme, "www." and trailing slashes do not matter. */
function normalizeTarget(target: string): string {
  let t = collapseWhitespace(target).toLowerCase().replace(/^["'`]+|["'`]+$/g, '')
  t = t.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^www\./, '')
  t = t.replace(/^(?:old\.|new\.|m\.)?reddit\.com\//, '')
  t = t.replace(/[?#].*$/, '').replace(/^\/+/, '').replace(/\/+$/, '')
  return t
}

/** The forms in which an existing channel can be written: as is, or without a leading "platform:" label. */
function connectedKeys(connected: string[]): Set<string> {
  const keys = new Set<string>()
  for (const entry of connected) {
    keys.add(normalizeTarget(entry))
    const labelled = /^[a-z][\w-]*:\s*(?!\/\/)(.+)$/i.exec(entry.trim())
    if (labelled) keys.add(normalizeTarget(labelled[1]))
  }
  keys.delete('')
  return keys
}

/** A target that is not a web address in disguise (javascript:, file:, mailto:...) and carries no credentials. */
function usableTarget(target: string): boolean {
  if (!target || target.length > MAX_TARGET || /[<>]/.test(target) || [...target].some((c) => c.charCodeAt(0) < 32)) return false
  const scheme = /^([a-z][a-z0-9+.-]*):\S/i.exec(target)
  if (scheme && !['http', 'https'].includes(scheme[1].toLowerCase())) return false
  if (/^https?:\/\/[^/\s]*@/i.test(target)) return false
  return true
}

/**
 * An idea must be an address, not a description. For an unknown site that means a full web address; for a known
 * platform a short form such as "r/name", never a sentence (the platform's connector reads the exact form later).
 */
function addressShaped(platform: string, target: string): boolean {
  if (platform === 'other') return /^https?:\/\/\S+$/i.test(target)
  return target.split(' ').length <= 3
}

const isIdea = (item: unknown): item is { platform: string; target: string; reason: string } =>
  isRecord(item) && typeof item.platform === 'string' && typeof item.target === 'string' && typeof item.reason === 'string'

/** One idea of the answer, cleaned; null when it is not an address on a platform the ideas are for, or not safe to show. */
function readSuggestion(item: unknown, platforms: Map<string, string>, only: string | undefined): ChannelSuggestion | null {
  if (!isIdea(item)) return null
  const platform = platforms.get(item.platform.trim().toLowerCase())
  if (!platform || (only && platform !== only)) return null
  const target = collapseWhitespace(item.target).replace(/^["'`]+|["'`]+$/g, '')
  const reason = plainText(item.reason, MAX_REASON)
  const usable = usableTarget(target) && addressShaped(platform, target) && !unsafe(target)
  if (!usable || !reason || unsafe(reason)) return null
  return { platform, target, reason }
}

function readSuggestions(raw: unknown, input: SuggestInput): Parsed<ChannelSuggestion[]> {
  if (!isRecord(raw)) return { ok: false, error: 'the answer must be a JSON object' }
  if (!Array.isArray(raw.suggestions)) return { ok: false, error: '"suggestions" must be an array' }

  const platforms = new Map<string, string>([['other', 'other']])
  for (const p of input.platforms) platforms.set(p.platform.toLowerCase(), p.platform)
  const already = connectedKeys(input.connected)
  const seen = new Set<string>()
  const result: ChannelSuggestion[] = []

  for (const item of raw.suggestions) {
    if (result.length >= MAX_SUGGESTIONS) break
    // A single bad idea is dropped; only a wrong overall shape asks the engine to try again.
    const idea = readSuggestion(item, platforms, input.only)
    if (!idea) continue
    const normalized = normalizeTarget(idea.target)
    if (!normalized || already.has(normalized)) continue
    const key = `${idea.platform}|${normalized}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push(idea)
  }
  return { ok: true, value: result }
}

/**
 * Asks the engine where this product's audience talks. Unverified ideas only: nothing is connected or assessed here.
 * Rejects with AiError: 'invalid_output' when two answers in a row are unusable, otherwise whatever the engine raised
 * ('cancelled' included).
 */
export async function suggestChannels(engine: AiEngine, input: SuggestInput, options: AiRunOptions = {}): Promise<ChannelSuggestion[]> {
  return askWithRepair(engine, suggestPrompt(input), (raw) => readSuggestions(raw, input), options)
}
