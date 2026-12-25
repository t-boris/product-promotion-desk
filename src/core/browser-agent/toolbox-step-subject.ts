// What a call of the AI is about, for the record of a publishing mission (`StepTrace`).

import type { PageSnapshot } from './snapshot'
import { displayAddress, elementIn, str } from './toolbox-answers'
import { TEXT_ENTRY_ROLE } from './toolbox-post-target'
import type { StepSubject } from './trace'

/** A control by the name the AI was shown. A field that takes text is never named (its name can be what it holds). */
function controlSubject(shown: PageSnapshot | null, reference: string): StepSubject {
  const element = elementIn(shown, reference)
  if (!element) return { label: reference }
  if (TEXT_ENTRY_ROLE.test(element.role)) return { textBox: true }
  return { label: element.name || reference }
}

/**
 * An address, or the label of a control the AI was shown. `declining`: whether a click on that control is the one decline after the press; it is named so
 * in the log, since "clicked" alone would not tell it from a click before the press.
 */
export function stepSubject(name: string, args: Record<string, unknown>, shown: PageSnapshot | null, declining: (reference: string) => boolean): StepSubject {
  const reference = str(args.ref)
  switch (name) {
    case 'browser_navigate':
      return { address: displayAddress(str(args.url)) }
    case 'browser_click':
      return { ...controlSubject(shown, reference), ...(declining(reference) ? { afterPress: true } : {}) }
    case 'browser_select':
      return { ...controlSubject(shown, reference), option: str(args.option) }
    case 'browser_submit':
      return controlSubject(shown, str(args.submit_ref) || str(args.next_ref))
    case 'browser_flair':
      return controlSubject(shown, reference)
    case 'report_result':
      return { status: str(args.status) }
    default:
      return {}
  }
}
