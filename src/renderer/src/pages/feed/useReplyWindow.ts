import { useEffect, useRef, useState, type RefObject } from 'react'
import type { FindingReplyPlace, FindingSendResult } from '../../../../shared/api'
import type { Finding, FindingComment, Id } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { useReplyPrice } from '../review/send-ways'
import { nextAsk, openingMove, placeKey, scheduledLine, sendBlock, sendLine, storedText, withRound, type Doing, type Place, type Round } from './reply-composer'

interface Kept {
  text: string
  rounds: Round[]
}

/** What each place of each thread holds while the app is open, so going to another post and back does not lose the text the owner was working on. */
const kept = new Map<string, Kept>()

/** The text of the window and the rounds that led to it. `latest` is what they are now, for a press that ends after the owner went on typing. */
function useReplyText(key: string) {
  const [text, setText] = useState(kept.get(key)?.text ?? '')
  const [rounds, setRounds] = useState<Round[]>(kept.get(key)?.rounds ?? [])
  const latest = useRef({ text, rounds })
  latest.current = { text, rounds }
  /** Puts a text in the window and keeps it for this place. */
  const hold = (next: string, withRounds: Round[] = latest.current.rounds): void => {
    kept.set(key, { text: next, rounds: withRounds })
    setText(next)
  }
  return { text, rounds, setRounds, latest, hold }
}

type ReplyText = ReturnType<typeof useReplyText>

interface ReplyPlace {
  findingId: Id
  /** The comment that is answered; null for the post itself. */
  comment: FindingComment | null
  /** The item that already holds an answer at this place, or null. */
  here: FindingReplyPlace | null
  /** What the application knows of the place is in. */
  known: boolean
  /** Why nothing can be sent from this post now (an empty text when it can), and the account that would speak. */
  blocked: string
  accountLabel: string
}

function useReplyPlace(findingId: Id, place: Place, comments: readonly FindingComment[]): ReplyPlace {
  const { data, loading } = useQuery('findings.replies', { id: findingId }, ['opportunities'])
  const position = place === 'post' ? null : place
  return {
    findingId,
    comment: comments.find((c) => c.position === position) ?? null,
    here: data?.places.find((p) => p.position === position) ?? null,
    known: data !== undefined || !loading,
    blocked: data?.blocked ?? '',
    accountLabel: data?.accountLabel ?? ''
  }
}

/** The owner looked at the post and says what happened to a comment whose result is not known. */
function useSettle(here: FindingReplyPlace | null, onSettled: () => void) {
  return useAction(async (outcome: 'published' | 'not_published') => {
    if (!here) return
    await call('opportunities.resolveUnknown', { id: here.opportunityId, outcome })
    onSettled()
  })
}

/**
 * The owner's presses about this exact text: Send now, Schedule, take it off the schedule, Edit in full, and saying what happened to a comment whose result is
 * not known. Each sends the text as it stands at the press.
 */
function useReplyPresses({ findingId, comment, here }: Pick<ReplyPlace, 'findingId' | 'comment' | 'here'>, latest: RefObject<{ text: string }>) {
  // "Edit in full": the item that holds this comment while its full card is shown in place of the window.
  const [fullId, setFullId] = useState<string | null>(null)
  const [result, setResult] = useState<FindingSendResult | null>(null)
  const [attempt, setAttempt] = useState<Doing>('send')
  const where = comment ? { position: comment.position, author: comment.author, text: comment.text } : null
  const [post, posting] = useAction(async () => {
    setResult(null)
    setAttempt('send')
    setResult(await call('findings.send', { id: findingId, place: where, text: latest.current.text }))
  })
  const [plan, planning] = useAction(async (at: string) => {
    setResult(null)
    setAttempt('schedule')
    setResult(await call('findings.schedule', { id: findingId, place: where, text: latest.current.text, at }))
  })
  const [cancelPlan, cancelling] = useAction(async () => {
    if (!here) return
    await call('findings.unschedule', { opportunityId: here.opportunityId })
    setResult(null)
  })
  const [openFull, opening] = useAction(async () => {
    const answer = await call('findings.saveDraft', { id: findingId, place: where, text: latest.current.text })
    setFullId(answer.opportunityId)
  })
  const [settle, settling] = useSettle(here, () => setResult(null))
  return {
    fullId,
    result,
    attempt,
    closeFull: (): void => {
      setResult(null)
      setFullId(null)
    },
    post: (): void => void post(),
    plan: (at: string): void => void plan(at),
    cancelPlan: (): void => void cancelPlan(),
    openFull: (): void => void openFull(),
    settle: (outcome: 'published' | 'not_published'): void => void settle(outcome),
    posting: posting.busy,
    /** The AI is at work in the browser, or the application is putting the text on its schedule. */
    sending: posting.busy || planning.busy,
    settling: settling.busy,
    working: posting.busy || planning.busy || cancelling.busy || opening.busy,
    error: posting.error ?? planning.error ?? cancelling.error ?? opening.error ?? settling.error
  }
}

type ReplyPresses = ReturnType<typeof useReplyPresses>

/** "Scheduled for today 7:00 pm", or null when nothing is planned. */
function plannedWords(here: FindingReplyPlace | null, result: FindingSendResult | null, text: string): string | null {
  // The time a comment is planned for comes from the item (so it survives closing the window); the answer of the press that just planned it covers the moment before it is reloaded.
  if (here?.scheduledAt) return scheduledLine(here, text, new Date())
  return result?.state === 'scheduled' && result.at ? scheduledLine({ scheduledAt: result.at, text }, text, new Date()) : null
}

/** Copying the text, and how it went until the text changes (`forget`). */
function useCopy(text: string) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }
  return { copied, copy: (): void => void copy(), forget: (): void => setCopied(null) }
}

/** The wish for the next round, and the round itself: the AI writes the text again from what stands in the window. */
function useReplyRounds(findingId: Id, place: Place, { latest, hold, setRounds }: ReplyText, onWritten: () => void) {
  const [wish, setWish] = useState('')
  const [ask, asking] = useAction(async (instruction: string) => {
    const { current, instruction: said } = nextAsk(latest.current.text, instruction)
    const answer = await call('findings.writeReply', { id: findingId, place: place === 'post' ? null : place, current, instruction: said })
    const next = withRound(latest.current.rounds, said, answer.text)
    hold(answer.text, next)
    setRounds(next)
    setWish('')
    onWritten()
  })
  return { wish, setWish, ask, asking }
}

/**
 * The first text is written when the window opens, unless this place already has one: one the window kept, or one the item holds (planned, or kept by
 * "Edit in full"). What the item holds is known once its answer is in (`known`).
 */
function useOpeningText({ key, known, here, initialWish }: { key: string; known: boolean; here: FindingReplyPlace | null; initialWish: string }, ask: (wish: string) => Promise<void>, hold: ReplyText['hold']): void {
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !known) return
    const move = openingMove({ initialWish, kept: kept.has(key), stored: storedText(here) })
    if (move.move === 'nothing') return
    started.current = true
    if (move.move === 'show') {
      hold(move.text, [])
      return
    }
    void ask(move.wish)
  }, [key, ask, hold, known, here, initialWish])
}

function sentLine({ result, attempt }: ReplyPresses): ReturnType<typeof sendLine> | null {
  return result && result.state !== 'scheduled' ? sendLine(result, new Date(), attempt) : null
}

export interface ReplyWindowArgs {
  finding: Finding
  place: Place
  comments: FindingComment[]
  initialWish: string
}

/** Everything the reply window knows and does; the window only draws it. */
export function useReplyWindow({ finding, place, comments, initialWish }: ReplyWindowArgs) {
  const key = placeKey(finding.id, place)
  const draft = useReplyText(key)
  const { text, latest, hold } = draft
  const at = useReplyPlace(finding.id, place, comments)
  const { comment, here } = at
  const price = useReplyPrice(finding.channelId)
  const presses = useReplyPresses(at, latest)
  const { copied, copy, forget } = useCopy(text)
  const { wish, setWish, ask, asking } = useReplyRounds(finding.id, place, draft, forget)
  useOpeningText({ key, known: at.known, here, initialWish }, ask, hold)

  // Back from the full card: the text is whatever the card kept.
  const backFromFull = (): void => {
    const stored = storedText(here)
    if (stored !== null) hold(stored)
    presses.closeFull()
  }
  const type = (next: string): void => {
    hold(next)
    forget()
  }
  return {
    text,
    rounds: draft.rounds,
    type,
    wish,
    setWish,
    ask: (instruction: string): void => void ask(instruction),
    asking,
    copied,
    copy,
    comment,
    price,
    accountLabel: at.accountLabel,
    presses,
    backFromFull,
    stopped: sendBlock({ text, blocked: at.blocked, state: here?.state ?? null, comment, busy: presses.working }),
    line: sentLine(presses),
    plannedLine: plannedWords(here, presses.result, text),
    /** What happened to the comment that was sent here is not known: the owner says it. */
    unknown: here?.state === 'unknown_result' && !presses.posting
  }
}

export type ReplyWindow = ReturnType<typeof useReplyWindow>
