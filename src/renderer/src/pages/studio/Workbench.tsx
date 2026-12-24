import { useEffect, useId, useState, type ReactNode } from 'react'
import { MAX_SESSION_TEXT, type AngleStatus, type SessionAsk, type StudioSessionDetail } from '../../../../shared/studio'
import { turnTexts } from '../../../../shared/studio-translate'
import type { Blocked } from '../../assist/block'
import { AiProgressPanel } from '../../AiProgress'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { call, useAction, useEvents, useQuery } from '../../hooks'
import { postFromIdeaHref, postFromSessionHref, postHref } from '../../route'
import { Button, ErrorNote, Hint, Loading, SegmentedControl } from '../../ui'
import { AngleCard } from './AngleCard'
import { IdeaPosts } from './IdeaPosts'
import { MaterialPanel } from './MaterialPanel'
import { openReel } from './reel/start-reel'
import { SeriesList } from './SeriesList'
import { SeriesPanel } from './SeriesPanel'
import { StudioTranslate } from './StudioTranslate'
import { planOffReason } from './series-view'
import { EMPTY_THREAD, NO_KEPT, QUICK_ASKS, askOffReason, canSend, canTickCross, chosenOf, crossBar, isSendKey, keptOf, liveSelection, threadOf, toggleCross, viewOptions, type WorkbenchView as View } from './workbench-view'

/** The progress of the AI's runs about one session (the subject the core gives them, session-prompt.ts). */
const sessionSubject = (sessionId: string): string => `studio-session:${sessionId}`

/** A detail longer than this is clamped to three lines in the header, with a button that shows it whole. */
const LONG_DETAIL = 240

/** What the idea says, under the title row at the pane's full width: three lines of it, and the whole on a press. */
function IdeaDetail({ detail }: { detail: string }) {
  const [whole, setWhole] = useState(false)
  const long = detail.length > LONG_DETAIL || detail.split('\n').length > 3
  return (
    <div className="studio-work-detail-block">
      <p className={`studio-work-detail${long && !whole ? ' clamped' : ''}`} data-no-i18n data-testid="workbench-detail">
        {detail}
      </p>
      {long && (
        <Button variant="quiet" onClick={() => setWhole((shown) => !shown)} aria-expanded={whole} data-testid="workbench-detail-toggle">
          {whole ? 'Show less' : 'Show the whole idea'}
        </Button>
      )}
    </div>
  )
}

/**
 * The workbench as it is drawn: the header (what is developed, the posts made from it, the way back, "Make the post" and "Plan a series"), the
 * panel of a new series and the series already made, the chosen angle pinned under them, the two views
 * (the conversation with the AI's angle cards inline, or the kept angles side by side), and under them the quick asks, the field and Send. It
 * holds nothing: the container below asks the core and keeps what is typed.
 */
export function WorkbenchView({
  session,
  view,
  text,
  selected,
  busy,
  acting = false,
  blocked,
  error,
  progress,
  series,
  planning = false,
  knownPlatforms,
  backHref,
  makeHref,
  onMakeVideo,
  onPlan,
  onView,
  onText,
  onSay,
  onCross,
  onClearSelection,
  onSelect,
  onStatus,
  onChoose
}: {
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
  knownPlatforms: readonly { platform: string; label: string }[]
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
}) {
  const id = useId()
  const chosen = chosenOf(session)
  const kept = keptOf(session)
  const cross = crossBar(selected.length)
  const off = busy || blocked !== null
  const planOff = planOffReason(session)
  const card = (angle: StudioSessionDetail['angles'][number], aligned = false) => (
    <AngleCard
      key={angle.id}
      angle={angle}
      aligned={aligned}
      chosen={session.chosenAngleId === angle.id}
      selected={selected.includes(angle.id)}
      selectable={canTickCross(selected, angle.id) && !busy}
      busy={busy || acting}
      knownPlatforms={knownPlatforms}
      onStatus={(status) => onStatus(angle.id, status)}
      onSelect={() => onSelect(angle.id)}
      onChoose={(use) => onChoose(use ? angle.id : null)}
    />
  )
  return (
    <section className="studio-work" aria-labelledby={`${id}-title`} data-testid="studio-workbench">
      <header className="studio-work-head">
        <div className="studio-work-row">
          <a className="btn studio-work-back" href={backHref} data-testid="workbench-back">
            Back to ideas
          </a>
          <div className="studio-work-what">
            <span className="muted small">{session.idea ? 'Developing the idea' : 'Developing the topic'}</span>
            <h2 id={`${id}-title`} data-no-i18n>
              {session.idea?.title ?? session.title}
            </h2>
          </div>
          <a className={planning ? 'btn' : 'btn btn-primary'} href={makeHref} data-testid="workbench-make">
            Make the post
          </a>
          {onMakeVideo && (
            <Button icon="video" onClick={onMakeVideo} disabled={acting} data-testid="workbench-video">
              Make a video
            </Button>
          )}
          {onPlan && (
            <Button onClick={onPlan} disabled={planning || planOff !== null} title={planOff ?? undefined} data-testid="workbench-series">
              Plan a series
            </Button>
          )}
        </div>
        {session.idea?.detail && <IdeaDetail key={session.idea.id} detail={session.idea.detail} />}
        {session.idea && <IdeaPosts idea={session.idea} postHrefOf={postHref} />}
      </header>

      {series}

      {chosen ? (
        <div className="note good studio-chosen" role="status" data-testid="workbench-chosen">
          <div>
            <span>Chosen:</span> <strong data-no-i18n>{chosen.title}</strong>
          </div>
          <Button variant="quiet" onClick={() => onChoose(null)} disabled={busy || acting} data-testid="workbench-chosen-clear">
            Clear
          </Button>
        </div>
      ) : (
        <p className="hint" data-testid="workbench-no-choice">
          No angle is chosen: “Make the post” takes the idea alone. Press “Use this angle” on a card to give the post form the angle too.
        </p>
      )}

      <SegmentedControl label="Show" name={`${id}-view`} options={viewOptions(session)} value={view} onChange={onView} testIdPrefix="workbench-view" />

      {view === 'thread' ? (
        <div className="studio-thread" data-testid="workbench-thread">
          {session.turns.length === 0 && (
            <p className="muted" data-testid="workbench-empty">
              {EMPTY_THREAD}
            </p>
          )}
          {threadOf(session.turns).map(({ turn, mine, askLabel }) => (
            <div key={turn.id} className={`studio-turn ${mine ? 'mine' : 'theirs'}`} data-testid={`turn-${turn.id}`} data-role={turn.role}>
              <div className="studio-turn-who muted small">{mine ? 'You' : 'AI'}</div>
              <div className="studio-turn-said">
                {askLabel && <span className="badge">{askLabel}</span>}
                {turn.text && <span data-no-i18n>{turn.text}</span>}
              </div>
              {/* What the AI said can be read in another language; the owner's own words need no translation for the owner. */}
              {!mine && <StudioTranslate kind="turn" id={turn.id} fields={turnTexts(turn)} />}
              {turn.angles.length > 0 && <div className="studio-turn-angles">{turn.angles.map((angle) => card(angle))}</div>}
            </div>
          ))}
        </div>
      ) : (
        <div className="studio-kept" data-testid="workbench-kept">
          {kept.length === 0 ? (
            <p className="muted" data-testid="workbench-no-kept">
              {NO_KEPT}
            </p>
          ) : (
            <div className="studio-kept-row" role="group" aria-label="Kept angles" tabIndex={0}>
              {kept.map((angle) => card(angle, true))}
            </div>
          )}
        </div>
      )}

      {/* The panel of a series has its own actions: the talk bar, which stays over the foot of the pane, would cover them. */}
      {!planning && (
        <div className="studio-say" data-testid="workbench-say">
          {cross && (
            <div className="studio-cross" role="region" aria-label="Cross angles" data-testid="workbench-cross">
              <Button variant="secondary" icon="sparkles" onClick={onCross} disabled={!cross.canCross || off} data-testid="workbench-cross-run">
                {cross.label}
              </Button>
              <Button variant="quiet" onClick={onClearSelection} disabled={busy} data-testid="workbench-cross-clear">
                Clear selection
              </Button>
              <span className="muted small" role="status" data-testid="workbench-cross-hint">
                {cross.hint ?? 'What you type below goes with it as your wish.'}
              </span>
            </div>
          )}
          {blocked && (
            <Hint tone="warn" id={`${id}-blocked`} data-testid="workbench-blocked">
              {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
            </Hint>
          )}
          {progress}
          <ErrorNote error={error} />
          <div className="studio-asks" role="group" aria-label="Quick asks" data-testid="workbench-asks">
            {QUICK_ASKS.map(({ ask, label }) => {
              const why = askOffReason(ask, session)
              return (
                <Button key={ask} variant="secondary" onClick={() => onSay(ask)} disabled={off || why !== null} title={why ?? undefined} data-testid={`workbench-ask-${ask}`}>
                  {label}
                </Button>
              )
            })}
          </div>
          <div className="studio-say-row">
            <textarea
              className="input studio-say-text"
              value={text}
              maxLength={MAX_SESSION_TEXT}
              rows={3}
              onChange={(e) => onText(e.target.value)}
              onKeyDown={(e) => {
                if (!isSendKey(e)) return
                e.preventDefault()
                if (!off && canSend(text)) onSay('free')
              }}
              disabled={busy}
              placeholder="Write to the AI: what you think, what to change, what to look at"
              aria-label="Write to the AI"
              aria-describedby={`${id}-keys`}
              data-testid="workbench-text"
            />
            <Button variant="secondary" onClick={() => onSay('free')} disabled={off || !canSend(text)} data-testid="workbench-send">
              {busy ? 'Thinking…' : 'Send'}
            </Button>
          </div>
          <span id={`${id}-keys`} className="hint">
            Cmd+Enter or Ctrl+Enter sends. A quick ask sends what is typed with it.
          </span>
        </div>
      )}
    </section>
  )
}

/**
 * The workbench of an idea (its session is found, or made at the first look), or of a session by its id (one started from a topic). The owner's
 * words stay in the field until the AI has answered, so a failed answer loses nothing.
 */
export function Workbench({ productId, ideaId, sessionId, backHref }: { productId: string; ideaId: string | null; sessionId: string | null; backHref: string }) {
  const [session, setSession] = useState<StudioSessionDetail | null>(null)
  const [view, setView] = useState<View>('thread')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [planning, setPlanning] = useState(false)
  const platforms = useQuery('platforms.list', undefined, [])
  const { blocked } = useAssistBlock({ productId, needsPassport: true })

  const [load, loading] = useAction(async () => {
    setSession(ideaId ? await call('studio.sessions.open', { productId, ideaId }) : await call('studio.sessions.get', { id: sessionId ?? '' }))
  })
  useEffect(() => {
    // The panel of a series belongs to the session it was opened for.
    setPlanning(false)
    void load()
  }, [productId, ideaId, sessionId])

  const taken = (next: StudioSessionDetail): void => {
    setSession(next)
    setSelected((ids) => liveSelection(ids, next))
  }
  const [say, saying] = useAction(async (ask: SessionAsk) => {
    if (!session) return
    taken(
      await call('studio.sessions.say', {
        id: session.id,
        ask,
        text: text.trim() || undefined
      })
    )
    setText('')
    setView('thread')
  })
  const [cross, crossing] = useAction(async () => {
    if (!session) return
    taken(
      await call('studio.angles.cross', {
        sessionId: session.id,
        angleIds: selected,
        wish: text.trim() || undefined
      })
    )
    setText('')
    setSelected([])
    setView('thread')
  })
  const [act, acting] = useAction(async (work: () => Promise<StudioSessionDetail>) => taken(await work()))
  const busy = saying.busy || crossing.busy
  // What the owner gave the session to work from; it follows the transcription as it moves.
  const material = useQuery('studio.materials.list', { sessionId: session?.id ?? '' }, ['studio', 'transcripts'], { skip: session === null })
  const materials = session && material.data ? material.data : []
  // The series made from the session; while one is written its rows move, and each move is told as a change of the Studio.
  const series = useQuery('studio.series.list', { sessionId: session?.id ?? '' }, ['studio'], { skip: session === null })
  // A post of a series that failed is written again alone; the others stay as they are.
  const [makeVideo, makingVideo] = useAction((id: string, title: string) => openReel(productId, { kind: 'session', originId: id, title }))
  const [retry, retrying] = useAction(async (postId: string) => {
    await call('studio.series.retry', { postId })
    series.reload()
  })
  const [stop, stopping] = useAction(async (seriesId: string) => {
    await call('studio.series.stop', { id: seriesId })
    series.reload()
  })

  // The idea's words may change on the board while its workbench is open; nothing is asked again while the AI answers (its answer is the newest).
  const id = session?.id
  useEvents((event) => {
    if (event.type !== 'changed' || event.scope !== 'studio' || id === undefined || busy || acting.busy) return
    call('studio.sessions.get', { id })
      .then((fresh) => setSession((current) => (current?.id === fresh.id ? fresh : current)))
      .catch(() => undefined)
  })

  if (!session || session.productId !== productId || (ideaId !== null && session.ideaId !== ideaId) || (ideaId === null && session.id !== sessionId)) {
    return (
      <section className="studio-work" data-testid="studio-workbench">
        <a className="btn studio-work-back" href={backHref} data-testid="workbench-back">
          Back to ideas
        </a>
        <ErrorNote error={loading.error} />
        {!loading.error && <Loading what="Opening the workbench" />}
      </section>
    )
  }
  return (
    <div className="studio-work-area">
      <MaterialPanel key={session.id} sessionId={session.id} items={materials} reload={material.reload} />
      <WorkbenchView
        session={session}
        view={view}
        text={text}
        selected={selected}
        busy={busy}
        acting={acting.busy}
        blocked={blocked}
        error={saying.error ?? crossing.error ?? acting.error ?? makingVideo.error}
        progress={busy ? <AiProgressPanel subject={sessionSubject(session.id)} /> : null}
        planning={planning}
        onMakeVideo={() => void makeVideo(session.id, session.idea?.title ?? session.title)}
        onPlan={() => setPlanning(true)}
        series={
          <>
            {planning && (
              <SeriesPanel
                key={session.id}
                session={session}
                knownPlatforms={platforms.data ?? []}
                blocked={blocked}
                onMade={() => {
                  setPlanning(false)
                  series.reload()
                }}
                onCancel={() => setPlanning(false)}
              />
            )}
            <SeriesList
              series={session && series.data ? series.data : []}
              stopping={stopping.busy || retrying.busy}
              error={series.error ?? stopping.error ?? retrying.error}
              postHrefOf={postHref}
              onStop={(seriesId) => void stop(seriesId)}
              onRetry={(postId) => void retry(postId)}
            />
          </>
        }
        knownPlatforms={platforms.data ?? []}
        backHref={backHref}
        // An idea nothing was done with yet goes to the form alone; once the session has turns or material, the form is opened from the session.
        makeHref={session.idea && session.turns.length === 0 && materials.length === 0 ? postFromIdeaHref(session.idea.id, productId) : postFromSessionHref(session.id, productId)}
        onView={setView}
        onText={setText}
        onSay={(ask) => void say(ask)}
        onCross={() => void cross()}
        onClearSelection={() => setSelected([])}
        onSelect={(angleId) => setSelected((ids) => toggleCross(ids, angleId))}
        onStatus={(angleId, status) => void act(() => call('studio.angles.update', { id: angleId, status }))}
        onChoose={(angleId) => void act(() => call('studio.sessions.choose', { id: session.id, angleId }))}
      />
    </div>
  )
}
