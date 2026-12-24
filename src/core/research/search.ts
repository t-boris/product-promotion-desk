// REQ-019. A saved plan belongs to one wording of one study. Only the owner can choose the
// sources. A failure retries the corresponding saved read, never a URL supplied by a result.
import { ApiError } from '../../shared/api'
import {
  retryable, searchSources, sourceTrouble, type ResearchStudy, type SearchPlan, type SearchResult, type SearchView, type StudyRef
} from '../../shared/research'
import { excludedBy, excludedPlace, PLACE_LIMITS } from '../../shared/search-places'
import type { Channel, Id } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { ResearchEvidence } from './evidence'
import { canonicalAddress } from './intake'
import { publicAddress, redditThread, SearchReader } from './search-reader'
import type { RequestMeter } from './requests'
import type { ResearchStudies } from './studies'

function suggested(study: ResearchStudy): SearchPlan {
  // What the owner wants to learn. The audience and the place are given to the AI beside it, and the AI writes its own search queries
  // in the language of the sources: a phrase with all three glued together was no search phrase (BUG-072).
  return {
    web: true, phrases: [study.question.replace(/\s+/g, ' ').slice(0, 500)],
    channelIds: [], language: study.language, period: study.period, links: []
  }
}

/** The most phrases one plan holds. */
const MAX_PHRASES = 12

const reddit = (channel: Channel) => channel.platform === 'reddit' && channel.connectorId === 'reddit' && channel.reads

export class ResearchSearch {
  private readonly running = new Set<Id>()

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly evidence: ResearchEvidence
  ) {}

  view(ref: StudyRef): SearchView {
    const study = this.studies.require(ref)
    const channels = this.core.repos.listChannels()
      .filter((channel) => channel.productId === study.productId && reddit(channel))
      .map(({ id, target, accountId }) => ({ id, target, account: this.core.repos.account(accountId).label }))
    const row = this.core.db.prepare('SELECT plan, run_id, results FROM research_searches WHERE study_id = ? AND question_version = ?')
      .get(study.id, study.version) as { plan: string; run_id: Id | null; results: string } | undefined
    const running = this.running.has(study.id)
    const results: SearchResult[] = row ? JSON.parse(row.results) : []
    // A restart left this step unfinished. Never repeat a read automatically.
    if (!running) for (const step of results) if (step.status === 'pending') step.status = 'interrupted'
    return {
      version: study.version, channels, running, plan: row ? JSON.parse(row.plan) : this.proposed(study),
      runId: row?.run_id ?? null, results
    }
  }

  /**
   * The plan of a question version that has none yet. What the owner chose for the earlier wording stays (the communities, links, language,
   * period and phrases of their own); only the phrase that was the earlier question becomes the new one (BUG-072).
   */
  private proposed(study: ResearchStudy): SearchPlan {
    const plan = suggested(study)
    const earlier = this.core.db.prepare(`SELECT s.plan, q.question FROM research_searches s
      JOIN research_questions q ON q.study_id = s.study_id AND q.version = s.question_version
      WHERE s.study_id = ? AND s.question_version < ? ORDER BY s.question_version DESC LIMIT 1`).get(study.id, study.version) as { plan: string; question: string } | undefined
    if (!earlier) return plan
    const kept = JSON.parse(earlier.plan) as SearchPlan
    const replaced = suggested({ ...study, question: earlier.question }).phrases
    const own = kept.phrases.filter((phrase) => !replaced.includes(phrase))
    return { ...kept, phrases: [...new Set([...plan.phrases, ...own])].slice(0, MAX_PHRASES) }
  }

  /** A search of this study is under way (also between two AI calls, while a community is read). */
  isRunning(studyId: Id): boolean {
    return this.running.has(studyId)
  }

  private editable(ref: StudyRef, version: number): ResearchStudy {
    const study = this.studies.require(ref)
    if (this.running.has(study.id)) throw new ApiError('invalid_state', 'A search is already running.')
    if (study.version !== version) throw new ApiError('invalid_state', 'The question changed. Reopen the study to edit the latest wording.')
    return study
  }

  private validate(ref: StudyRef, input: SearchPlan): SearchPlan {
    const invalid = new ApiError('invalid_input', 'Check the phrases, communities and links in the search plan.')
    if (!isRecord(input) || typeof input.web !== 'boolean' || typeof input.language !== 'string' || typeof input.period !== 'string' ||
        !Array.isArray(input.phrases) || !Array.isArray(input.channelIds) || !Array.isArray(input.links) ||
        input.phrases.length > MAX_PHRASES || input.channelIds.length > 10 || input.links.length > 10 ||
        input.language.length > 500 || input.period.length > 500) throw invalid
    const phrases = [...new Set(input.phrases.map((phrase) => {
      if (typeof phrase !== 'string' || phrase.length > 500) throw invalid
      return phrase.trim()
    }).filter(Boolean))]
    if (input.web && !phrases.length) throw new ApiError('invalid_input', 'Add a phrase or turn off web search.')
    const requireReddit = (id: Id) => {
      if (typeof id !== 'string') throw invalid
      const channel = this.studies.requireChannel(ref, id)
      if (!reddit(channel)) throw invalid
      return channel
    }
    const channelIds = [...new Set(input.channelIds.map((id) => requireReddit(id).id))]
    const seen = new Set<string>()
    const links: SearchPlan['links'] = []
    for (const link of input.links) {
      if (!isRecord(link)) throw invalid
      const url = publicAddress(link.url)
      if (!url) throw new ApiError('invalid_input', 'Use a public thread link without personal data or credentials.')
      const channelId = link.channelId
      if (channelId !== null) {
        const channel = requireReddit(channelId)
        if (!redditThread(url) || !redditThread(link.url, channel.target)) {
          throw new ApiError('invalid_input', 'Use a Reddit thread from the selected community.')
        }
      }
      const address = canonicalAddress(url)!
      if (!seen.has(address)) links.push({ url, channelId })
      seen.add(address)
    }
    const places = this.places(input, invalid)
    // The owner named both: the program does not choose between them.
    const banned = [...channelIds.map((id) => `https://reddit.com/${this.core.repos.channel(id).target}`), ...links.map((link) => link.url)]
      .map((address) => excludedBy(address, places.excluded ?? [])).find((place) => place !== null)
    if (banned) throw new ApiError('invalid_input', `The plan excludes ${banned} and also reads a community or a link there. Remove one of them.`)
    return { web: input.web, phrases, language: input.language.trim(), period: input.period.trim(), channelIds, links, ...places }
  }

  /** The preferred and excluded places; a list without entries is left out, so a plan without places reads as it always did. */
  private places(input: SearchPlan, invalid: ApiError): Pick<SearchPlan, 'preferred' | 'excluded'> {
    const preferred = input.preferred ?? []
    const excluded = input.excluded ?? []
    if (!Array.isArray(preferred) || !Array.isArray(excluded) || preferred.length > PLACE_LIMITS.places || excluded.length > PLACE_LIMITS.places) throw invalid
    const first = preferred.flatMap((entry) => {
      if (!isRecord(entry) || typeof entry.place !== 'string' || typeof entry.why !== 'string' ||
        entry.place.length > PLACE_LIMITS.place || entry.why.length > PLACE_LIMITS.why) throw invalid
      return entry.place.trim() ? [{ place: entry.place.trim(), why: entry.why.trim() }] : []
    })
    const never = [...new Set(excluded.filter((entry) => typeof entry !== 'string' || entry.trim()).map((entry) => {
      const place = excludedPlace(entry)
      if (!place) throw new ApiError('invalid_input', 'An excluded place must be the address of a site, for example reddit.com.')
      return place
    }))]
    return { ...(first.length ? { preferred: first } : {}), ...(never.length ? { excluded: never } : {}) }
  }

  private remember(study: ResearchStudy, plan: SearchPlan, runId: Id | null, results: SearchResult[]): void {
    const previous = this.core.db.prepare('SELECT results FROM research_searches WHERE study_id = ? AND question_version = ?')
      .get(study.id, study.version) as { results: string } | undefined
    const encoded = JSON.stringify(results)
    this.core.db.prepare(`
      INSERT INTO research_searches (study_id, question_version, plan, run_id, results) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (study_id, question_version) DO UPDATE SET plan = excluded.plan, run_id = excluded.run_id, results = excluded.results
    `).run(study.id, study.version, JSON.stringify(plan), runId, encoded)
    if (previous?.results !== encoded && (results.length || previous)) {
      this.studies.evidenceChanged({ productId: study.productId, studyId: study.id })
    }
    this.core.events.changed('research')
  }

  save(ref: StudyRef, version: number, input: SearchPlan): SearchView {
    const study = this.editable(ref, version)
    const plan = this.validate(ref, input)
    if (JSON.stringify(this.view(ref).plan) !== JSON.stringify(plan)) this.remember(study, plan, null, [])
    return this.view(ref)
  }

  /** Runs the plan. With `limit` the search makes at most that many AI requests: past it the search stops and keeps what it found. */
  async run(ref: StudyRef, version: number, input: SearchPlan, limit?: number): Promise<SearchView> {
    const study = this.editable(ref, version)
    const plan = this.validate(ref, input)
    if (!searchSources(plan).length) throw new ApiError('invalid_input', 'Choose at least one source to search.')
    if (limit === undefined) return this.execute(ref, study, plan, newId(), [])
    const { meter, release } = this.studies.meter(study.id, limit)
    try {
      return await this.execute(ref, study, plan, newId(), [], undefined, meter)
    } finally {
      release()
    }
  }

  retry(ref: StudyRef, runId: Id, index: number): Promise<SearchView> {
    const saved = this.view(ref)
    const study = this.editable(ref, saved.version)
    if (!runId || runId !== saved.runId || !Number.isInteger(index) || !saved.results[index] || !retryable(saved.results[index].status)) {
      throw new ApiError('invalid_state', 'Choose a failed step from the latest search.')
    }
    return this.execute(ref, study, saved.plan, runId, saved.results, index)
  }

  private async execute(ref: StudyRef, study: ResearchStudy, plan: SearchPlan, runId: Id, results: SearchResult[], retryIndex?: number, meter?: RequestMeter): Promise<SearchView> {
    const reader = new SearchReader(this.core, this.studies, this.evidence)
    const sources = searchSources(plan)
    const before = new Set(this.evidence.list(ref).map((item) => item.id))
    let failure: string | null = null
    const indices = retryIndex === undefined ? sources.map((_, i) => i) : [retryIndex]
    const dispatch = <T>(work: () => T): T => this.studies.startJob(ref, (current) => {
      if (current.version !== study.version) throw new ApiError('invalid_state', 'The question changed. Reopen the study to edit the latest wording.')
      return work()
    })
    dispatch(() => this.running.add(study.id))
    try {
      for (const i of indices) results[i] = { status: 'pending', found: 0 }
      this.remember(study, plan, runId, results)
      for (const i of indices) {
        results[i] = await dispatch(() => reader.collect(ref, study, plan, sources[i], dispatch, (state) => {
          results[i] = { status: 'pending', ...state }
          this.remember(study, plan, runId, results)
        }))
        this.remember(study, plan, runId, results)
        if (results[i].status === 'interrupted') break
      }
      if (reader.collected.size && !results.some((result) => result.status === 'interrupted')) {
        await this.core.services.researchAnalysis?.labelPending(ref, [...reader.collected])
      }
    } catch (error) {
      failure = error instanceof ApiError ? error.message : this.evidence.failure(error)
      throw error
    } finally {
      this.running.delete(study.id)
      this.core.events.changed('research')
      this.ended(ref, indices.flatMap((i) => (results[i] ? [{ ...results[i], web: sources[i].kind === 'web' }] : [])), before, failure, meter)
    }
    return this.view(ref)
  }

  /** Tells the assistant how this search ended, once. A study deleted meanwhile has nobody to tell about. */
  private ended(ref: StudyRef, results: (SearchResult & { web: boolean })[], before: Set<Id>, failure: string | null, meter?: RequestMeter): void {
    if (!this.core.services.assistant || !this.core.db.open || !this.studies.list(ref.productId).some((study) => study.id === ref.studyId)) return
    const added = this.evidence.list(ref).filter((item) => item.counts && !before.has(item.id)).length
    const stopped = results.some((result) => result.status === 'interrupted' || result.status === 'pending')
    const failed = failure !== null || (results.length > 0 && results.every((result) => !['found', 'empty'].includes(result.status)))
    const trouble = failure ?? sourceTrouble(results)
    const end = meter?.refused === 'limit' ? 'limit' : stopped && !failure ? 'stopped' : failed && !added ? 'failed' : trouble ? 'partial' : added ? 'read' : 'empty'
    this.core.services.assistant.searchEnded(ref, { key: newId(), end, added, detail: trouble ?? results.find((result) => result.detail)?.detail ?? null })
  }
}
