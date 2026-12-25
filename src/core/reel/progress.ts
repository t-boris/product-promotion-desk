// How far the making of a video is, written into its document for the screen: a scene that is ready or failed, and a making that failed or was cut off.

import type { PieceState, ReelMaking } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { ReelDoc, ReelStore } from './store'
import { CLOSED } from './visuals'

export class ReelProgress {
  constructor(private readonly store: ReelStore) {}

  /** The making failed; `change` says where. */
  fail(id: Id, change: (doc: ReelDoc) => void = () => undefined): void {
    this.store.editIfKept(id, (doc) => {
      change(doc)
      if (doc.making) doc.making.state = 'failed'
    })
  }

  piece(id: Id, sceneId: Id, state: 'making' | 'ready' | 'failed' | 'refused', problem: string | null = null): void {
    this.store.editIfKept(id, (doc) => {
      const piece = doc.making?.scenes.find((p) => p.sceneId === sceneId)
      if (piece) Object.assign(piece, { state, problem })
    })
  }
}

/** The work ended with an error nobody expected: whatever was running says so. */
export function markBroken(doc: ReelDoc, problem: string): void {
  if (doc.making?.state === 'running') {
    doc.making.state = 'failed'
    if (doc.making.assembly.state !== 'ready') doc.making.assembly = { state: 'failed', problem }
  }
  if (doc.redo?.state === 'making') Object.assign(doc.redo, { state: 'failed', problem })
}

const unfinished = (state: PieceState): boolean => state === 'making' || state === 'waiting'

function cutOff(making: ReelMaking): void {
  making.state = 'failed'
  if (unfinished(making.voice.state)) Object.assign(making.voice, { state: 'failed', problem: CLOSED })
  for (const piece of making.scenes) {
    if (!unfinished(piece.state)) continue
    Object.assign(piece, piece.paid && making.voice.state === 'ready' ? { state: 'failed', problem: CLOSED } : { state: 'waiting' })
  }
  if (making.assembly.state === 'making') Object.assign(making.assembly, { state: 'failed', problem: CLOSED })
}

/** What an earlier run of the application left in the middle says so. */
export function markInterrupted(doc: ReelDoc): void {
  if (doc.making?.state === 'running') cutOff(doc.making)
  if (doc.redo?.state === 'making') Object.assign(doc.redo, { state: 'failed', problem: CLOSED })
}
