import { PAYMENT_STATES, STORY_SCENARIOS, STANCES, EVIDENCE_FIELDS, type Assumption, type PaymentState, type StoryScenario, type Stance } from '../../shared/research'
import type { Id } from '../../shared/types'
import { holdsCredential, isRecord } from '../assist/kit'
import type { Core } from '../core'
import { sha256 } from '../pipeline/util'
import { childNames, scrubOwnText, scrubText } from './scrub'

export interface LabelInput {
  payment: PaymentState
  price: string
  scenario: StoryScenario
  theme: string
  stances: { assumptionId: Id; stance: Stance }[]
}

export const LABEL_INSTRUCTIONS = [
  'Extract situation, difficulty, action, outcome and spending as brief paraphrases only when stated; use empty strings for unknowns.',
  'Payment must be paid (completed payment explicitly described), willing (explicit willingness, no completed payment), free (explicitly free solution), or no_data (unknown). Price is the explicitly stated amount with currency or empty string. Never infer a price or convert unknown to zero.',
  'Scenario must be purchase (described completed purchase), alternative (different solution actually used), search (searched without confirmed deal), or other (unclear or other experience).',
  'Theme is a short neutral topic such as Cleanup or Venue search (no personal data). Use the same topic for similar stories. For every supplied assumption ID give its own stance: for, against, or unclear.',
  'A stance is for only when the story itself states what the assumption claims, and against only when the story itself states the opposite: the person was offered or considered it and declined, or says they would not. Doing a thing oneself, or not mentioning it, is unclear: nobody may have offered it. A story about something else is unclear.'
].join('\n')
export const LABEL_EXAMPLE = '"situation":"","difficulty":"","action":"","outcome":"","spending":"","payment":"no_data","price":"","scenario":"other","theme":"","stances":[{"assumptionId":"…","stance":"unclear"}]'

/**
 * What makes two lines the same assumption. Letter case, Unicode form, spacing and closing punctuation do not:
 * "Parents pay for cleanup" and "parents pay for cleanup." are one assumption. Any other change of wording is
 * another claim, and collected answers and a confirmed state are never moved to a claim they were not given for.
 */
export function assumptionKey(statement: string): string {
  return statement.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').replace(/[\s.,;:!?…。]+$/u, '').trim()
}

/**
 * One assumption per nonblank hypothesis line, scoped by study. Its ID comes from the first wording the study
 * ever had for it, so touching up a line keeps the ID and with it the linked answers and the confirmed state;
 * the statement is the wording of the requested question version.
 */
export function assumptionsFor(core: Core, studyId: Id, questionVersion: number): Assumption[] {
  const rows = core.db.prepare('SELECT question_version AS version, hypothesis FROM research_question_context WHERE study_id = ? AND question_version <= ? ORDER BY question_version')
    .all(studyId, questionVersion) as { version: number; hypothesis: string }[]
  const first = new Map<string, string>()
  const current = new Map<string, string>()
  for (const row of rows) {
    const statements = row.hypothesis.split(/\r?\n/).map((line) => scrubOwnText(line, 240)).filter(Boolean)
    for (const statement of statements) {
      const key = assumptionKey(statement)
      if (!first.has(key)) first.set(key, statement)
      if (row.version === questionVersion && !current.has(key)) current.set(key, statement)
    }
  }
  return [...current].map(([key, statement]) => ({ id: sha256(JSON.stringify([studyId, first.get(key)])), statement }))
}

/** Parse only fixed enums and bounded fields. A malformed or incomplete extraction remains pending. */
export function readLabels(raw: unknown): LabelInput | undefined {
  if (!isRecord(raw)) return undefined
  const payment = PAYMENT_STATES.find((v) => v === raw.payment)
  const scenario = STORY_SCENARIOS.find((v) => v === raw.scenario)
  if (!payment || !scenario || typeof raw.price !== 'string' || typeof raw.theme !== 'string' ||
      EVIDENCE_FIELDS.some((f) => typeof raw[f] !== 'string')) return undefined
  return { payment, price: raw.price, scenario, theme: raw.theme, stances: readStances(raw.stances) }
}

/** The stances that name an assumption and one of the known answers; the others are left out. */
function readStances(raw: unknown): LabelInput['stances'] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (!isRecord(item) || typeof item.assumptionId !== 'string') return []
    const stance = STANCES.find((v) => v === item.stance)
    return stance ? [{ assumptionId: item.assumptionId, stance }] : []
  })
}

/** Accept only explicitly written price tokens (or empty unknown); free text must never enter this field. */
export function statedPrice(raw: string): string {
  const value = raw.trim()
  if (!/^(?:[$€£₽]\s*\d[\d,.]*|\d[\d,.]*(?:\s*(?:USD|EUR|GBP|CAD|AUD|RUB|MXN|руб\.?|[$€£₽]))?)$/i.test(value) ||
      value.replace(/\D/g, '').length > 8 || scrubText(value, 80) !== value) return ''
  return value.slice(0, 80)
}

export function cleanLabels(labels: LabelInput, names: string[], source?: string): LabelInput {
  const theme = holdsCredential(labels.theme) ? '' : scrubText(labels.theme, 120, { names: [...names, ...childNames(labels.theme)] })
  const copied = source?.split('\n').some((part) => part.trim().length >= 20 && theme.toLowerCase().includes(part.trim().toLowerCase()))
  return {
    ...labels, price: statedPrice(labels.price), theme: copied ? '' : theme
  }
}
