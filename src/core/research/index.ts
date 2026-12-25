import type { Core } from '../core'
import { ResearchAnalysis } from './analysis'
import { ResearchCustomerAnswers } from './customer-answers'
import { ResearchEvidence } from './evidence'
import { ResearchExpansion } from './expansion'
import { researchHandlers } from './handlers'
import { ResearchInsightReader } from './insights'
import { ResearchQuestions } from './questions'
import { ResearchReplies } from './replies'
import { ResearchSearch } from './search'
import { ResearchStudies } from './studies'

export function register(core: Core): void {
  const studies = new ResearchStudies(core)
  const evidence = new ResearchEvidence(core, studies)
  const search = new ResearchSearch(core, studies, evidence)
  const customers = new ResearchCustomerAnswers(core, studies)
  const questions = new ResearchQuestions(core, studies, evidence)
  const replies = new ResearchReplies(core, studies, evidence)
  // The reading of the stories is told which gaps the last continued research searched for in vain. The run is made after the reading
  // and the reading asks only when it reads, by then the run exists.
  const analysis = new ResearchAnalysis(core, studies, evidence, new ResearchInsightReader(core, studies, evidence, (study) => continuing.done(study)))
  const continuing: ResearchExpansion = new ResearchExpansion(core, studies, evidence, search, analysis)
  core.services.researchAnalysis = analysis
  core.services.researchQuestions = questions
  core.services.researchReplies = replies
  core.services.researchSearch = search
  core.services.researchCustomers = customers
  core.services.research = studies
  core.services.researchEvidence = evidence
  evidence.minimizeAfterUpgrade()
  const services = { core, studies, evidence, search, customers, questions, replies, analysis, continuing }
  for (const handlers of researchHandlers(services)) core.router.register(handlers)
}
