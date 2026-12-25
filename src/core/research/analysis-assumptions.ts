import type { AnalysisStory, AssumptionState, AssumptionSummary, ResearchStudy, ResearchTheme } from '../../shared/research'
import { assumptionCounts, topicGroups, topicThemeCounts } from '../../shared/research-filters'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { sha256 } from '../pipeline/util'
import { researchSample, type MessageUnit } from './analysis-sample'
import { assumptionsFor } from './labels'

interface KnownAssumption {
  statement: string
  versions: Set<number>
}
interface ConfirmedState {
  id: Id
  state: AssumptionState
  confirmedAt: string
  evidenceKey: string | null
}

/** The stories counted for and against an assumption, as one comparable value. */
export const evidenceKey = (summary: Pick<AssumptionSummary, 'support' | 'counter'>): string =>
  sha256(JSON.stringify([[...summary.support.evidenceIds].sort(), [...summary.counter.evidenceIds].sort()]))

/** Every assumption the study ever had, the current question's first. The first wording met is the one shown. */
function knownAssumptions(core: Core, study: ResearchStudy, stories: AnalysisStory[]): Map<Id, KnownAssumption> {
  const known = new Map<Id, KnownAssumption>()
  const register = (id: Id, statement: string, version: number): void => {
    const existing = known.get(id)
    if (existing) existing.versions.add(version)
    else known.set(id, { statement, versions: new Set([version]) })
  }
  const registerVersion = (version: number): void => {
    for (const a of assumptionsFor(core, study.id, version)) register(a.id, a.statement, version)
  }
  registerVersion(study.version)
  const contextVersions = core.db.prepare('SELECT question_version AS version FROM research_question_context WHERE study_id = ? ORDER BY question_version ASC')
    .all(study.id) as { version: number }[]
  for (const { version } of contextVersions) registerVersion(version)
  for (const story of stories) {
    for (const s of story.stances) register(s.id, s.statement, s.questionVersion)
  }
  return known
}

function confirmedStates(core: Core, studyId: Id): Map<Id, ConfirmedState> {
  const rows = core.db.prepare('SELECT assumption_id AS id, state, confirmed_at AS confirmedAt, evidence_key AS evidenceKey FROM research_assumption_states WHERE study_id = ?')
    .all(studyId) as ConfirmedState[]
  return new Map(rows.map((row) => [row.id, row]))
}

export function assumptionSummaries(core: Core, study: ResearchStudy, stories: AnalysisStory[]): AssumptionSummary[] {
  const included = stories.filter((s) => s.evidence.counts)
  const known = knownAssumptions(core, study, stories)
  const currentIds = new Set(assumptionsFor(core, study.id, study.version).map((a) => a.id))
  const confirmations = confirmedStates(core, study.id)
  return [...known].map(([id, { statement, versions }]): AssumptionSummary => {
    const { linked, support, counter, unclear, suggestedState } = assumptionCounts(included, id)
    const confirmed = confirmations.get(id)
    const ownerState = confirmed?.state ?? null
    return {
      id,
      statement,
      questionVersions: [...versions].sort((a, b) => a - b),
      inCurrentQuestion: currentIds.has(id),
      suggestedState,
      ownerState,
      ownerConfirmedAt: confirmed?.confirmedAt ?? null,
      state: ownerState ?? suggestedState,
      linked,
      support,
      counter,
      unclear,
      evidenceChangedSinceConfirmation: Boolean(confirmed?.evidenceKey && confirmed.evidenceKey !== evidenceKey({ support, counter }))
    }
  })
}

/** What the counted stories talk about: their topics, then the assumptions they were linked with. */
export function researchThemes(included: AnalysisStory[], messages: MessageUnit[], assumptions: AssumptionSummary[]): ResearchTheme[] {
  const topics = topicGroups(included).map((group): ResearchTheme =>
    ({ title: group[0]!.theme, kind: 'topic', ...topicThemeCounts(group), sample: researchSample(group, messages) }))
  const claims = assumptions.flatMap(({ statement, inCurrentQuestion, linked, support, counter, unclear }): ResearchTheme[] => {
    const members = new Set(linked.evidenceIds)
    const group = included.filter((s) => members.has(s.evidence.id))
    if (!inCurrentQuestion && group.length === 0) return []
    return [{ title: statement, kind: 'assumption', support, counter, unclear, sample: researchSample(group, messages) }]
  })
  return [...topics, ...claims]
}
