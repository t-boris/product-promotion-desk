// Whether the entry of a password can be seen on a page now (REQ-012): the question the camera of a visit asks before and after every picture it keeps.
// The answer must be right when it says "no", so everything that cannot be told counts as "not known", and nothing is kept then.

import { secretFieldStatements } from '../core/browser-agent/secret-fields'

/** What one look at every frame of a page said. `unknown`: a frame did not answer (it is being replaced, or it runs no scripts and is in view). */
export type SecretState = 'clear' | 'password' | 'unknown'

export interface SecretCheck {
  state: SecretState
  /** The document in the main frame has drawn something of its own: before that the window may still show the page before it. */
  painted: boolean
  startedAt: number
  endedAt: number
}

/** The part of Electron's WebFrameMain this needs. */
export interface WatchedFrame {
  parent: WatchedFrame | null
  executeJavaScript(code: string): Promise<unknown>
}

interface FrameAnswer {
  password: boolean
  painted: boolean
  /** Frames of this document that run no scripts, so they cannot be asked: in view, and out of it. */
  muteShown: number
  muteHidden: number
}

const FRAME_ANSWER_MS = 1_000

/** Looks at one document: is a field for a password in it (see secret-fields.ts), and does it hold frames that cannot be asked. */
export function passwordScript(): string {
  return `(() => { ${secretFieldStatements()}
  const password = ppdInputs.some((el) => ppdSecret(el) && ppdShown(el));
  let muteShown = 0;
  let muteHidden = 0;
  for (const root of ppdRoots) for (const el of root.querySelectorAll('iframe[sandbox]')) {
    if (/allow-scripts/i.test(el.getAttribute('sandbox'))) continue;
    if (ppdShown(el)) muteShown += 1; else muteHidden += 1;
  }
  return { password, painted: performance.getEntriesByName('first-contentful-paint').length > 0, muteShown, muteHidden };
})()`
}

function answered(value: unknown): value is FrameAnswer {
  return typeof value === 'object' && value !== null && typeof (value as FrameAnswer).password === 'boolean'
}

/** One frame's answer; null when it did not give one in time. */
async function askFrame(frame: WatchedFrame, script: string, answerMs: number): Promise<FrameAnswer | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), answerMs)
  })
  // A frame that went away throws at once instead of rejecting.
  const asked = Promise.resolve()
    .then(() => frame.executeJavaScript(script))
    .catch(() => null)
  const value = await Promise.race([asked, late])
  clearTimeout(timer)
  return answered(value) ? value : null
}

/** Whether every frame that did not answer is one its page says runs no scripts and is not in view. */
function silenceExplained(frames: readonly WatchedFrame[], answers: ReadonlyMap<WatchedFrame, FrameAnswer | null>): boolean {
  const silent = frames.filter((frame) => answers.get(frame) === null)
  return silent.every(({ parent }) => {
    // A frame inside a silent one is as much out of view as the one it is in.
    if (parent && silent.includes(parent)) return true
    const above = parent ? answers.get(parent) : null
    return above ? silent.filter((other) => other.parent === parent).length <= above.muteHidden : false
  })
}

/** Asks every frame of the page. One that does not answer makes the whole answer `unknown`, unless its page says that it runs no scripts and is not in view. */
export async function checkFrames(frames: readonly WatchedFrame[], now: () => number = Date.now, answerMs = FRAME_ANSWER_MS): Promise<SecretCheck> {
  const startedAt = now()
  const script = passwordScript()
  const answers = new Map<WatchedFrame, FrameAnswer | null>()
  await Promise.all(frames.map(async (frame) => void answers.set(frame, await askFrame(frame, script, answerMs))))
  const main = frames.find((frame) => frame.parent === null)
  const mainAnswer = main ? answers.get(main) : null
  const said = (state: SecretState): SecretCheck => ({ state, painted: mainAnswer?.painted === true, startedAt, endedAt: now() })
  const given = [...answers.values()].filter((answer): answer is FrameAnswer => answer !== null)
  if (given.some((answer) => answer.password)) return said('password')
  if (!mainAnswer || given.some((answer) => answer.muteShown > 0)) return said('unknown')
  return said(silenceExplained(frames, answers) ? 'clear' : 'unknown')
}

/** After a password field was on the page, the window may show it a moment longer than the document has it. */
const SETTLE_MS = 350
/** The same, when the new document has not said that it drew anything. */
const SETTLE_UNPAINTED_MS = 1_500

/**
 * Whether what the window shows may be kept. It is shut until the page has been clear for a moment, and shuts the instant it is not: `true` from `note`
 * means that everything shown between the check before and this one was clear.
 */
export class SecretGate {
  private clearSince: number | null = null
  private open = false

  get isOpen(): boolean {
    return this.open
  }

  /** `clearBefore`: the gate was open already, so what was shown since the last check may be kept. */
  note(check: SecretCheck): { clearBefore: boolean; opened: boolean } {
    if (check.state === 'password') {
      this.shut()
      return { clearBefore: false, opened: false }
    }
    // Not known is not clear, but it is no password either: a page that is being replaced gives no answer for a moment.
    if (check.state === 'unknown') return { clearBefore: false, opened: false }
    if (this.open) return { clearBefore: true, opened: false }
    this.clearSince ??= check.startedAt
    const clearFor = check.endedAt - this.clearSince
    if (clearFor < (check.painted ? SETTLE_MS : SETTLE_UNPAINTED_MS)) return { clearBefore: false, opened: false }
    this.open = true
    return { clearBefore: false, opened: true }
  }

  shut(): void {
    this.open = false
    this.clearSince = null
  }
}
