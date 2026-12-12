// The words and choices of the cloud copy's screens (layouts approved by the owner on 2026-12-12), kept apart from the components so they
// are tested without a window. A line that holds a computer's name in its middle, a time or a size is one string here, and its Russian is a
// rule of src/shared/i18n/ru/cloud.ts; a name that stands at an edge of a line is drawn by the screen in an element of its own, never translated.

import type { CloudProgress, CloudView, DeskRole } from '../../../../shared/cloud'

/** The roles in which this computer does not hold the work: the whole window is the cloud copy's screen, so the stale copy here cannot be edited. */
export type AwayRole = Extract<DeskRole, 'elsewhere' | 'waiting' | 'taking' | 'lost'>

const AWAY: readonly DeskRole[] = ['elsewhere', 'waiting', 'taking', 'lost']

/** The screen that takes the place of the application, or null when the application is shown (signed out, the holder, or no cloud copy). */
export function awayRole(view: CloudView | undefined): AwayRole | null {
  if (!view?.available || !view.signedIn) return null
  return AWAY.includes(view.role) ? (view.role as AwayRole) : null
}

/**
 * What the window shows for the answer about the cloud copy: nothing until the first answer (so the older copy of a computer that does not hold
 * the work never flashes up), the cloud copy's screen while another computer holds the work, else the application; also when the answer
 * failed, as before the cloud copy.
 */
export function windowChoice(view: CloudView | undefined, error: string | null): 'wait' | 'application' | AwayRole {
  if (view === undefined) return error === null ? 'wait' : 'application'
  return awayRole(view) ?? 'application'
}

/** "b•••@gmail.com": the address is recognisable to its owner and not readable over a shoulder. */
export function maskEmail(email: string | null): string {
  if (!email) return ''
  const at = email.indexOf('@')
  if (at <= 0) return `${email.charAt(0)}•••`
  return `${email.charAt(0)}•••${email.slice(at)}`
}

/** The holder name the lines use when the cloud does not say which computer it is (the same words as the core's). */
export const ANOTHER_COMPUTER = 'another computer'

/** "212" of 450 MB; under 10 MB one decimal, so a small save does not read "0 of 0 MB". */
export function megabytes(bytes: number): string {
  const mb = Math.max(0, bytes) / (1024 * 1024)
  return mb < 10 ? (Math.round(mb * 10) / 10).toString() : Math.round(mb).toString()
}

/** A save or a download in words, and how far it is (0–100). Before the sizes are known (the database is being copied) there is no count. */
export function progressOf(progress: CloudProgress): { line: string; percent: number } {
  const known = progress.totalBytes > 0
  const percent = known ? Math.min(100, Math.max(0, Math.floor((progress.doneBytes / progress.totalBytes) * 100))) : 0
  if (!known) return { line: progress.kind === 'save' ? 'Preparing the copy…' : 'Getting ready to download…', percent }
  const counted = `${megabytes(progress.doneBytes)} of ${megabytes(progress.totalBytes)} MB`
  return { line: progress.kind === 'save' ? `Uploading your work: ${counted}` : `Downloading your work: ${counted}`, percent }
}

/** The holder's line about its last save. `time` is the save's time as the screen shows it, null when nothing was saved yet. */
export function holderSavedLine(time: string | null): string {
  return time ? `Last saved: ${time} · next check within 15 minutes` : 'Not saved to the cloud yet · next check within 15 minutes'
}

/** The last save as seen from a computer that does not hold the work: "there" when another computer holds it. */
export function savedThereLine(time: string | null, holderNamed: boolean): string {
  if (!time) return 'Nothing is saved in the cloud yet'
  return holderNamed ? `Last saved there: ${time}` : `Last saved: ${time}`
}

/** Waiting: when this computer asked. */
export function askedLine(time: string): string {
  return `(asked ${time})`
}

export function waitingTitle(holder: string | null): string {
  return `Waiting for ${holder ?? ANOTHER_COMPUTER} to hand over the work…`
}

export function switchedOffLine(holder: string | null): string {
  return `Is ${holder ?? ANOTHER_COMPUTER} switched off?`
}

/** What "Take over now" leaves behind on the other computer. */
export function notComingLine(time: string | null): string {
  return time ? `Changes made there after ${time} will not come over.` : 'Changes made there after its last save will not come over.'
}

/** Lost: who took the work and when this computer found out. */
export function takenOverLine(holder: string | null, time: string | null): string {
  return `The work was taken over by ${holder ?? ANOTHER_COMPUTER}${time ? ` at ${time}` : ''}.`
}

/** Lost: what of this computer's work was not moved. `time` is this computer's own last save. */
export function keptAsideLine(time: string | null): string {
  return time
    ? `What was changed here after ${time} is kept aside in a file and was not moved.`
    : 'What was changed here after its last save is kept aside in a file and was not moved.'
}
