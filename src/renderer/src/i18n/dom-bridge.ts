import { useLayoutEffect, useRef } from 'react'
import type { UiLanguage } from '../../../shared/language'
import { DomTranslationSession, TRANSLATABLE_ATTRIBUTES, type DomElementLike, type DomMutationLike } from '../../../shared/i18n'

/**
 * Keeps the rendered DOM translated when `lang !== 'en'` and cleanly restores original English nodes when
 * switching back to `'en'`. Mount once at the root of the application.
 *
 * Observes `document.body` by default so portals (such as the fullscreen picture viewer) are covered too.
 */
export function useDomI18n(lang: UiLanguage, target?: HTMLElement | null): void {
  const sessionRef = useRef<DomTranslationSession | null>(null)
  if (!sessionRef.current) sessionRef.current = new DomTranslationSession()

  useLayoutEffect(() => {
    const root = target ?? (typeof document !== 'undefined' ? document.body : null)
    const session = sessionRef.current
    if (!root || !session) return

    const rootLike = root as unknown as DomElementLike
    if (lang === 'en') {
      session.restoreSubtree(rootLike)
      return
    }

    let internalMutation = false
    const runSafely = (fn: () => void, observer?: MutationObserver): void => {
      internalMutation = true
      try {
        fn()
        // Flush any mutations caused by our own nodeValue/setAttribute writes so the observer ignores them.
        observer?.takeRecords()
      } finally {
        internalMutation = false
      }
    }

    runSafely(() => session.translateSubtree(rootLike, lang))

    const observer = new MutationObserver((records) => {
      if (internalMutation || records.length === 0) return
      runSafely(() => session.applyMutations(records as unknown as readonly DomMutationLike[], lang), observer)
    })

    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRIBUTES]
    })

    return () => {
      observer.disconnect()
    }
  }, [lang, target])
}
