import type { Evidence, EvidenceCorrections, LabelReviewInput, StudyDetail } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'

/** What the owner can change in a collected story. `correctMeta` and `reviewLabel` give true when the change was saved. */
export function useAnswerActions(study: StudyDetail, onReload: () => void) {
  const ref = { productId: study.productId, studyId: study.id }

  const [setIncluded, including] = useAction(async (item: Evidence, included: boolean) => {
    await call('research.evidence.setIncluded', { ...ref, evidenceId: item.id, included })
    onReload()
  })

  const [correctMeta, correctingMeta] = useAction(async (item: Evidence, changes: EvidenceCorrections) => {
    await call('research.evidence.correct', { ...ref, evidenceId: item.id, changes })
    onReload()
    return true
  })

  const [reviewLabel, reviewing] = useAction(async (evidenceId: Id, input: LabelReviewInput) => {
    await call('research.analysis.review', { ...ref, evidenceId, input })
    onReload()
    return true
  })

  const [confirmStory, confirming] = useAction(async (evidenceId: Id) => {
    await call('research.analysis.confirmStory', { ...ref, evidenceId })
    onReload()
  })

  return {
    setIncluded,
    correctMeta,
    reviewLabel,
    confirmStory,
    busy: including.busy || correctingMeta.busy || reviewing.busy || confirming.busy,
    error: including.error ?? correctingMeta.error ?? reviewing.error
  }
}

export type AnswerActions = ReturnType<typeof useAnswerActions>
