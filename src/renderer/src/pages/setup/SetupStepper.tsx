import { SiteVisitsCard } from '../products/SiteVisitsCard'
import type { ReactNode } from 'react'
import { strategyById, type ProductStrategyView } from '../../../../shared/promotion-strategies'
import type { PassportView, PositioningView } from '../../../../shared/types'
import { OVERVIEW_HREF, setupHref, type SetupTab } from '../../route'
import { useQuery } from '../../hooks'
import { AnalysisTab } from '../products/AnalysisTab'
import { AudienceWordsTab } from '../products/AudienceWordsTab'
import { PositioningTab } from '../products/PositioningTab'
import { StrategyTab } from '../products/StrategyTab'
import { GoalTab } from '../products/GoalTab'
import type { LaunchStage } from '../products/launch-path'
import { PassportTab } from '../products/PassportTab'
import { SourcesTab } from '../products/SourcesTab'
import { setupFacts, setupSteps, type PositioningState, type SetupStep, type StrategyStepState } from './setup-steps'
import './setup.css'

const go = (hash: string): void => {
  window.location.hash = hash
}

/** What the open step shows below its row. */
const STEP_BODY: Record<SetupTab, (view: PassportView) => ReactNode> = {
  sources: (view) => <SourcesTab view={view} />,
  passport: (view) => <PassportTab view={view} onOpenAnalysis={() => go(setupHref('analysis'))} />,
  analysis: (view) => <AnalysisTab view={view} />,
  positioning: (view) => <PositioningTab product={view.product} />,
  strategy: (view) => <StrategyTab product={view.product} />,
  words: (view) => <AudienceWordsTab product={view.product} />,
  goal: (view) => (
    <>
      <GoalTab product={view.product} onOpenResults={() => go(OVERVIEW_HREF)} />
      <SiteVisitsCard product={view.product} />
    </>
  )
}

/** Where the positioning stands; nothing while it is not loaded. */
function positioningState(positioning: PositioningView | undefined): PositioningState | undefined {
  if (!positioning) return undefined
  if (positioning.proposed) return 'proposed'
  return positioning.approved ? 'approved' : 'none'
}

/** Where the strategy stands; nothing while it is not loaded. */
function strategyState(strategy: ProductStrategyView | undefined): StrategyStepState | undefined {
  if (!strategy) return undefined
  return { activeName: strategyById(strategy.activeId)?.name ?? null, hasProposal: strategy.proposed !== null }
}

/**
 * The row of a step. The name of the button is the step's title; what is in the step and "Next" are its description, so a screen reader and a
 * UI test tool find "Passport", not a sentence.
 */
function StepHead({ step, open, panel }: { step: SetupStep; open: boolean; panel: string }) {
  return (
    <button
      type="button"
      className="setup-step-head"
      aria-expanded={open}
      aria-controls={open ? panel : undefined}
      aria-current={open ? 'step' : undefined}
      aria-labelledby={`setup-step-title-${step.id}`}
      aria-describedby={`setup-step-summary-${step.id}${step.state === 'current' ? ` setup-step-next-${step.id}` : ''}`}
      onClick={() => go(setupHref(step.id))}
      data-testid={`product-tab-${step.id}`}
    >
      <span className="setup-step-mark" aria-hidden="true" />
      <span className="setup-step-title" id={`setup-step-title-${step.id}`}>
        {step.label}
      </span>
      <span className={`setup-step-summary ${step.tone}`} id={`setup-step-summary-${step.id}`} data-testid={`setup-step-summary-${step.id}`}>
        {step.summary}
      </span>
      {step.state === 'current' && (
        <span className="launch-next" id={`setup-step-next-${step.id}`}>
          Next
        </span>
      )}
    </button>
  )
}

/** One step: its row, and below it, while the step is open, the tab it always was. */
function StepItem({ step, open, view }: { step: SetupStep; open: boolean; view: PassportView }) {
  const panel = `setup-step-panel-${step.id}`
  return (
    <li className={`setup-step ${step.state}${open ? ' open' : ''}`} data-testid={`setup-step-${step.id}`} data-state={step.state}>
      <StepHead step={step} open={open} panel={panel} />
      {open && (
        <div className="setup-step-body" id={panel} role="region" aria-label={`${step.label} step`}>
          {STEP_BODY[step.id](view)}
        </div>
      )}
    </li>
  )
}

/**
 * The launch path of Setup as a vertical stepper (DEC-037, phase C4): Sources, Passport, Analysis and Goal, one step open at a time, the open
 * one named by the address (`#/setup/<tab>`). A step is a row (its mark, its title, one line of what is in it, "Next" on the one the
 * launch path points at); the step that is open shows the tab it always was, below its row. The state of a step is the launch path's, so
 * the stepper, the path on the Inbox and the filled button name one next step (BUG-064, BUG-065).
 */
export function SetupStepper({ view, stages, open }: { view: PassportView; stages: LaunchStage[]; open: SetupTab }) {
  // Positioning, strategy and the audience's words are kept apart from the passport: their one-line summaries are read here.
  const positioning = useQuery('positioning.get', { productId: view.product.id }, ['products'])
  const strategy = useQuery('strategy.get', { productId: view.product.id }, ['products'])
  const words = useQuery('words.list', { productId: view.product.id }, ['products'])
  const steps = setupSteps(stages, {
    ...setupFacts(view),
    positioning: positioningState(positioning.data),
    strategy: strategyState(strategy.data),
    words: words.data?.entries.length
  })
  return (
    <ol className="setup-steps" aria-label="Setup steps" data-testid="setup-steps">
      {steps.map((step) => (
        <StepItem key={step.id} step={step} open={step.id === open} view={view} />
      ))}
    </ol>
  )
}
