import { useCallback, useLayoutEffect, useState, type ComponentProps } from 'react'
import { platformLabel } from '../../../../shared/post-format'
import type { Id, PostGroupCard, PostVersion } from '../../../../shared/types'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Hint, formatTime, useMainVariant } from '../../ui'
import { LOCKED_STATES } from './labels'
import {
  BUSY_WORD,
  RESULT_LABEL,
  approveAllLabel,
  channelCount,
  groupMain,
  groupRemovalQuestion,
  groupStamp,
  groupTitle,
  hasWarnings,
  openVersions,
  reasonBeside,
  resultsHeadline,
  sendAllLabel,
  sendBlocker,
  startOverQuestion,
  stepBlocker,
  stepLabel,
  versionLabel,
  wayLine,
  type GroupMain,
  type GroupState
} from './post-group'
import { PostGroupSchedule } from './PostGroupSchedule'
import { removalWords } from './removal-words'
import { ReviewCard } from './ReviewCard'
import { useGroupSteps, type GroupSteps, type Report } from './use-group-steps'

/**
 * "One post, several channels" (DEC-032): the groups of the product, each as a card with its steps and, under it, its versions as ordinary
 * review cards. A group offers its main action ("Approve all" or "Send all now") the way a card does, so the screen keeps one filled button.
 */
export function PostGroupSection({ groups, error, isOwner, onMainAction }: { groups: PostGroupCard[]; error: string | null; isOwner: (id: Id) => boolean; onMainAction: (id: Id, offering: boolean) => void }) {
  if (groups.length === 0 && !error) return null
  return (
    <section className="review-section" data-testid="post-groups">
      <h2>One post, several channels</h2>
      <ErrorNote error={error} />
      <div className="review-list">
        {groups.map((card) => (
          <PostGroupBox key={card.group.id} card={card} primaryAction={isOwner(card.group.id)} onMainAction={onMainAction} />
        ))}
      </div>
    </section>
  )
}

export function PostGroupBox({ card, primaryAction, onMainAction }: { card: PostGroupCard; primaryAction: boolean; onMainAction: (id: Id, offering: boolean) => void }) {
  const { group, versions } = card
  const steps = useGroupSteps(group.id, versions)
  const { unsavedIds, onDirty } = useUnsavedVersions()
  const [scheduleAt, setScheduleAt] = useState('')
  const resting = useMainVariant()

  const main = groupMain(versions)
  const offers = main !== null
  useLayoutEffect(() => {
    onMainAction(group.id, offers)
    return () => onMainAction(group.id, false)
  }, [group.id, offers, onMainAction])

  const working = steps.running !== null
  const state: GroupState = { working, unsaved: versions.filter((v) => unsavedIds.has(v.card.opportunity.id)).map((v) => versionLabel(v.card)) }

  return (
    <div className="post-group" data-testid={`post-group-${group.id}`}>
      <Card className="post-group-card">
        <GroupHead card={card} />
        <div className="review-body">
          <GroupProgress steps={steps} versions={versions} />
          {main === null ? (
            <Hint data-testid="group-done">Nothing is left to approve or send here.</Hint>
          ) : (
            <>
              <PostGroupSchedule versions={versions} state={state} steps={steps} scheduleAt={scheduleAt} onScheduleAt={setScheduleAt} />
              <GroupButtons versions={versions} state={state} steps={steps} main={main} filled={primaryAction && resting === 'primary'} />
            </>
          )}
        </div>
      </Card>
      <div className="post-group-versions">
        {versions.map((version) => (
          <ReviewCard
            key={version.card.opportunity.id}
            card={version.card}
            collapsible
            defaultOpen={version.card.opportunity.state !== 'confirmed'}
            onDirty={onDirty}
            frozen={working}
            tags={<VersionTags version={version} />}
            notes={<VersionNotes version={version} disabled={working} onStartOver={() => void steps.startOver(version.card.opportunity.id)} />}
          />
        ))}
      </div>
    </div>
  )
}

/** The name of the group, how many channels it goes to, and when it was made. */
function GroupHead({ card }: { card: PostGroupCard }) {
  return (
    <div className="post-group-head">
      <div className="post-group-title">
        <strong data-testid="group-title">{groupTitle(card.group)}</strong>
        <Badge tone="info">{channelCount(card.versions.length)}</Badge>
      </div>
      <span className="post-group-when">{formatTime(card.group.createdAt)}</span>
    </div>
  )
}

/** The versions are ordinary cards that own their editors; each says when it holds changes that are not saved. */
function useUnsavedVersions(): { unsavedIds: ReadonlySet<Id>; onDirty: (id: Id, on: boolean) => void } {
  const [unsavedIds, setUnsavedIds] = useState<ReadonlySet<Id>>(() => new Set())
  const onDirty = useCallback((id: Id, on: boolean) => {
    setUnsavedIds((prev) => {
      if (prev.has(id) === on) return prev
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  return { unsavedIds, onDirty }
}

/** The step that is running, in words; why the last one failed; and what the last one reported, while the group is still as it left it. */
function GroupProgress({ steps, versions }: { steps: GroupSteps; versions: readonly PostVersion[] }) {
  const { running, error, report } = steps
  return (
    <>
      {running !== null && (
        <p className="hint strong group-step" role="status" data-testid="group-step">
          {stepLabel(running, versions)}
        </p>
      )}
      <ErrorNote error={error} />
      {report?.stamp === groupStamp(versions) && <GroupReport report={report} />}
    </>
  )
}

/** The button of one step of the group; while that step runs, the button says so. */
function StepButton({ step, running, label, ...button }: { step: GroupMain | 'adapt'; running: GroupSteps['running']; label: string } & Omit<ComponentProps<typeof Button>, 'children'>) {
  return <Button {...button}>{running === step ? BUSY_WORD[step] : label}</Button>
}

/** The buttons of the group: "Adapt with AI", "Send all now", "Approve all" while something waits for it, and "Delete". `filled`: the main one is the screen's filled button. */
function GroupButtons({ versions, state, steps, main, filled }: { versions: readonly PostVersion[]; state: GroupState; steps: GroupSteps; main: GroupMain; filled: boolean }) {
  const approveBlock = stepBlocker(state)
  const sendBlock = sendBlocker(versions, state)
  const reason = reasonBeside(approveBlock, sendBlock)
  // The group deletes as a post does: the same word.
  const removal = removalWords('standalone').label
  const variantOf = (action: GroupMain): 'primary' | 'secondary' => (main === action && filled ? 'primary' : 'secondary')

  const sendButton = (
    <StepButton step="send" running={steps.running} label={sendAllLabel(versions)} variant={variantOf('send')} onClick={() => void steps.send()} disabled={state.working || sendBlock !== null} data-testid="group-send" />
  )
  return (
    <div className="review-actions" data-testid="group-buttons">
      <div className="review-actions-main">
        {reason && (
          <span className="muted small" data-testid="group-reason">
            {reason}
          </span>
        )}
        <StepButton step="adapt" running={steps.running} label="Adapt with AI" variant="secondary" icon="sparkles" onClick={() => void steps.adapt()} disabled={state.working || approveBlock !== null} data-testid="group-adapt" />
        {main === 'approve' ? (
          <>
            {sendButton}
            <StepButton step="approve" running={steps.running} label={approveAllLabel(versions)} variant={variantOf('approve')} onClick={() => void steps.approve()} disabled={state.working || approveBlock !== null} data-testid="group-approve" />
          </>
        ) : (
          sendButton
        )}
      </div>
      {openVersions(versions).length > 0 && (
        <div className="review-actions-side">
          <ConfirmAction label={removal} variant="quiet" className="danger" question={groupRemovalQuestion} confirmLabel={removal} onConfirm={steps.remove} disabled={state.working} testId="group-delete" confirmTestId="group-delete-confirm" />
        </div>
      )}
    </div>
  )
}

function GroupReport({ report }: { report: Report }) {
  return (
    <div className={`note ${hasWarnings(report.results) ? 'warn' : 'good'}`} role="status" data-testid="group-results">
      <div className="group-results-body">
        <strong>{resultsHeadline(report.step, report.results)}</strong>
        <ul className="group-results-list">
          {report.results.map((r) => (
            <li key={r.opportunityId} data-status={r.status} data-testid={`group-result-${r.opportunityId}`}>
              <strong>{r.channelLabel}</strong>
              <span className={`group-result-status ${r.status}`}>{RESULT_LABEL[r.status]}</span>
              <span className="group-result-reason">{r.scheduledAt ? `Scheduled for ${formatTime(r.scheduledAt)}.` : r.reason}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** The platform of the version and whether the owner changed it by hand. */
function VersionTags({ version }: { version: PostVersion }) {
  return (
    <>
      <Badge>{platformLabel(version.card.channelPlatform)}</Badge>
      {version.edited && <Badge tone="info">Edited by you</Badge>}
    </>
  )
}

/**
 * What the owner reads with the version before deciding: how it goes out, and what the platform will refuse. A version that is out has
 * neither. One the owner changed by hand is left alone by "Adapt with AI"; "Start over" asks the AI again for this one (after asking first).
 */
function VersionNotes({ version, disabled, onStartOver }: { version: PostVersion; disabled: boolean; onStartOver: () => void }) {
  if (LOCKED_STATES.includes(version.card.opportunity.state)) return null
  return (
    <div className="version-notes" data-testid="version-notes">
      <p className="hint" data-testid="version-way">
        {wayLine(version.way)}
      </p>
      {version.problems.map((problem) => (
        <p key={problem} className="hint warn" data-testid="version-problem">
          {problem}
        </p>
      ))}
      {version.edited && (
        <div className="version-edited">
          <span className="hint">You changed this version by hand, so “Adapt with AI” leaves it as it is.</span>
          <ConfirmAction
            label="Start over with the AI"
            icon="sparkles"
            variant="secondary"
            question={startOverQuestion}
            confirmLabel="Replace my changes"
            onConfirm={onStartOver}
            disabled={disabled}
            testId="version-start-over"
            confirmTestId="version-start-over-confirm"
          />
        </div>
      )}
    </div>
  )
}
