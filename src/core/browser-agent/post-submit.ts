// What a post mission shares with the application's send gate (B1): the approved content the AI never types itself, the lease that holds a
// send ticket for exactly one submission, and the checks the application makes on the page before it presses the control that publishes.
//
// The AI of a post mission has no way to put text into a form and none to press Enter: `browser_submit` is the only tool that does both,
// and the application runs it. It asks for a ticket (`PostAuthority.lease`), types the approved content, reads every field back, looks at
// the page again and only then presses the control. So the page holds none of the approved content before the application holds a ticket
// for it, and a click the AI makes on its own has nothing to publish: the toolbox refuses every click and every choice of the AI's own
// while any form on the page holds text, read from the page at the moment (not from a flag: an address, a draft the site restored or a
// navigation that keeps the document can all leave text in a form). The authority itself (a gate renewal, the binding of the ticket to
// this content, account and destination, the single use) lives where the gate lives: src/core/pipeline/mission-publisher.ts.

import { sha256OfFile } from '../pipeline/util'
import type { ApprovedFile } from './post-contract'
import { acceptsFile, takesLine } from './snapshot'

export * from './post-contract'
export * from './post-controls'
export * from './post-destination'
export * from './post-form-text'

/**
 * Why an approved picture may not go into a form now, or null. The file is read again and must hash to what the approval was bound to: a
 * file that was replaced or changed on disk since the owner approved it is not what was approved, and nothing is uploaded in its place.
 */
export async function approvedFileProblem(file: ApprovedFile): Promise<string | null> {
  try {
    return (await sha256OfFile(file.path)) === file.sha256 ? null : `"${file.name}" is not the picture that was approved (it changed on this computer). The owner must look at the post again.`
  } catch {
    return `"${file.name}" cannot be read any more. The owner must look at the post again.`
  }
}

/** Text as a person compares it: no difference in spacing, line breaks, non-breaking spaces or zero-width characters. */
export function normalizeText(text: string): string {
  return text
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export const sameContent = (seen: unknown, expected: string): boolean => typeof seen === 'string' && normalizeText(seen) === normalizeText(expected)

/** Whether an element of the page takes a file: only a file input, and one that is not disabled. A button that opens a file chooser is not one (the chooser belongs to the person). */
export function isAttachControl(control: { role: string; disabled?: boolean }): boolean {
  return control.role === 'input:file' && control.disabled !== true
}

/**
 * Why a file input cannot take the approved files, as words for the AI, or null when it can (or when the page does not say). A site keeps several
 * inputs in one form (one for pictures, one for videos, one for its gallery) and none has a label: what each says it takes is the only thing that tells
 * them apart. Refused only when it is certain: a kind the input does not list, or one file at a time while several were approved.
 */
export function fileInputProblem(input: { ref: string; accepts?: string; several?: boolean }, files: readonly { name: string }[]): string | null {
  const misfit = files.filter((f) => !acceptsFile(input.accepts, f.name))
  if (misfit.length > 0) return `${input.ref} takes ${takesLine(input)}, and ${misfit.map((f) => f.name).join(', ')} ${misfit.length === 1 ? 'is' : 'are'} not of a kind it takes. Choose a file input whose "takes" says it takes ${files.length === 1 ? 'this file' : 'these files'}.`
  if (files.length > 1 && input.several === false) return `${input.ref} takes one file at a time and ${files.length} were approved. Choose a file input whose "takes" says several files at once; if there is none, call report_result with needs_owner.`
  return null
}

const PLATFORM_WARNING =
  /\b(?:too many (?:requests|posts|comments|replies|attempts)|you(?:'|’)re doing that too (?:much|often|fast)|rate[- ]?limit(?:ed)?|slow down|try again (?:later|in)|temporarily (?:blocked|restricted|limited|unavailable)|(?:account|you) (?:has|have|is|are|was|were)\s+(?:been\s+)?(?:suspended|banned|restricted|limited|locked)|unusual activity|suspicious activity|verify (?:your )?(?:identity|account))\b/i

/** The first message of the site that says publishing is unwise now (a rate limit, a restriction), or null. Messages only, not the page text. */
export function platformWarning(alerts: string[]): string | null {
  return alerts.find((alert) => PLATFORM_WARNING.test(alert)) ?? null
}
