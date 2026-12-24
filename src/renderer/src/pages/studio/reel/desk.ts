import { createContext, useContext } from 'react'
import type { Reel, ReelServicesView, ReelShape } from '../../../../../shared/reel'

/** What every stage of a video works with: the video as the core has it, the services, and the ways to change it. */
export interface ReelDesk {
  reel: Reel
  /** Undefined until the core answers. */
  services: ReelServicesView | undefined
  /** The AI engine that reads the site, writes and draws; undefined until it is known. */
  engine: string | undefined
  /** A pressed change is on its way: the buttons wait. */
  busy: boolean
  /** Runs what a button asks for, after the typed words are saved; true when the core took it. Its refusal is shown under the header of the page. */
  act: (work: () => Promise<Reel | void>) => Promise<boolean>
  /** Saves what is typed, one after another and without making the buttons wait; false when it was not saved. */
  save: (work: () => Promise<Reel>) => Promise<boolean>
  /** Goes to a stage that was reached before. */
  go: (stage: 'ask' | 'visit' | 'script' | 'visuals' | 'approval') => void
  /** Asks before a visit of the site; `shape` is taken first when the site is captured again in another shape. */
  askVisit: (shape?: ReelShape) => void
}

export const DeskContext = createContext<ReelDesk | null>(null)

export function useDesk(): ReelDesk {
  const desk = useContext(DeskContext)
  if (!desk) throw new Error('A stage of a video is drawn outside of its page.')
  return desk
}
