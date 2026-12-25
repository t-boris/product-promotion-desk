import { useEffect, useState } from 'react'
import type { GoalIdea, Id, Product, PromotionGoal } from '../../../../shared/types'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { Button, Card, Hint, More } from '../../ui'
import { GoalCard } from './GoalCard'
import { GoalIdeas } from './GoalIdeas'
import { fieldsFromIdea } from './goal-ideas'
import type { Prefill } from './use-goal-form'

/** The goals on screen: the list, the goal saved last, and the card of a new goal. */
function useGoalList(product: Product) {
  // The list is taken from every save and removal at once, so the screen does not wait for the product to reload.
  const [goals, setGoals] = useState<PromotionGoal[]>(product.goals)
  useEffect(() => setGoals(product.goals), [product.goals])
  // A new goal is written in a card of its own and joins the list when it is saved. With no goal at all, that card is already open.
  const [adding, setAdding] = useState(false)
  // The goal saved last. Only its card shows the confirmation, so the owner sees one message and not one per card; a new goal's card is
  // replaced by the card of the stored goal, which is why this lives here and not in the card.
  const [savedId, setSavedId] = useState<Id | null>(null)
  const changed = (next: Product, savedGoalId: Id | null): void => {
    setGoals(next.goals)
    setSavedId(savedGoalId)
  }
  const added = (next: Product): void => {
    changed(next, next.goals.find((g) => !goals.some((known) => known.id === g.id))?.id ?? null)
    setAdding(false)
  }
  const edited = (goalId: Id): void => setSavedId((id) => (id === goalId ? null : id))
  return { goals, savedId, changed, added, edited, showNew: adding || goals.length === 0, setAdding }
}

function GoalIntro({ productName }: { productName: string }) {
  return (
    <>
      <Hint tone="strong">What should a person do after they meet {productName}? Each goal is a note kept with the product and shown on the Overview next to the platforms’ numbers.</Hint>
      <More label="What a goal does and does not do">
        <Hint>A goal is the one thing you want people to do, and how you will judge it.</Hint>
        <Hint>The AI sees your goals when it plans a channel; they do not change the replies and posts it drafts, and they do not count sign-ups or purchases: the app has no access to your own site’s data.</Hint>
        <Hint>A saved goal can get a number and a date: the app then counts what it can count itself (posts and replies sent, likes and comments under them, people added) and shows how far it is.</Hint>
      </More>
    </>
  )
}

/**
 * The promotion goals (REQ-006, DEC-012): what a person should do after meeting the product, and how the owner judges it. A product
 * can have several. They are kept with the product and shown on the Overview, and the AI sees them when it plans a channel; they do
 * not change the replies and posts it drafts and do not measure conversions. The AI proposes one goal at a time and can write or
 * improve each field; the owner always saves the goal.
 */
export function GoalTab({ product, onOpenResults }: { product: Product; onOpenResults: () => void }) {
  const { goals, savedId, changed, added, edited, showNew, setAdding } = useGoalList(product)
  // "Use this" on an idea: opens the new goal's card and hands it the idea's text. Ideas need the approved passport; writing a field does not.
  const ideaHelp = useAssistBlock({ productId: product.id, needsPassport: true })
  const fieldHelp = useAssistBlock({ productId: product.id, needsPassport: false })
  const [prefill, setPrefill] = useState<Prefill | null>(null)
  const useIdea = (idea: GoalIdea): void => {
    setAdding(true)
    setPrefill({ fields: fieldsFromIdea(idea) })
  }
  // What the card of a stored goal and the card of a new one have in common.
  const shared = { productId: product.id, fieldBlock: fieldHelp.blocked, onOpenResults }

  return (
    <Card title="Promotion goals">
      <div className="stack">
        <GoalIntro productName={product.name} />
        <GoalIdeas productId={product.id} blocked={ideaHelp.blocked} engineLabel={ideaHelp.engineLabel} onUse={useIdea} />
        <div className="rows">
          {goals.map((goal, index) => (
            <GoalCard key={goal.id} {...shared} goal={goal} heading={`Goal ${index + 1}`} saved={goal.id === savedId} onEdit={() => edited(goal.id)} onChanged={changed} />
          ))}
          {showNew && (
            <GoalCard
              key="new"
              {...shared}
              goal={null}
              heading={`Goal ${goals.length + 1}`}
              saved={false}
              prefill={prefill}
              onPrefillTaken={() => setPrefill(null)}
              onEdit={() => undefined}
              onChanged={added}
              onCancel={goals.length > 0 ? () => setAdding(false) : undefined}
            />
          )}
        </div>
        {!showNew && (
          <div className="row">
            <Button onClick={() => setAdding(true)} data-testid="goal-add">
              Add a goal
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}
