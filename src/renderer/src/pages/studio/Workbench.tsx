import { useId, type ReactNode } from 'react'
import type { AngleStatus, SessionAsk, StudioMaterial, StudioSessionDetail } from '../../../../shared/studio'
import type { Blocked } from '../../assist/block'
import { AiProgressPanel } from '../../AiProgress'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction, useQuery } from '../../hooks'
import { postFromIdeaHref, postFromSessionHref, postHref } from '../../route'
import { ErrorNote, Loading, SegmentedControl } from '../../ui'
import { AngleCard } from './AngleCard'
import { MaterialPanel } from './MaterialPanel'
import { openReel } from './reel/start-reel'
import { SeriesList } from './SeriesList'
import { SeriesPanel } from './SeriesPanel'
import { KeptAngles, Thread, type DrawAngle } from './WorkbenchAngles'
import { BackToIdeas, ChosenAngle, WorkbenchHead } from './WorkbenchHead'
import { WorkbenchTalk } from './WorkbenchTalk'
import { isSessionOf, titleOf, useFreshSession, useOpenedSession, useSessionSeries, useTalk } from './workbench-state'
import { canTickCross, chosenOf, keptOf, toggleCross, viewOptions, type WorkbenchView as View } from './workbench-view'

/** The progress of the AI's runs about one session (the subject the core gives them, session-prompt.ts). */
const sessionSubject = (sessionId: string): string => `studio-session:${sessionId}`

type KnownPlatforms = readonly { platform: string; label: string }[]

interface WorkbenchViewProps {
  session: StudioSessionDetail
  view: View
  text: string
  /** The angles ticked for a cross. */
  selected: readonly string[]
  /** The AI is answering. */
  busy: boolean
  /** A keep, a drop or a choice is being saved: the cards wait. */
  acting?: boolean
  blocked: Blocked | null
  error: string | null
  progress?: ReactNode
  /** The panel of a new series while it is open, and the series made from this session. */
  series?: ReactNode
  /** The panel of a new series is open: its own button is the filled one. */
  planning?: boolean
  knownPlatforms: KnownPlatforms
  /** The Studio without a workbench: at a narrow width this is the way back to the ideas. */
  backHref: string
  makeHref: string
  /** Opens the page of an AI video made from the session; without it the workbench offers none. */
  onMakeVideo?: () => void
  /** Opens the panel of a new series; without it the workbench offers none. */
  onPlan?: () => void
  onView: (view: View) => void
  onText: (text: string) => void
  onSay: (ask: SessionAsk) => void
  onCross: () => void
  onClearSelection: () => void
  onSelect: (angleId: string) => void
  onStatus: (angleId: string, status: AngleStatus) => void
  onChoose: (angleId: string | null) => void
}

/**
 * The workbench as it is drawn: the header (what is developed, the posts made from it, the way back, "Make the post" and "Plan a series"), the
 * panel of a new series and the series already made, the chosen angle pinned under them, the two views
 * (the conversation with the AI's angle cards inline, or the kept angles side by side), and under them the quick asks, the field and Send. It
 * holds nothing: the container below asks the core and keeps what is typed.
 */
export function WorkbenchView({ acting = false, planning = false, ...props }: WorkbenchViewProps) {
  const { session, view, selected, busy } = props
  const id = useId()
  const card: DrawAngle = (angle, aligned = false) => (
    <AngleCard
      key={angle.id}
      angle={angle}
      aligned={aligned}
      chosen={session.chosenAngleId === angle.id}
      selected={selected.includes(angle.id)}
      selectable={canTickCross(selected, angle.id) && !busy}
      busy={busy || acting}
      knownPlatforms={props.knownPlatforms}
      onStatus={(status) => props.onStatus(angle.id, status)}
      onSelect={() => props.onSelect(angle.id)}
      onChoose={(use) => props.onChoose(use ? angle.id : null)}
    />
  )
  return (
    <section className="studio-work" aria-labelledby={`${id}-title`} data-testid="studio-workbench">
      <WorkbenchHead session={session} titleId={`${id}-title`} planning={planning} acting={acting} backHref={props.backHref} makeHref={props.makeHref} onMakeVideo={props.onMakeVideo} onPlan={props.onPlan} />

      {props.series}

      <ChosenAngle chosen={chosenOf(session)} disabled={busy || acting} onClear={() => props.onChoose(null)} />

      <SegmentedControl label="Show" name={`${id}-view`} options={viewOptions(session)} value={view} onChange={props.onView} testIdPrefix="workbench-view" />

      {view === 'thread' ? <Thread turns={session.turns} card={card} /> : <KeptAngles kept={keptOf(session)} card={card} />}

      {/* The panel of a series has its own actions: the talk bar, which stays over the foot of the pane, would cover them. */}
      {!planning && (
        <WorkbenchTalk
          session={session}
          text={props.text}
          ticked={selected.length}
          busy={busy}
          blocked={props.blocked}
          error={props.error}
          progress={props.progress}
          onText={props.onText}
          onSay={props.onSay}
          onCross={props.onCross}
          onClearSelection={props.onClearSelection}
        />
      )}
    </section>
  )
}

/** The series of the session: the panel of a new one while the owner plans it, and the ones already made. */
function SessionSeries({
  session,
  series,
  planning,
  knownPlatforms,
  blocked,
  onClosePlan
}: {
  session: StudioSessionDetail
  series: ReturnType<typeof useSessionSeries>
  planning: boolean
  knownPlatforms: KnownPlatforms
  blocked: Blocked | null
  onClosePlan: () => void
}) {
  const made = (): void => {
    onClosePlan()
    series.reload()
  }
  return (
    <>
      {planning && <SeriesPanel key={session.id} session={session} knownPlatforms={knownPlatforms} blocked={blocked} onMade={made} onCancel={onClosePlan} />}
      <SeriesList series={series.list} stopping={series.busy} error={series.error} postHrefOf={postHref} onStop={(seriesId) => void series.stop(seriesId)} onRetry={(postId) => void series.retry(postId)} />
    </>
  )
}

/** The workbench before its session is there: the way back, and why it could not be opened when it could not. */
function OpeningWorkbench({ backHref, error }: { backHref: string; error: string | null }) {
  return (
    <section className="studio-work" data-testid="studio-workbench">
      <BackToIdeas href={backHref} />
      <ErrorNote error={error} />
      {!error && <Loading what="Opening the workbench" />}
    </section>
  )
}

/** Where "Make the post" leads. An idea nothing was done with yet goes to the form alone; once the session has turns or material, the form is opened from the session. */
function makeHrefOf(session: StudioSessionDetail, materials: readonly StudioMaterial[], productId: string): string {
  const untouched = session.turns.length === 0 && materials.length === 0
  return session.idea && untouched ? postFromIdeaHref(session.idea.id, productId) : postFromSessionHref(session.id, productId)
}

/**
 * The workbench of an idea (its session is found, or made at the first look), or of a session by its id (one started from a topic). The owner's
 * words stay in the field until the AI has answered, so a failed answer loses nothing.
 */
export function Workbench({ productId, ideaId, sessionId, backHref }: { productId: string; ideaId: string | null; sessionId: string | null; backHref: string }) {
  const platforms = useQuery('platforms.list', undefined, [])
  const { blocked } = useAssistBlock({ productId, needsPassport: true })
  const { session, setSession, error, planning, setPlanning } = useOpenedSession({ productId, ideaId, sessionId })
  const talk = useTalk(session, setSession)
  // What the owner gave the session to work from; it follows the transcription as it moves.
  const material = useQuery('studio.materials.list', { sessionId: session?.id ?? '' }, ['studio', 'transcripts'], { skip: session === null })
  const series = useSessionSeries(session)
  const [makeVideo, makingVideo] = useAction((id: string, title: string) => openReel(productId, { kind: 'session', originId: id, title }))
  useFreshSession(session?.id, talk.busy || talk.acting, setSession)

  if (!isSessionOf(session, { productId, ideaId, sessionId })) return <OpeningWorkbench backHref={backHref} error={error} />
  const materials = material.data ?? []
  const knownPlatforms = platforms.data ?? []
  return (
    <div className="studio-work-area">
      <MaterialPanel key={session.id} sessionId={session.id} items={materials} reload={material.reload} />
      <WorkbenchView
        session={session}
        view={talk.view}
        text={talk.text}
        selected={talk.selected}
        busy={talk.busy}
        acting={talk.acting}
        blocked={blocked}
        error={talk.error ?? makingVideo.error}
        progress={talk.busy ? <AiProgressPanel subject={sessionSubject(session.id)} /> : null}
        planning={planning}
        onMakeVideo={() => void makeVideo(session.id, titleOf(session))}
        onPlan={() => setPlanning(true)}
        series={<SessionSeries session={session} series={series} planning={planning} knownPlatforms={knownPlatforms} blocked={blocked} onClosePlan={() => setPlanning(false)} />}
        knownPlatforms={knownPlatforms}
        backHref={backHref}
        makeHref={makeHrefOf(session, materials, productId)}
        onView={talk.setView}
        onText={talk.setText}
        onSay={(ask) => void talk.say(ask)}
        onCross={() => void talk.cross()}
        onClearSelection={() => talk.setSelected([])}
        onSelect={(angleId) => talk.setSelected((ids) => toggleCross(ids, angleId))}
        onStatus={(angleId, status) => void talk.act(() => call('studio.angles.update', { id: angleId, status }))}
        onChoose={(angleId) => void talk.act(() => call('studio.sessions.choose', { id: session.id, angleId }))}
      />
    </div>
  )
}
