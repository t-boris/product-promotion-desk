// The run of the caption's help: the question, what becomes of the answer, and the start by itself for a post from the Studio.

import { useEffect, useState } from 'react'
import type { QuickCaptionResult } from '../../../../../../shared/quick-ai'
import { answerFate, canUndo, type AnswerFate, type AppliedText } from '../../../../assist/field-logic'
import { call } from '../../../../hooks'
import { startsByItself, writtenAgain, type StudioWrite } from '../studio-write'
import { useLatest } from '../use-latest'
import { captionArgs, captionAround } from './caption-logic'
import type { QuickCaptionAiProps } from './types'
import { useHelpRun } from './use-help-run'

/** The owner's wish for an improvement: its text, and whether its field is open. */
export function useWish() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const clear = (): void => {
    setOpen(false)
    setText('')
  }
  return { open, setOpen, text, setText, clear }
}

export type Wish = ReturnType<typeof useWish>

/**
 * What came with the caption of a whole post written for the Studio: its headline goes on the card and its suggestion to the form, with the caption
 * they were written for. A carousel the AI suggested comes with its slides: they go in with the caption they were cut for. An answer that was dropped
 * took its slides with it, and the post that is written again in its place brings its own.
 */
function putRest(result: QuickCaptionResult, form: Pick<QuickCaptionAiProps, 'onHeadline' | 'onSlides' | 'studio'>): void {
  if (result.headline) form.onHeadline?.(result.headline)
  if (result.slides) form.onSlides?.(result.slides)
  if (result.suggestion) form.studio?.onSuggestion(result.suggestion)
}

export function useCaptionRun({ productId, channelId, platform, caption, angle, idea, sessionId, headline, video, disabled, onCaption, studio = null, onHeadline, onSlides }: QuickCaptionAiProps, wish: Wish) {
  const [applied, setApplied] = useState<AppliedText | null>(null)
  const [skipped, setSkipped] = useState<AnswerFate | null>(null)
  // The post as it is when the answer arrives: the owner may keep typing while the AI works, and the composer may be closed meanwhile.
  const around = captionAround(channelId, platform)
  const latest = useLatest({ value: caption, around, locked: disabled, onCaption, onHeadline, onSlides, studio })
  const tellDropped = (dropped: Parameters<typeof writtenAgain>[0]): void => {
    if (writtenAgain(dropped)) latest.current.studio?.onDropped()
  }

  // `byItself`: the run was started by the form (a post from the Studio), not by a press.
  const help = useHelpRun<HTMLDivElement, [byItself?: boolean]>(async ({ noteFocus, shown }, byItself = false) => {
    if (platform === null) return
    const asked = { value: caption, around }
    noteFocus()
    setSkipped(null)
    let result: QuickCaptionResult
    try {
      result = await call('quick.caption', captionArgs({ productId, channelId, platform, caption, angle, idea, sessionId, headline, video, propose: studio !== null }, wish.text))
    } finally {
      // The run that started by itself has ended (with an answer or an error): the form stops counting it as being written.
      if (byItself) latest.current.studio?.onEnded()
    }
    if (!shown()) {
      // The composer was closed, or the channels now make the other kind of post: nothing is left to fill here. A post that was being written by
      // itself is then written for the fields the form shows now.
      tellDropped({ byItself, shown: false, fate: null })
      return
    }
    wish.clear()
    const fate = answerFate(asked, latest.current)
    if (fate !== 'apply') {
      tellDropped({ byItself, shown: true, fate })
      setSkipped(fate) // typing meanwhile wins, and an answer written for another channel or while saving is dropped, not merged
      return
    }
    latest.current.onCaption(result.caption)
    setApplied({ text: result.caption, before: asked.value })
    putRest(result, latest.current)
  })
  // Undo is offered only while the caption is still the AI's.
  return { ...help, applied: canUndo(caption, applied) ? applied : null, forgetApplied: () => setApplied(null), skipped }
}

/** The form has just come from the Studio: the post is written without a press, once. */
export function useStudioStart(studio: StudioWrite | null | undefined, now: { off: boolean; empty: boolean }, run: (byItself: boolean) => void): void {
  const starts = startsByItself({ auto: studio?.auto === true, ...now })
  useEffect(() => {
    if (!starts) return
    studio?.onStarted()
    run(true)
  }, [starts])
}
