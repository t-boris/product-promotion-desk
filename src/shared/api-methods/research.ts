import type {
  AnalysisView, AssumptionState, CustomerAnswer, CustomerAnswerInput, DecisionStatus, Evidence, EvidenceCorrections, EvidenceRef, EvidenceView,
  ExpansionView, LabelReviewInput, ManualReplyLinkInput, NewStudy, ResearchDraftInput, ResearchQuestionsView, ResearchRepliesView, ResearchStudy,
  ResearchTranslation, SearchPlan, SearchView, StudyChanges, StudyDetail, StudyRef
} from '../research'
import type { Id, IsoTime } from '../types'

/** Buyer studies: search, questions, replies, evidence and analysis. */
export interface ResearchMethods {
  /** Buyer studies (REQ-018). An account never determines the product of a study. */
  'research.list': [{ productId: Id }, ResearchStudy[]]
  'research.get': [StudyRef, StudyDetail]
  'research.create': [NewStudy, StudyDetail]
  'research.update': [StudyRef & { changes: StudyChanges; version: number }, StudyDetail]
  'research.setPaused': [StudyRef & { paused: boolean }, StudyDetail]
  /** Deletes the study with everything collected in it. Nothing on any site is touched. */
  'research.delete': [StudyRef, void]
  'research.cancelScheduled': [StudyRef & { opportunityId: Id; scheduledAt: IsoTime }, StudyDetail]
  'research.search': [StudyRef, SearchView]
  'research.search.save': [StudyRef & { version: number; plan: SearchPlan }, SearchView]
  'research.search.run': [StudyRef & { version: number; plan: SearchPlan }, SearchView]
  'research.search.retry': [StudyRef & { runId: Id; index: number }, SearchView]
  'research.questions': [StudyRef, ResearchQuestionsView]
  'research.questions.save': [StudyRef & { questionVersion: number; expectedDraftId: Id | null; draft: ResearchDraftInput }, ResearchQuestionsView]
  'research.questions.review': [StudyRef & { draftId: Id }, ResearchQuestionsView]
  'research.questions.reject': [StudyRef & { draftId: Id }, ResearchQuestionsView]
  'research.questions.link': [StudyRef & { questionVersion: number; channelId: Id; targetKey: string; url: string }, ResearchQuestionsView]
  'research.replies': [StudyRef, ResearchRepliesView]
  'research.replies.refresh': [StudyRef & { linkedThreadId?: Id }, ResearchRepliesView]
  'research.replies.attachManualLink': [StudyRef & { input: ManualReplyLinkInput }, ResearchRepliesView]
  'research.clarifications.save': [StudyRef & { linkedThreadId: Id; targetMessageId: Id; expectedDraftId: Id | null; text: string }, ResearchRepliesView]
  'research.clarifications.review': [StudyRef & { clarificationId: Id }, ResearchRepliesView]
  'research.clarifications.reject': [StudyRef & { clarificationId: Id }, ResearchRepliesView]
  'research.evidence': [StudyRef, EvidenceView]
  'research.evidence.setIncluded': [EvidenceRef & { included: boolean }, Evidence]
  'research.evidence.translate': [EvidenceRef, ResearchTranslation]
  'research.evidence.correct': [EvidenceRef & { changes: EvidenceCorrections }, Evidence]
  /** What customers told the owner in person: entered by the owner, counted apart from the public stories. */
  'research.customerAnswers': [StudyRef, CustomerAnswer[]]
  'research.customerAnswers.save': [StudyRef & { input: CustomerAnswerInput }, CustomerAnswer[]]
  'research.customerAnswers.remove': [StudyRef & { id: Id }, CustomerAnswer[]]
  'research.analysis': [StudyRef, AnalysisView]
  'research.analysis.review': [EvidenceRef & { input: LabelReviewInput }, AnalysisView]
  /** Confirms every AI label of one story that the owner has not reviewed: the story was looked at and found right. */
  'research.analysis.confirmStory': [EvidenceRef, AnalysisView]
  'research.analysis.setAssumptionState': [StudyRef & { assumptionId: Id; state: AssumptionState | null }, AnalysisView]
  'research.analysis.recalculate': [StudyRef & { version: number }, AnalysisView]
  'research.expansion': [StudyRef, ExpansionView]
  'research.expansion.run': [StudyRef & { version: number; limits: { iterations: number; requests: number } }, ExpansionView]
  'research.expansion.stop': [StudyRef, ExpansionView]
  'research.analysis.decide': [StudyRef & { input: { expectedDecisionId: Id | null; snapshotId: Id | null; status: DecisionStatus; decision: string; nextTest: string; conclusionCorrection?: string } }, AnalysisView]
}
