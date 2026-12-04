// The rules and the wording of the Studio's workbench, without components: what an angle card says, which asks can be pressed, what the bars of
// a cross and of the chosen angle show, and how the kept angles are laid side by side.

import { CROSS_MAX, CROSS_MIN, type AngleFormat, type AngleStatus, type SessionAsk, type StudioAngle, type StudioSessionDetail, type StudioSessionListItem, type StudioTurn, type TurnAsk } from '../../../../shared/studio'

export const ANGLE_FORMAT_LABEL: Record<AngleFormat, string> = {
  text: 'Text post',
  picture: 'Picture post',
  carousel: 'Carousel',
  video: 'Video',
  story: 'Story',
  question: 'Question to the audience'
}

// ───────────── The asks ─────────────

/** The quick asks above the field, in order. Each sends a fixed instruction, and what is typed goes with it. */
export const QUICK_ASKS: readonly {
  ask: Exclude<SessionAsk, 'free'>
  label: string
}[] = [
  { ask: 'angles', label: 'Give me angles' },
  { ask: 'sharper', label: 'Sharper' },
  { ask: 'safer', label: 'Safer' },
  { ask: 'another_side', label: 'Another side' },
  { ask: 'compare', label: 'Compare the kept' }
]

/** How an owner's turn names what was asked with it; null for words alone. */
export const TURN_ASK_LABEL: Record<TurnAsk, string | null> = {
  angles: 'Give me angles',
  sharper: 'Sharper',
  safer: 'Safer',
  another_side: 'Another side',
  compare: 'Compare the kept',
  cross: 'Cross the selected',
  free: null
}

export const keptOf = (session: Pick<StudioSessionDetail, 'angles'>): StudioAngle[] => session.angles.filter((angle) => angle.status === 'kept')

/**
 * Why a quick ask cannot be pressed now, in words; null when it can. "Sharper" and "Safer" work on angles, so there must be some; a comparison
 * needs two kept ones. (Whether the AI can help at all is said once, above the field.)
 */
export function askOffReason(ask: Exclude<SessionAsk, 'free'>, session: Pick<StudioSessionDetail, 'angles'>): string | null {
  const live = session.angles.filter((angle) => angle.status !== 'dropped').length
  if ((ask === 'sharper' || ask === 'safer') && live === 0) return 'Ask for angles first: there is nothing to work on yet.'
  if (ask === 'compare' && keptOf(session).length < 2) return 'Keep at least two angles to compare them.'
  return null
}

/** Whether "Send" can be pressed: words alone need words. */
export const canSend = (text: string): boolean => text.trim() !== ''

/** Cmd+Enter on a Mac and Ctrl+Enter elsewhere send what is typed; Enter alone is a new line. */
export const isSendKey = (event: { key: string; metaKey: boolean; ctrlKey: boolean }): boolean => event.key === 'Enter' && (event.metaKey || event.ctrlKey)

// ───────────── The thread ─────────────

/** What the workbench says before anything was said in the session. */
export const EMPTY_THREAD = 'Nothing was said yet. Ask for angles, or write what you think about the idea: the AI answers with ways to make the post, each scored honestly.'

/** The turns as the thread shows them: an owner's turn with nothing typed still says what was asked. */
export function threadOf(turns: readonly StudioTurn[]): { turn: StudioTurn; mine: boolean; askLabel: string | null }[] {
  return turns.map((turn) => ({
    turn,
    mine: turn.role === 'owner',
    askLabel: turn.role === 'owner' ? TURN_ASK_LABEL[turn.ask] : null
  }))
}

// ───────────── An angle ─────────────

/** What the two toggles of a card do next: a kept angle is let go back to plain, a dropped one is brought back. */
export function angleToggles(status: AngleStatus): {
  keep: { label: string; pressed: boolean; next: AngleStatus }
  drop: { label: string; pressed: boolean; next: AngleStatus }
} {
  return {
    keep: {
      label: status === 'kept' ? 'Kept' : 'Keep',
      pressed: status === 'kept',
      next: status === 'kept' ? 'new' : 'kept'
    },
    drop: {
      label: status === 'dropped' ? 'Dropped' : 'Drop',
      pressed: status === 'dropped',
      next: status === 'dropped' ? 'new' : 'dropped'
    }
  }
}

/** "from: A + B" for an angle made by a cross; null otherwise. */
export const crossedFrom = (angle: Pick<StudioAngle, 'parents'>): string | null => (angle.parents.length > 0 ? angle.parents.map((parent) => parent.title).join(' + ') : null)

// ───────────── Crossing ─────────────

/** Ticks or unticks an angle for a cross. A fourth is not taken: three at most go into one cross. */
export function toggleCross(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((other) => other !== id)
  return selected.length >= CROSS_MAX ? [...selected] : [...selected, id]
}

export const canTickCross = (selected: readonly string[], id: string): boolean => selected.includes(id) || selected.length < CROSS_MAX

export interface CrossBarModel {
  label: string
  canCross: boolean
  hint: string | null
}

/** The bar that appears once an angle is ticked; null while none is. */
export function crossBar(selected: number): CrossBarModel | null {
  if (selected <= 0) return null
  return {
    label: `Cross selected (${selected})`,
    canCross: selected >= CROSS_MIN && selected <= CROSS_MAX,
    hint: selected < CROSS_MIN ? 'Select one more angle to cross.' : selected >= CROSS_MAX ? 'Three angles at most go into one cross.' : null
  }
}

/** The ticks that still name an angle of the session that is not dropped: an angle dropped or gone is no part of a cross. */
export function liveSelection(selected: readonly string[], session: Pick<StudioSessionDetail, 'angles'>): string[] {
  return selected.filter((id) => session.angles.some((angle) => angle.id === id && angle.status !== 'dropped'))
}

// ───────────── The views ─────────────

export type WorkbenchView = 'thread' | 'kept'

/** The two views of a workbench: the conversation, and the kept angles side by side. The second names how many there are. */
export function viewOptions(session: Pick<StudioSessionDetail, 'angles'>): { value: WorkbenchView; label: string }[] {
  return [
    { value: 'thread', label: 'Conversation' },
    { value: 'kept', label: `Kept angles (${keptOf(session).length})` }
  ]
}

export const NO_KEPT = 'No angle is kept yet. Press Keep on the ones worth a second look: they are shown here side by side.'

/** The angle the post is made from, or null. */
export const chosenOf = (session: Pick<StudioSessionDetail, 'angles' | 'chosenAngleId'>): StudioAngle | null => session.angles.find((angle) => angle.id === session.chosenAngleId) ?? null

// ───────────── Recent sessions ─────────────

/** What a session says about itself in the list: how much was said, how many angles are kept, and the chosen one. */
export function sessionLine(session: Pick<StudioSessionListItem, 'turns' | 'kept'>): string {
  const said = session.turns === 0 ? 'Nothing said yet' : `${Math.ceil(session.turns / 2)} ${Math.ceil(session.turns / 2) === 1 ? 'exchange' : 'exchanges'}`
  return session.kept > 0 ? `${said} · ${session.kept} kept` : said
}

/** The line that opens the list of recent sessions. */
export const sessionsLine = (count: number): string => (count === 0 ? 'Develop a topic in the workbench' : count === 1 ? 'Workbench: 1 recent session' : `Workbench: ${count} recent sessions`)
