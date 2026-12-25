import type { ReactNode } from 'react'
import type { Id, Product } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { researchHref, type ResearchTab } from '../../route'
import { Button, EmptyState, ErrorNote, Hint, Loading } from '../../ui'
import { StudyForm } from './StudyForm'
import { StudyHead } from './StudyHead'
import { StudyNotices } from './StudyNotices'
import { StudySections } from './StudySections'
import { StudyTabs } from './StudyTabs'
import { studyMoves, useStorySelection, useStudyActions, useStudyData, useStudyScreen, type OpenStudy, type StudyActions } from './study-state'

export function StudyWorkspace({ product, studyId, tab }: { product: Product; studyId: Id; tab: ResearchTab }) {
  const ref = { productId: product.id, studyId }
  const data = useStudyData(ref)
  const screen = useStudyScreen()
  const actions = useStudyActions(ref, data.reloadAll)
  const selection = useStorySelection(data.analysis.data, screen.filters, screen.drilldown)

  const study = data.detail.data
  const back = (
    <Button variant="quiet" onClick={() => (window.location.hash = researchHref())} data-testid="research-back">
      All studies
    </Button>
  )
  if (data.detail.error) return <EmptyState title="Study unavailable" art="list" action={back}>This study could not be opened for the selected product.</EmptyState>
  if (!study) return <Loading what="Loading study" />
  if (screen.editing) {
    return (
      <StudyForm
        productId={product.id}
        study={screen.editing}
        onCancel={() => screen.setEditing(null)}
        onSaved={() => {
          screen.setEditing(null)
          screen.setSaved(true)
          data.reloadAll()
        }}
      />
    )
  }
  const moves = studyMoves(ref, study, screen, data.reloadAll)
  return <StudyCard product={product} back={back} open={{ study, tab, data, screen, selection, moves }} actions={actions} />
}

function StudyCard({ product, back, open, actions }: { product: Product; back: ReactNode; open: OpenStudy; actions: StudyActions }) {
  const { study, data, screen } = open
  const labelIssue = data.analysis.data?.labelIssue
  return (
    <div className="stack study-card" data-testid="research-card">
      <div className="row research-crumb-row">
        {back}
        <span className="muted small" translate="no">{product.name}</span>
      </div>

      <StudyHead product={product} open={open} actions={actions} />

      {screen.saved && <Hint role="status">Study changes saved.</Hint>}
      {actions.refreshing && <><Hint>Refreshing replies…</Hint><AiProgressPanel subject={study.id} /></>}
      <ErrorNote error={actions.error ?? data.analysis.error ?? data.evidence.error ?? data.replies.error} />

      {labelIssue && <Hint tone="warn">{labelIssue}</Hint>}

      <StudyNotices open={open} actions={actions} />
      <StudyTabs open={open} />
      <StudySections open={open} />
    </div>
  )
}
