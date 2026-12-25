// The study a campaign came from: what was taken from it, and whether it says something else now.
import { ApiError } from '../../shared/api'
import type { CampaignRef, ResearchBasis } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import type { OutreachBase } from './base'

const same = (a: ResearchBasis): string => JSON.stringify([a.studyId, a.version, a.question, a.assumptions, a.conclusion])

export class OutreachStudy {
  constructor(private readonly base: OutreachBase) {}

  basis(productId: Id, studyId: Id): ResearchBasis {
    const { research, researchAnalysis } = this.base.core.services
    if (!research || !researchAnalysis) throw new ApiError('unavailable', 'The studies are not available.')
    const study = research.get({ productId, studyId }), analysis = researchAnalysis.view({ productId, studyId })
    const decision = [...analysis.decisions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    const conclusion = [decision?.decision, decision?.conclusionCorrection, analysis.current.insights?.summary.join('\n')].filter(Boolean).join('\n\n')
    return { studyId, version: study.version, question: study.question, assumptions: analysis.current.assumptions.filter((a) => a.inCurrentQuestion).map((a) => a.statement), conclusion: conclusion.slice(0, 6000), takenAt: this.base.store.now() }
  }
  /** What the study says now, when it changed and the owner did not keep the old version. */
  changed(ref: CampaignRef, taken: ResearchBasis | null, kept: string | null): ResearchBasis | null {
    if (!taken) return null
    try {
      const now = this.basis(ref.productId, taken.studyId), key = same(now)
      return key === same(taken) || key === kept ? null : now
    } catch {
      // The study was deleted: the campaign keeps what it took from it.
      return null
    }
  }
  choose(ref: CampaignRef, choice: 'accept' | 'keep'): void {
    const campaign = this.base.editable(ref)
    const now = this.changed(ref, campaign.research, campaign.researchKept)
    // What was seen and sent until now rests on the version it was done with, so that one is kept.
    if (now) this.base.store.setCampaign(ref, choice === 'accept' ? { research: now, researchKept: null, researchHistory: [...(campaign.researchHistory ?? []), { ...campaign.research!, replacedAt: now.takenAt }] } : { researchKept: same(now) })
    this.base.changed()
  }
}
