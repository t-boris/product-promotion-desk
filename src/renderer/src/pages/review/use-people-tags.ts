import { useState } from 'react'
import { cleanInstagramHandle, parseInstagramUserTags, type InstagramUserTag } from '../../../../shared/instagram-media'

/** The tag being written: whom, and where on the picture, as typed. */
export interface TagEntry {
  handle: string
  xPct: string
  yPct: string
}

/** The people tagged on a picture, the tag being written, and what adds or removes one. */
export interface PeopleTags {
  tags: readonly InstagramUserTag[]
  entry: TagEntry
  /** Why the tag could not be added, or null. */
  error: string | null
  setHandle: (handle: string) => void
  setPosition: (position: Partial<Pick<TagEntry, 'xPct' | 'yPct'>>) => void
  clearError: () => void
  add: () => void
  remove: (username: string) => void
}

/** A typed percent; an empty field is the middle of the picture. Null when it is not between 0 and 100. */
function percentOf(typed: string): number | null {
  const value = Number(typed === '' ? '50' : typed)
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null
}

/** The tags with the one being written after them, or why it cannot be added. */
function withEntry(tags: readonly InstagramUserTag[], entry: TagEntry): { tags: InstagramUserTag[]; error: string | null } {
  const refused = (error: string): { tags: InstagramUserTag[]; error: string } => ({ tags: [...tags], error })
  const username = cleanInstagramHandle(entry.handle)
  if (!username) return refused('Enter an Instagram username to tag.')
  const x = percentOf(entry.xPct)
  const y = percentOf(entry.yPct)
  if (x === null || y === null) return refused('Position X and Y must be between 0 and 100%.')
  return parseInstagramUserTags([...tags, { username, x: x / 100, y: y / 100 }])
}

export function usePeopleTags(tags: readonly InstagramUserTag[], onChange: (tags: InstagramUserTag[]) => void): PeopleTags {
  const [entry, setEntry] = useState<TagEntry>({ handle: '', xPct: '50', yPct: '50' })
  const [error, setError] = useState<string | null>(null)

  const add = (): void => {
    const next = withEntry(tags, entry)
    if (next.error) {
      setError(next.error)
      return
    }
    setError(null)
    setEntry((current) => ({ ...current, handle: '' }))
    onChange(next.tags)
  }
  return {
    tags,
    entry,
    error,
    setHandle: (handle) => {
      setEntry((current) => ({ ...current, handle }))
      setError(null)
    },
    setPosition: (position) => setEntry((current) => ({ ...current, ...position })),
    clearError: () => setError(null),
    add,
    remove: (username) => onChange(tags.filter((tag) => tag.username !== username))
  }
}
