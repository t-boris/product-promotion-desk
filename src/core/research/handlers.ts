// The API calls the research module answers, by subject: each hands its arguments to the service that does the work.
import { ApiError } from '../../shared/api'
import type { StudyRef } from '../../shared/research'
import type { Handlers } from '../api/router'
import type { Core } from '../core'
import type { ResearchAnalysis } from './analysis'
import type { ResearchCustomerAnswers } from './customer-answers'
import type { ResearchEvidence } from './evidence'
import type { ResearchExpansion } from './expansion'
import { canonicalAddress } from './intake'
import type { ResearchQuestions } from './questions'
import type { ResearchReplies } from './replies'
import type { ResearchSearch } from './search'
import type { ResearchStudies } from './studies'
import { translateEvidence } from './translate'

/** The services of the module, as `register` wires them. */
export interface ResearchServices {
  core: Core
  studies: ResearchStudies
  evidence: ResearchEvidence
  search: ResearchSearch
  customers: ResearchCustomerAnswers
  questions: ResearchQuestions
  replies: ResearchReplies
  analysis: ResearchAnalysis
  continuing: ResearchExpansion
}

/** Work that would spend the study's AI requests or change its stories waits while the research is continued (DEC-079). */
function notContinuing({ studies, continuing }: ResearchServices, ref: StudyRef): void {
  if (continuing.isRunning(studies.require(ref).id)) throw new ApiError('invalid_state', 'The research is being continued in this study. Wait until it finishes or press Stop.')
}

/** The studies themselves. */
function studyHandlers(services: ResearchServices): Handlers {
  const { studies, search } = services
  return {
    'research.list': ({ productId }) => studies.list(productId),
    'research.get': (ref) => studies.get(ref),
    'research.create': (input) => studies.create(input),
    'research.update': (ref) => studies.update(ref, ref.version, ref.changes),
    'research.setPaused': (ref) => studies.setPaused(ref, ref.paused),
    'research.delete': (ref) => {
      const study = studies.require(ref)
      notContinuing(services, ref)
      if (search.isRunning(study.id)) throw new ApiError('invalid_state', 'A search is running in this study. Wait until it finishes, then delete the study.')
      studies.remove(ref)
    },
    'research.cancelScheduled': (ref) => studies.cancelScheduled(ref, ref.opportunityId, ref.scheduledAt)
  }
}

/** The search plan of a study and its runs. */
function searchHandlers(services: ResearchServices): Handlers {
  const { search } = services
  return {
    'research.search': (ref) => search.view(ref),
    'research.search.save': (ref) => search.save(ref, ref.version, ref.plan),
    'research.search.run': (ref) => {
      notContinuing(services, ref)
      return search.run(ref, ref.version, ref.plan)
    },
    'research.search.retry': (ref) => {
      notContinuing(services, ref)
      return search.retry(ref, ref.runId, ref.index)
    }
  }
}

/** The questions to buyers and the threads they were asked in. */
function questionHandlers({ questions }: ResearchServices): Handlers {
  return {
    'research.questions': (ref) => questions.view(ref),
    'research.questions.save': (ref) => questions.save(ref, ref.questionVersion, ref.expectedDraftId, ref.draft),
    'research.questions.review': (ref) => questions.review(ref, ref.draftId),
    'research.questions.reject': (ref) => questions.reject(ref, ref.draftId),
    'research.questions.link': (ref) => questions.link(ref, ref.questionVersion, ref.channelId, ref.targetKey, ref.url)
  }
}

/** The answers in those threads and what is asked back. */
function replyHandlers({ replies, analysis, evidence }: ResearchServices): Handlers {
  return {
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
    'research.clarifications.reject': (ref) => replies.rejectClarification(ref, ref.clarificationId)
  }
}

/** The collected stories and what customers told the owner. */
function evidenceHandlers({ core, studies, evidence, customers }: ResearchServices): Handlers {
  return {
    // Reading and the owner's curation only. Records enter through ResearchEvidence.intake, which no screen can call.
    'research.evidence': (ref) => evidence.overview(ref),
    'research.evidence.setIncluded': (ref) => evidence.setIncluded(ref, ref.included),
    'research.evidence.translate': (ref) => translateEvidence(core, studies, evidence, ref),
    'research.evidence.correct': (ref) => evidence.correct(ref, ref.changes),
    'research.customerAnswers': (ref) => customers.list(ref),
    'research.customerAnswers.save': (ref) => customers.save(ref, ref.input),
    'research.customerAnswers.remove': (ref) => customers.remove(ref, ref.id)
  }
}

/** The counts, the conclusions and the decision. */
function analysisHandlers(services: ResearchServices): Handlers {
  const { analysis } = services
  return {
    'research.analysis': (ref) => analysis.view(ref),
    'research.analysis.review': (ref) => analysis.review(ref, ref.input),
    'research.analysis.confirmStory': (ref) => analysis.confirmStory(ref),
    'research.analysis.setAssumptionState': (ref) => analysis.setAssumptionState(ref, ref.assumptionId, ref.state),
    'research.analysis.recalculate': (ref) => {
      notContinuing(services, ref)
      return analysis.recalculate(ref, ref.version)
    },
    'research.analysis.decide': (ref) => analysis.decide(ref, ref.input)
  }
}

/** Continue research (DEC-079). */
function expansionHandlers({ continuing }: ResearchServices): Handlers {
  return {
    'research.expansion': (ref) => continuing.view(ref),
    'research.expansion.run': (ref) => continuing.run(ref, ref.version, ref.limits),
    'research.expansion.stop': (ref) => continuing.stop(ref)
  }
}

export function researchHandlers(services: ResearchServices): Handlers[] {
  return [studyHandlers(services), searchHandlers(services), questionHandlers(services), replyHandlers(services), evidenceHandlers(services), analysisHandlers(services), expansionHandlers(services)]
}
