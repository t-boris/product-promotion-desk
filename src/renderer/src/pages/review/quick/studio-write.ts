// What a writer of the new-post form is given when the form was opened from the Studio (an idea, or an angle of a session), and when it starts
// by itself (owner, 2026-12-04: "there must be no empty place when we make a post from an idea"). Both writers of the form use it: the caption's
// help of a picture post and the helper of an article. Pure, so the rule of the start is tested without the screen.

import type { MediaSuggestion } from '../../../../../shared/studio'

/** The form's side of a post written whole from the Studio: the writer of the kind shown writes once by itself and hands its suggestion over. */
export interface StudioWrite {
  /** True from the moment what the form was given (the session's picture or video) is in place until a writer starts: the writer starts then, once. */
  auto: boolean
  onStarted: () => void
  /**
   * The post a writer started by itself did not reach the form: the owner changed the channels while it was being written, so the fields it was
   * written for are gone (the other kind's are shown) or point at another channel. The form arms the start again, and the writer of the fields
   * shown now writes the post, so the form the owner is looking at is not left empty (owner, 2026-12-04: "it removed the whole text again").
   */
  onDropped: () => void
  /** A run that started by itself has ended, whatever became of its answer. */
  onEnded: () => void
  /** The AI's suggestion of a picture or a video that came with the post it wrote. */
  onSuggestion: (suggestion: MediaSuggestion) => void
}

/**
 * Whether the writer starts by itself now: the form has just come from the Studio (`auto`), nothing stops the help, and the fields are still
 * empty. The owner's own words are never written over by a start nobody pressed.
 */
export function startsByItself(input: { auto: boolean; off: boolean; empty: boolean }): boolean {
  return input.auto && !input.off && input.empty
}

/** Said while the AI writes a post that came from the Studio, so the form is never empty without a sign. */
export const WRITING_FROM_IDEA = 'The AI is writing the post from your idea…'

/**
 * Whether a post written by a start nobody pressed is written again: its answer could not be put in the form because the fields were swapped for
 * the other kind's (`shown` false) or the channels changed under it (`fate` neither applied nor lost to the owner's own typing). Words the owner
 * typed meanwhile win, and a post the owner asked for by a press is never asked for again by itself.
 */
export function writtenAgain(input: { byItself: boolean; shown: boolean; fate: string | null }): boolean {
  if (!input.byItself) return false
  // The fields were swapped for the other kind's: the form armed the start again at that moment (the writer of the fields shown is already
  // writing), so the answer that comes back to nowhere asks for nothing more.
  if (!input.shown) return false
  return input.fate !== null && input.fate !== 'apply' && input.fate !== 'typed'
}
