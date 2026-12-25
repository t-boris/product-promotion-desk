// The answer of a campaign as it stood on one day, with the owner's decision made on it (REQ-036).
import { ApiError } from '../../shared/api'
import type { CampaignView, OutreachDecision, ResultSnapshot } from '../../shared/outreach'
import { line, long, pick } from './base'

export type DecisionInput = Pick<OutreachDecision, 'kind' | 'grounds' | 'next' | 'factor' | 'group'>

export function decisionOf(input: DecisionInput, at: string): OutreachDecision {
  const kept = { kind: pick(input.kind, ['continue', 'change', 'stop', 'insufficient'] as const, 'insufficient'), grounds: long(input.grounds, 2000), next: long(input.next, 1000), factor: line(input.factor, 200), group: line(input.group, 300), at }
  if (!kept.grounds || !kept.next) throw new ApiError('invalid_input', 'Write the grounds and what happens next, or why it ends here.')
  if (kept.kind === 'change' && !kept.factor) throw new ApiError('invalid_input', 'Choose the one thing to change in the next test.')
  if (kept.kind === 'change' && !kept.group) throw new ApiError('invalid_input', 'Say which companies the next test is compared with.')
  return kept
}

export function snapshotOf(view: CampaignView, fingerprint: string, decision: OutreachDecision | null): ResultSnapshot {
  const { campaign, companies } = view, sent = view.sends.filter((s) => s.confirmedBy === 'provider')
  return {
    answer: view.answer, next: view.next, criterion: campaign.criterion, criterionResult: view.criterionResult, numbers: view.numbers, checkedFrom: campaign.watch.checkedFrom, checkedTo: campaign.watch.checkedTo, missing: view.mailbox.missing,
    segment: [campaign.companyType, campaign.buyerRole, campaign.geography].filter(Boolean).join(', '), offerVersions: [...new Set(view.sends.map((s) => s.offerVersion).filter((v): v is number => v !== null))].sort((a, b) => a - b),
    groups: { first: companies.filter((c) => c.group === 'first').length, reserve: companies.filter((c) => c.group === 'reserve').length, excluded: companies.filter((c) => c.group === 'excluded').length },
    observations: view.findings.filter((f) => !f.excluded && f.read !== 'unavailable').map((f) => ({ text: f.summary, url: f.url, stance: f.stance })), fingerprint, decision,
    letters: { versions: [...new Set(sent.flatMap((s) => (s.letterVersion ? [s.letterVersion] : [])))].sort((a, b) => a - b), changed: sent.filter((s) => s.text === 'changed').length, none: sent.filter((s) => s.text === 'none').length },
    study: campaign.research && { version: campaign.research.version, takenAt: campaign.research.takenAt }
  }
}
