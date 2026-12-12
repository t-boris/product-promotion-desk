// The cloud copy as the screens see it: one copy of the owner's work in the cloud, one active computer at a time (2026-12-12).

/**
 * What this computer is to the work:
 *  - off: not signed in to the cloud copy; the computer works on its own, as before.
 *  - holder: this computer holds the work: it acts on the outside world and saves to the cloud.
 *  - elsewhere: another computer holds the work (or none does after a hand-over); this one acts on nothing.
 *  - waiting: this computer asked the holder for the work and waits for it to let go.
 *  - taking: the work is being downloaded to this computer; the application starts again when it is here.
 *  - lost: this computer held the work and another took it over; its own copy was kept aside, nothing was merged.
 */
export type DeskRole = 'off' | 'holder' | 'elsewhere' | 'waiting' | 'taking' | 'lost'

export interface CloudProgress {
  /** A save to the cloud, or a download of the work to this computer. */
  kind: 'save' | 'download'
  step: 'database' | 'files' | 'secrets' | 'finishing'
  doneBytes: number
  totalBytes: number
  doneFiles: number
  totalFiles: number
}

export interface CloudHandover {
  /** The computer that asked for the work; null when the owner pressed "Leave this computer". */
  to: string | null
  /** Finishing what runs (a send in progress, the AI), saving, letting go. */
  phase: 'finishing' | 'saving' | 'releasing'
}

export interface CloudView {
  /** False when this build has no cloud copy (a test, a web page without one): nothing below applies. */
  available: boolean
  signedIn: boolean
  /** The address the owner signed in with; shown only on this computer, never logged. */
  email: string | null
  role: DeskRole
  /** True when this computer may act on the outside world: signed out, or the holder of the work. */
  active: boolean
  /** This computer's name, as the other computers see it. */
  computerName: string
  /** The computer that holds the work, as last seen from here; null when none does or it is this one. */
  holderName: string | null
  /** When the work was last saved to the cloud, as far as this computer knows. */
  savedAt: string | null
  /** When this computer last looked at the cloud. */
  checkedAt: string | null
  /** The holder: another computer asked for the work (seen at the last check). */
  request: { computerName: string; at: string } | null
  /** The holder is handing the work over. */
  handover: CloudHandover | null
  /** A save or a download running now. */
  progress: CloudProgress | null
  /** The session with the cloud ended (or cannot be read on this Mac): sign in again so the work keeps being saved. */
  sessionEnded: boolean
  /** The passwords and keys copied in the cloud could not be opened at the last download (another password): they are entered again here. */
  secretsNotOpened: boolean
  /** Waiting: when this computer asked the holder for the work. */
  askedAt: string | null
  /** Lost: when this computer found that another one had taken the work over. */
  lostAt: string | null
  /** Lost: this computer's own last save before that; what was changed here after it is only in `leftBehind`. */
  lostSavedAt: string | null
  /** Lost: the folder where this computer's own copy of its work was kept. */
  leftBehind: string | null
  /** The last problem with the cloud, in words; null when the last step worked. */
  problem: string | null
}
