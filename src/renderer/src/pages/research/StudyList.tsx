import type { ReactNode } from 'react'
import type { ResearchStudy } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { usePaging } from '../../list-paging'
import { Button, Card, EmptyState, ErrorNote, Hint, Loading, formatTime } from '../../ui'
import { ShowMore } from '../ShowMore'
import { StudyStatus } from './StudyStatus'

export function StudyList({
  studies,
  error,
  onOpen,
  onNew
}: {
  studies: ResearchStudy[] | undefined
  error: string | null
  onOpen: (id: Id) => void
  onNew: () => void
}) {
  const add = (
    <Button variant="primary" icon="plus" onClick={onNew} data-testid="research-new">
      New study
    </Button>
  )
  if (error) return <ErrorNote error={error} />
  if (!studies) return <Loading what="Loading studies" />
  if (!studies.length) {
    return (
      <EmptyState title="No studies yet" art="list" action={add}>
        Start with a question about your buyers. You can add the audience and the decision later.
      </EmptyState>
    )
  }
  return <StudyTable studies={studies} add={add} onOpen={onOpen} />
}

/** The studies of the product, a page at a time like every long list of the application. */
function StudyTable({ studies, add, onOpen }: { studies: ResearchStudy[]; add: ReactNode; onOpen: (id: Id) => void }) {
  const paged = usePaging(studies, '')
  return (
    <div className="stack">
      <Card title="Studies" actions={add}>
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Studies">
          <table className="table study-list" data-testid="research-list">
            <thead>
              <tr>
                <th>Question</th>
                <th>Stage</th>
                <th className="study-count">New replies</th>
                <th>Last update</th>
              </tr>
            </thead>
            <tbody>
              {paged.visible.map((study) => (
                <tr key={study.id}>
                  <td>
                    <button className="link-btn" translate="no" onClick={() => onOpen(study.id)}>
                      {study.question}
                    </button>
                  </td>
                  <td><StudyStatus study={study} /></td>
                  <td className="study-count">{study.newReplies}</td>
                  <td className="muted">{formatTime(study.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="research-list-more" />
      </Card>
      <Hint>
        Studies belong to this product only. A study of another product is never listed here, even when it shares an account.
      </Hint>
    </div>
  )
}
