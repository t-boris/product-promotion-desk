import { useEffect, useMemo, useRef, useState } from 'react'
import type { MaterialForPost, MediaSuggestion } from '../../../../shared/studio'
import type { MediaItem } from '../../../../shared/types'
import { useQuery, type Query } from '../../hooks'
import { materialNote } from '../studio/material-view'
import { toAttachment } from './PostEditorParts'
import { withMaterial } from './quick/quick-form'
import type { StudioWrite } from './quick/studio-write'
import type { PublicationFields, PublicationStart } from './use-publication-fields'

/** Whether nothing more of the session's material is on its way into the post: there is none to put in, it could not be read, or it is in (`placed`). */
function isSettled(offered: Query<MaterialForPost>, first: Query<MediaItem | null>, placed: boolean): boolean {
  if (offered.error !== null) return true
  if (offered.data === undefined) return false
  return !offered.data.preselect || first.error !== null || first.data === null || placed
}

/** What the form says about the session's material, once it is known. */
const noteOf = (offered: MaterialForPost | undefined, placed: MediaItem | null | undefined): ReturnType<typeof materialNote> => (offered ? materialNote(offered, placed?.name ?? null) : null)

/**
 * A post made from a session starts with the session's material: the picture or the video the chosen angle uses (else the first video, else
 * the first picture) is put in the post once; the owner changes or removes it like any other. The rest stays one press away, in the library.
 */
export function useSessionMaterial({ origin, kept }: PublicationStart, { setForm, setQuick }: PublicationFields): { settled: boolean; note: ReturnType<typeof materialNote> } {
  const sessionId = origin?.sessionId ?? null
  const offered = useQuery('studio.materials.forPost', { sessionId: sessionId ?? '' }, [], { skip: sessionId === null })
  const first = useQuery('media.item', { id: offered.data?.preselect ?? '' }, [], { skip: !offered.data?.preselect })
  const placed = useRef(kept !== null)
  const [placedNow, setPlacedNow] = useState(false)
  useEffect(() => {
    if (placed.current || !first.data) return
    placed.current = true
    const file = toAttachment(first.data)
    setQuick((current) => withMaterial(current, file))
    setForm((current) => (current.attachments.length > 0 ? current : { ...current, attachments: [file] }))
    setPlacedNow(true)
  }, [first.data])
  return {
    settled: sessionId === null || isSettled(offered, first, placedNow),
    note: sessionId === null ? null : noteOf(offered.data, first.data)
  }
}

/**
 * The writer of a post opened from the Studio, and its line about the picture or the video that would suit the post. The writer starts by itself once,
 * and only after the session's picture or video is in the post (`materialSettled`): it is told whether the post shows a video.
 */
export function useStudioWriter({ origin, kept }: PublicationStart, { auto, setAuto, flying }: PublicationFields, materialSettled: boolean) {
  // The AI's line about the picture or the video, from the call that wrote the post; saved with the post, and kept while channels change.
  const [suggestion, setSuggestion] = useState<MediaSuggestion | null>(kept?.suggestion ?? null)
  const starts = auto && materialSettled
  const fromStudio = origin !== null
  const studio = useMemo<StudioWrite | null>(() => {
    if (!fromStudio) return null
    return {
      auto: starts,
      onStarted: () => {
        flying.current = true
        setAuto(false)
      },
      onDropped: () => setAuto(true),
      onEnded: () => {
        flying.current = false
      },
      onSuggestion: setSuggestion
    }
  }, [fromStudio, starts])
  return { suggestion, setSuggestion, studio }
}
