// The title and the text the owner has in the editor, as an AI help receives them: checked in shape, and read whole or not at all (a text cut for
// the AI would come back without its end).
import { ApiError } from '../../shared/api'
import { isRecord } from '../assist/kit'

export interface DraftForm {
  title: string
  text: string
}

export const MAX_FORM_TEXT = 20_000
export const MAX_FORM_TITLE = 300

/** The form as it came from the screen: a malformed one is refused. */
export function draftFormOf(form: unknown): DraftForm {
  if (!isRecord(form) || typeof form.title !== 'string' || typeof form.text !== 'string') throw new ApiError('invalid_input', 'The draft is missing its title and text.')
  return { title: form.title, text: form.text }
}

/** A draft too long for the AI to read whole is refused, never cut. */
export function assertReadWhole(form: DraftForm): void {
  if (form.text.length > MAX_FORM_TEXT || form.title.length > MAX_FORM_TITLE) {
    throw new ApiError('invalid_input', `The draft is too long for the AI to read whole (the text up to ${MAX_FORM_TEXT} characters, the title up to ${MAX_FORM_TITLE}).`)
  }
}
