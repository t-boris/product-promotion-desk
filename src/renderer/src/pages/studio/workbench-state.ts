// What the workbench remembers while it is open: the session it is on, the talk with the AI about it (what is typed, which angles are ticked, which
// view is shown), and the series made from it. The rules and the wording are in workbench-view.ts.

import { useEffect, useState } from 'react'
import type { SessionAsk, StudioSessionDetail } from '../../../../shared/studio'
import { call, useAction, useEvents, useQuery } from '../../hooks'
import { liveSelection, type WorkbenchView } from './workbench-view'

/** What the workbench was opened for: an idea (its session is found, or made at the first look), or a session by its id. */
export interface WorkbenchPlace {
  productId: string
  ideaId: string | null
  sessionId: string | null
}

/** Whether a session is the one the workbench was opened for: the last one stays in the state until the next is loaded. */
export function isSessionOf(session: StudioSessionDetail | null, { productId, ideaId, sessionId }: WorkbenchPlace): session is StudioSessionDetail {
  if (!session || session.productId !== productId) return false
  return ideaId !== null ? session.ideaId === ideaId : session.id === sessionId
}

/** What is developed, by name: the idea as it is called now, or the topic. */
export const titleOf = (session: StudioSessionDetail): string => session.idea?.title ?? session.title

/** The session of the workbench, and whether the panel of a new series is open over it. */
export function useOpenedSession({ productId, ideaId, sessionId }: WorkbenchPlace) {
  const [session, setSession] = useState<StudioSessionDetail | null>(null)
  const [planning, setPlanning] = useState(false)
  const [load, loading] = useAction(async () => {
    setSession(ideaId ? await call('studio.sessions.open', { productId, ideaId }) : await call('studio.sessions.get', { id: sessionId ?? '' }))
  })
  useEffect(() => {
    // The panel of a series belongs to the session it was opened for.
    setPlanning(false)
    void load()
  }, [productId, ideaId, sessionId])
  return { session, setSession, error: loading.error, planning, setPlanning }
}

/**
 * The talk about the session: each answer of the core is the session as it is now. The owner's words stay in the field until the AI has answered,
 * so a failed answer loses nothing.
 */
export function useTalk(session: StudioSessionDetail | null, setSession: (next: StudioSessionDetail) => void) {
  const [view, setView] = useState<WorkbenchView>('thread')
  const [text, setText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const taken = (next: StudioSessionDetail): void => {
    setSession(next)
    setSelected((ids) => liveSelection(ids, next))
  }
  const [say, saying] = useAction(async (ask: SessionAsk) => {
    if (!session) return
    taken(await call('studio.sessions.say', { id: session.id, ask, text: text.trim() || undefined }))
    setText('')
    setView('thread')
  })
  const [cross, crossing] = useAction(async () => {
    if (!session) return
    taken(await call('studio.angles.cross', { sessionId: session.id, angleIds: selected, wish: text.trim() || undefined }))
    setText('')
    setSelected([])
    setView('thread')
  })
  const [act, acting] = useAction(async (work: () => Promise<StudioSessionDetail>) => taken(await work()))
  return {
    view,
    setView,
    text,
    setText,
    selected,
    setSelected,
    say,
    cross,
    act,
    /** The AI is answering. */
    busy: saying.busy || crossing.busy,
    /** A keep, a drop or a choice is being saved. */
    acting: acting.busy,
    error: saying.error ?? crossing.error ?? acting.error
  }
}

/** The series made from the session; while one is written its rows move, and each move is told as a change of the Studio. */
export function useSessionSeries(session: StudioSessionDetail | null) {
  const series = useQuery('studio.series.list', { sessionId: session?.id ?? '' }, ['studio'], { skip: session === null })
  // A post of a series that failed is written again alone; the others stay as they are.
  const [retry, retrying] = useAction(async (postId: string) => {
    await call('studio.series.retry', { postId })
    series.reload()
  })
  const [stop, stopping] = useAction(async (seriesId: string) => {
    await call('studio.series.stop', { id: seriesId })
    series.reload()
  })
  return { list: series.data ?? [], reload: series.reload, retry, stop, busy: stopping.busy || retrying.busy, error: series.error ?? stopping.error ?? retrying.error }
}

/** The idea's words may change on the board while its workbench is open; nothing is asked again while the AI answers (its answer is the newest). */
export function useFreshSession(id: string | undefined, busy: boolean, setSession: (next: (current: StudioSessionDetail | null) => StudioSessionDetail | null) => void): void {
  useEvents((event) => {
    if (event.type !== 'changed' || event.scope !== 'studio' || id === undefined || busy) return
    call('studio.sessions.get', { id })
      .then((fresh) => setSession((current) => (current?.id === fresh.id ? fresh : current)))
      .catch(() => undefined)
  })
}
