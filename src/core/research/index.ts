import { ApiError } from '../../shared/api'
import type { Core } from '../core'
import { ResearchAnalysis } from './analysis'
import { canonicalAddress } from './intake'
import { ResearchEvidence } from './evidence'
import { ResearchInsightReader } from './insights'
import { ResearchQuestions } from './questions'
import { ResearchReplies } from './replies'
import { ResearchSearch } from './search'
import { ResearchStudies } from './studies'
import { translateEvidence } from './translate'

export function register(core: Core): void {
  const studies = new ResearchStudies(core)
  const evidence = new ResearchEvidence(core, studies)
  const search = new ResearchSearch(core, studies, evidence)
  const questions = new ResearchQuestions(core, studies, evidence)
  const replies = new ResearchReplies(core, studies, evidence)
  const analysis = new ResearchAnalysis(core, studies, evidence, new ResearchInsightReader(core, studies, evidence))
  core.services.researchAnalysis = analysis
  core.services.researchQuestions = questions
  core.services.researchReplies = replies
  core.services.researchSearch = search
  core.services.research = studies
  core.services.researchEvidence = evidence
  evidence.minimizeAfterUpgrade()
  core.router.register({
    'research.list': ({ productId }) => studies.list(productId),
    'research.get': (ref) => studies.get(ref),
    'research.create': (input) => studies.create(input),
    'research.update': (ref) => studies.update(ref, ref.version, ref.changes),
    'research.setPaused': (ref) => studies.setPaused(ref, ref.paused),
    'research.delete': (ref) => {
      const study = studies.require(ref)
      if (search.isRunning(study.id)) throw new ApiError('invalid_state', 'A search is running in this study. Wait until it finishes, then delete the study.')
      studies.remove(ref)
    },
    'research.cancelScheduled': (ref) => studies.cancelScheduled(ref, ref.opportunityId, ref.scheduledAt),
    'research.search': (ref) => search.view(ref),
    'research.search.save': (ref) => search.save(ref, ref.version, ref.plan),
    'research.search.run': (ref) => search.run(ref, ref.version, ref.plan),
    'research.search.retry': (ref) => search.retry(ref, ref.runId, ref.index),
    'research.questions': (ref) => questions.view(ref),
    'research.questions.save': (ref) => questions.save(ref, ref.questionVersion, ref.expectedDraftId, ref.draft),
    'research.questions.review': (ref) => questions.review(ref, ref.draftId),
    'research.questions.reject': (ref) => questions.reject(ref, ref.draftId),
    'research.questions.link': (ref) => questions.link(ref, ref.questionVersion, ref.channelId, ref.targetKey, ref.url),
    'research.replies': (ref) => replies.view(ref),
    'research.replies.refresh': (ref) => replies.refresh(ref, ref.linkedThreadId),
    'research.replies.attachManualLink': async (ref) => {
      replies.attachManualLink(ref, ref.input)
      const address = canonicalAddress(ref.input.url)
      await analysis.labelPending(ref, evidence.list(ref).filter((item) => canonicalAddress(item.url) === address).map((item) => item.id))
      return replies.view(ref)
    },
    'research.clarifications.save': (ref) => replies.saveClarification(ref, ref.linkedThreadId, ref.targetMessageId, ref.expectedDraftId, ref.text),
    'research.clarifications.review': (ref) => replies.reviewClarification(ref, ref.clarificationId),
    'research.clarifications.reject': (ref) => replies.rejectClarification(ref, ref.clarificationId),
    // Reading and the owner's curation only. Records enter through ResearchEvidence.intake, which no screen can call.
    'research.evidence': (ref) => evidence.overview(ref),
    'research.evidence.setIncluded': (ref) => evidence.setIncluded(ref, ref.included),
    'research.evidence.translate': (ref) => translateEvidence(core, studies, evidence, ref),
    'research.evidence.correct': (ref) => evidence.correct(ref, ref.changes),
    'research.analysis': (ref) => analysis.view(ref),
    'research.analysis.review': (ref) => analysis.review(ref, ref.input),
    'research.analysis.confirmStory': (ref) => analysis.confirmStory(ref),
    'research.analysis.setAssumptionState': (ref) => analysis.setAssumptionState(ref, ref.assumptionId, ref.state),
    'research.analysis.recalculate': (ref) => analysis.recalculate(ref, ref.version),
    'research.analysis.decide': (ref) => analysis.decide(ref, ref.input)
  })
}
