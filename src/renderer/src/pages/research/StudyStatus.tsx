import type { ResearchStudy } from '../../../../shared/research'
import { Badge } from '../../ui'
import { STAGE_LABELS } from './StudyForm'

/** Where the study stands: its stage, and whether it is paused or its summary is out of date. */
export function StudyStatus({ study }: { study: ResearchStudy }) {
  return (
    <div className="row">
      <Badge tone={study.stage === 'ended' ? 'neutral' : 'info'}>{STAGE_LABELS[study.stage]}</Badge>
      {study.paused && <Badge tone="warn">Paused</Badge>}
      {study.summaryStale && <Badge tone="warn">Summary needs review</Badge>}
    </div>
  )
}
