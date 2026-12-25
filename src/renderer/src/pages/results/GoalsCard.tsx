import type { ResultsView } from '../../../../shared/types'
import { productHref } from '../../route'
import { Card, EmptyState, Hint } from '../../ui'
import { GoalProgressNote } from '../products/GoalTargetRow'

type ProductGoals = ResultsView['goals'][number]

/** One goal: what people should do, how success is measured, and how far it is. */
function GoalLine({ productId, goal }: { productId: string; goal: ProductGoals['goals'][number] }) {
  return (
    <div className="goal-line" data-testid={`goal-line-${goal.id}`}>
      <div>{goal.targetAction}</div>
      {goal.successMetrics.length > 0 && <Hint>Success measured by: {goal.successMetrics.join(', ')}</Hint>}
      {goal.notes && <Hint>{goal.notes}</Hint>}
      <GoalProgressNote productId={productId} goalId={goal.id} />
    </div>
  )
}

/** The promotion goals are read-only here; they are edited on the product's Goal tab. */
export function GoalsCard({ goals }: { goals: ResultsView['goals'] }) {
  const only = goals.length === 1 ? goals[0] : null
  // Results is the page of one product: its name is already in the header above, so a single product's goals do not repeat it (QA finding 44).
  const showName = goals.length > 1
  return (
    <Card title="Promotion goals" actions={<a href={productHref(only?.productId, 'goal')} data-testid="goals-edit-link">Edit on the Goal tab</a>}>
      {goals.length === 0 && <EmptyState title="Product not found">This product has no goals to show.</EmptyState>}
      <div className="rows">
        {goals.map(({ productId, productName, goals: productGoals }) => (
          <div key={productId} className="results-goal" data-testid={`goal-${productId}`}>
            {showName && <strong>{productName}</strong>}
            {productGoals.length === 0 ? (
              <div className="muted">No promotion goals set. <a href={productHref(productId, 'goal')}>Add one on the Goal tab.</a></div>
            ) : (
              productGoals.map((goal) => <GoalLine key={goal.id} productId={productId} goal={goal} />)
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}
