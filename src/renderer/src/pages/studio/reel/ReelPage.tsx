import { useEffect, useRef, useState } from 'react'
import type { Reel, ReelShape } from '../../../../../shared/reel'
import { AiProgressPanel } from '../../../AiProgress'
import { call, useAction, useQuery } from '../../../hooks'
import { postsVideoHref, studioHref } from '../../../route'
import { ErrorNote, Loading, formatTime } from '../../../ui'
import { ApprovalStage } from './ApprovalStage'
import { AskStage } from './AskStage'
import { ConsentSheet } from './ConsentSheet'
import { DeskContext, type ReelDesk } from './desk'
import { DoneStage } from './DoneStage'
import { MakingStage } from './MakingStage'
import { ReelHeader } from './ReelHeader'
import { ScriptStage } from './ScriptStage'
import { VisitDone, VisitStage } from './VisitStage'
import { VisualsStage } from './VisualsStage'
import { shownOf } from './reel-view'
import './reel.css'

/** The page of a video as it is drawn for one state of it: the header, and the stage that is open. */
export function ReelView({ desk, error = null }: { desk: ReelDesk; error?: string | null }) {
  const { reel } = desk
  const shown = shownOf(reel)
  return (
    <DeskContext.Provider value={desk}>
      <div className="reel" data-testid="reel" data-stage={shown}>
        <ReelHeader />
        <ErrorNote error={error} />
        {shown === 'ask' && <AskStage />}
        {shown === 'visit' && <VisitStage />}
        {shown === 'visited' && <VisitDone when={formatTime(reel.visit?.startedAt)} />}
        {shown === 'script' && <ScriptStage />}
        {shown === 'visuals' && <VisualsStage />}
        {shown === 'approval' && <ApprovalStage />}
        {shown === 'making' && <MakingStage />}
        {shown === 'done' && <DoneStage postHref={postsVideoHref({ formKey: reel.origin.kind === 'post' ? reel.origin.id : null, mediaId: reel.video?.mediaId })} />}
      </div>
    </DeskContext.Provider>
  )
}

/** The video as the owner sees it, and the two ways to change it: what a button asks for, and what is typed. */
function useReelChanges(known: Reel | undefined): { reel: Reel | undefined; busy: boolean; error: string | null } & Pick<ReelDesk, 'act' | 'save'> {
  // What a change answered is shown at once; the core's next answer about the video takes its place.
  const [taken, setTaken] = useState<Reel | null>(null)
  useEffect(() => setTaken(null), [known])
  const [saveError, setSaveError] = useState<string | null>(null)
  /** Everything typed is saved before a button does its work, in the order it was typed. */
  const saving = useRef<Promise<unknown>>(Promise.resolve())

  const [run, running] = useAction(async (work: () => Promise<Reel | void>) => {
    await saving.current
    const next = await work()
    if (next) setTaken(next)
    return true
  })
  const act = async (work: () => Promise<Reel | void>): Promise<boolean> => (await run(work)) === true
  const save = (work: () => Promise<Reel>): Promise<boolean> => {
    const mine = saving.current.then(async () => {
      try {
        setTaken(await work())
        setSaveError(null)
        return true
      } catch (problem) {
        setSaveError(problem instanceof Error ? problem.message : String(problem))
        return false
      }
    })
    saving.current = mine
    return mine
  }
  return { reel: taken ?? known, busy: running.busy, error: running.error ?? saveError, act, save }
}

/** In place of the video until it is read, or when it cannot be. */
function NotOpened({ error }: { error: string | null }) {
  if (!error) return <Loading what="Opening the video" />
  return (
    <>
      <ErrorNote error={error} />
      <div className="row">
        <a className="btn" href={studioHref()}>
          Back to the Studio
        </a>
      </div>
    </>
  )
}

/** An AI video from its request to the finished file. The core holds the state; this page shows it and passes on what the owner does. */
export function ReelPage({ id }: { id: string }) {
  const query = useQuery('reels.get', { id }, ['reels'])
  const services = useQuery('reels.services', undefined, ['reels', 'settings'])
  const engines = useQuery('engines.list', undefined, ['settings'])
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const { reel, busy, error, act, save } = useReelChanges(query.data)
  /** The shape the site is about to be captured in, while the owner is asked for the consent. */
  const [visit, setVisit] = useState<ReelShape | null>(null)
  if (!reel) return <NotOpened error={query.error} />
  const desk: ReelDesk = {
    reel,
    services: services.data,
    engine: engines.data?.find((engine) => engine.id === settings.data?.engineId)?.label,
    busy,
    act,
    save,
    go: (stage) => void act(() => call('reels.stage', { id, stage })),
    askVisit: (shape) => setVisit(shape ?? reel.shape)
  }
  const drawing = reel.scriptWork !== null || reel.visuals.some((visual) => visual.state === 'drawing' || visual.state === 'queued')
  return (
    <>
      <ReelView desk={desk} error={error ?? services.error} />
      {drawing && <AiProgressPanel subject={reel.id} />}
      {visit && (
        <DeskContext.Provider value={desk}>
          <ConsentSheet shape={visit} onClose={() => setVisit(null)} />
        </DeskContext.Provider>
      )}
    </>
  )
}
