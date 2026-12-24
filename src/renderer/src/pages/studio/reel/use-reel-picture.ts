import { useEffect, useState } from 'react'
import type { ReelFile } from '../../../../../shared/reel'
import { call } from '../../../hooks'

/** The pictures asked for already, newest last. A changed picture has another stamp, so it is asked for again; the old ones leave after `KEEP`. */
const pictures = new Map<string, Promise<string | null>>()
const KEEP = 120

function load(id: string, file: ReelFile, stamp: string, side: number): Promise<string | null> {
  const key = JSON.stringify([id, file, stamp, side])
  const known = pictures.get(key)
  if (known) return known
  const asked = call('reels.picture', { id, file, side }).catch(() => {
    // Asked for again the next time it is shown: the file may not have been written yet.
    pictures.delete(key)
    return null
  })
  pictures.set(key, asked)
  if (pictures.size > KEEP) pictures.delete(pictures.keys().next().value as string)
  return asked
}

/** A picture of a video's file: `undefined` while it loads, `null` when there is none. `stamp` changes whenever the file does; null asks for nothing. */
export function useReelPicture(id: string, file: ReelFile, stamp: string | null, side = 640): string | null | undefined {
  const [shown, setShown] = useState<{ key: string; url: string | null } | null>(null)
  const key = JSON.stringify([id, file, stamp, side])
  useEffect(() => {
    if (stamp === null) return
    let current = true
    void load(id, file, stamp, side).then((url) => current && setShown({ key, url }))
    return () => {
      current = false
    }
  }, [key])
  return stamp === null ? null : shown?.key === key ? shown.url : undefined
}
