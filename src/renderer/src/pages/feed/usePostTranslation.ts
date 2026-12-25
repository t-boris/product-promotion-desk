import { useState } from 'react'
import type { ReadingLanguage } from '../../../../shared/reading-language'
import type { FindingTranslation, Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'

export interface PostTranslation {
  /** The kept translation into the language, or null. */
  translation: FindingTranslation | null
  /** The owner reads the translation in place of the original. */
  shown: boolean
  busy: boolean
  error: string | null
  /** Shows the kept translation; when there is none, or the post changed since, the AI translates first. */
  translate: () => void
  showOriginal: () => void
}

/** The translation of one post that the owner reads in place of the original. */
export function usePostTranslation(findingId: Id, language: ReadingLanguage): PostTranslation {
  const [translated, setTranslated] = useState(false)
  const kept = useQuery('findings.translation', { id: findingId, language }, [])
  // The answer for another language may still be in hand for a moment after the language changed: it is not this one.
  const translation = kept.data && kept.data.language === language ? kept.data : null
  const [make, making] = useAction(async (refresh: boolean) => {
    const made = await call('findings.translate', { id: findingId, language, refresh })
    kept.reload()
    setTranslated(true)
    return made
  })
  return {
    translation,
    shown: translated && translation !== null,
    busy: making.busy,
    error: making.error,
    translate: () => (translation !== null && !translation.stale ? setTranslated(true) : void make(translation !== null)),
    showOriginal: () => setTranslated(false)
  }
}
