// What the assistant knows about a product, as facts with stable ids. Their hash tells whether the product changed since the last first word,
// and a proposal put aside keeps the hashes of the facts it rested on.
import type { AssistantMemory } from '../../shared/assistant'
import type { Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import type { Core } from '../core'
import { approvedPositioning } from '../pipeline/positioning'
import { activeStrategyBrief } from '../pipeline/strategy'
import { sha256 } from '../pipeline/util'

export interface Fact {
  id: string
  text: string
}

const MAX_STUDIES = 8
const MAX_CLAIMS = 40
const MAX_CAMPAIGNS = 5

export const memoryFact = (id: Id): string => `memory.${id}`

/** The state of one study in words, with the numbers of the Research screen. */
function studyFact(core: Core, productId: Id, studyId: Id): string {
  const ref = { productId, studyId }
  const study = core.services.research!.require(ref)
  const view = core.services.researchAnalysis!.view(ref)
  const customers = core.services.researchCustomers!.list(ref).length
  const decision = view.decisions[0]
  return [
    `Study: ${oneLine(study.question, 400)}`,
    `Stage: ${study.stage}${study.paused ? ', paused' : ''}. Included public stories: ${view.current.sample.stories.evidenceIds.length}. Customer answers entered by the owner, counted apart: ${customers}.`,
    ...view.current.assumptions.filter((item) => item.inCurrentQuestion).map((item) =>
      `Assumption: ${item.statement} (state ${item.state}; stories for ${item.support.evidenceIds.length}, against ${item.counter.evidenceIds.length})`),
    study.changeCondition ? `Would change the owner's mind: ${oneLine(study.changeCondition, 500)}` : '',
    decision ? `Owner's decision (${decision.status}): ${oneLine(decision.decision, 400)}; next test: ${oneLine(decision.nextTest, 300)}` : 'No decision recorded.'
  ].filter(Boolean).join('\n')
}

export function productFacts(core: Core, productId: Id, memory: AssistantMemory[]): Fact[] {
  const product = core.repos.product(productId)
  const knowledge = core.services.knowledge
  const claims = knowledge && knowledge.activeVersionId(productId) !== null ? knowledge.approvedClaims(productId) : []
  const positioning = approvedPositioning(core, productId)
  const strategy = activeStrategyBrief(core, productId)
  const channels = core.repos.listChannels().filter((channel) => channel.productId === productId)
  const published = core.db.prepare("SELECT 1 FROM opportunities WHERE product_id = ? AND state = 'confirmed' LIMIT 1").get(productId) !== undefined
  const studies = core.services.research!.list(productId)
  const campaigns = core.services.outreach?.home(productId).campaigns ?? []
  const fact = (id: string, name: string, text: string): Fact => ({ id, text: `${name}: ${text || '(none yet)'}` })
  return [
    fact('product.description', `Product "${oneLine(product.name, 120)}"`, product.description?.trim().slice(0, 2000) ?? ''),
    fact('product.website', 'Website', product.websiteUrl ?? ''),
    fact('product.goals', 'Goals', product.goals.map((goal) => `${goal.targetAction} (measured by ${goal.successMetrics.join(', ') || 'nothing yet'})`).join('; ')),
    fact('product.passport', 'Approved statements', claims.slice(0, MAX_CLAIMS).map((claim) => `${claim.section}: ${oneLine(claim.text, 300)}`).join('; ')),
    fact('product.positioning', 'Approved positioning', positioning ? JSON.stringify(positioning).slice(0, 2000) : ''),
    fact('product.strategy', 'Chosen strategy', strategy ? JSON.stringify(strategy).slice(0, 2000) : ''),
    fact('channels', 'Channels', channels.map((channel) => `${channel.platform} ${channel.target}`).join(', ')),
    fact('posts', 'Published posts', published ? 'some posts were published' : ''),
    ...(studies.length ? studies.slice(0, MAX_STUDIES).map((study) => ({ id: `research.study.${study.id}`, text: studyFact(core, productId, study.id) }))
      : [fact('research.studies', 'Studies', '')]),
    // Counts only: no company, person or letter is told to the AI here.
    ...campaigns.slice(0, MAX_CAMPAIGNS).map((item) => fact(`outreach.campaign.${item.id}`, `Campaign with companies "${oneLine(item.title, 120)}"`,
      `question: ${oneLine(item.question, 300)}; state: ${item.state}; companies: ${item.companies}; companies that answered: ${item.replied}`)),
    ...memory.map((entry) => ({ id: memoryFact(entry.id), text: `The owner said: ${entry.text}` }))
  ]
}

export const factHash = (fact: Fact): string => sha256(fact.text)
export const factsKey = (facts: Fact[]): string => sha256(JSON.stringify(facts.map((fact) => [fact.id, factHash(fact)])))
