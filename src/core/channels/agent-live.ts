// The runs of the AI on the accounts, kept where the UI can read them: which mission or looks an account has, what each says while it works, the
// question it waits on, and how it ended.

import type { AgentQuestion, AgentRun, MissionKind } from '../../shared/types'
import type { MissionStatus } from '../browser-agent/toolbox'
import type { Core } from '../core'
import type { AgentTask } from '../ports'
import { MISSIONS, onlyLooks } from './agent-missions'

const MAX_LINES = 80
/** How long scheduled looks keep off an account after a mission that acts ended there, so a stopped look is not started again at once. */
const LOOK_REST_MS = 5 * 60_000

export interface Live {
  run: AgentRun
  abort: AbortController
  /** Set while the AI waits for the owner. */
  answer: { resolve: (text: string) => void; reject: (error: Error) => void } | null
  /** What the AI said about how it ended. */
  reported: { status: MissionStatus; reason: string } | null
  /** The last question the AI asked and the owner's answer: the source of a rule the AI keeps from it. */
  exchange: { question: string; answer: string } | null
  /** The mission's own page and window in the account's browser: made when it starts, closed when it ends, and never the page of anything else. */
  task: AgentTask | null
  /** The look was stopped so that a mission that acts could start: it ends as `busy`, nobody's failure, and the schedule tries it again. */
  gaveWay: boolean
  /** True once the mission's work has let go of its page and window; `over` resolves at that moment. */
  done: boolean
  over: Promise<void>
  end: () => void
}

export class LiveRuns {
  /** The mission of an account that acts (a sign-in, a profile, a join, a publication): one at a time, and never beside a look. */
  private readonly missions = new Map<string, Live>()
  /** The looks of an account: the ones running and the last one that ended (the screen reads how it ended). They only read and nobody is asked anything. */
  private readonly looks = new Map<string, Live[]>()
  /** Who waits for a change on an account: a run there ending, or a place in its line freed. */
  private readonly sleepers = new Map<string, Set<() => void>>()
  /** Until when (clock milliseconds) scheduled looks keep off an account, after a mission that acts ended there. */
  private readonly restUntil = new Map<string, number>()

  constructor(private readonly core: Core) {}

  // ───────────── which runs an account has ─────────────

  /** A run that begins now: running, with the opening words of its kind, and not yet over. */
  begin(accountId: string, kind: MissionKind, channelId?: string): Live {
    let end = (): void => undefined
    const live: Live = {
      abort: new AbortController(),
      answer: null,
      reported: null,
      exchange: null,
      task: null,
      gaveWay: false,
      done: false,
      over: new Promise<void>((resolve) => (end = resolve)),
      end: () => {
        live.done = true
        end()
      },
      run: {
        accountId,
        kind,
        ...(channelId ? { channelId } : {}),
        status: 'running',
        summary: MISSIONS[kind].opening,
        lines: [],
        typed: [],
        question: null,
        learned: [],
        startedAt: this.core.clock.now().toISOString(),
        finishedAt: null
      }
    }
    return live
  }

  /** The account is this mission's: the one that acts there from now on. */
  keepMission(live: Live): void {
    this.missions.set(live.run.accountId, live)
  }

  /** Adds a look to the account's: beside the ones running, and in place of all that ended but the last. */
  keepLook(live: Live): void {
    const kept = this.looks.get(live.run.accountId) ?? []
    const lastEnded = kept.filter((other) => other.run.status !== 'running').at(-1)
    this.looks.set(live.run.accountId, [...(lastEnded ? [lastEnded] : []), ...kept.filter((other) => other.run.status === 'running'), live])
  }

  /** Every run of the account that is kept: the one that acts, then the looks. */
  of(accountId: string): Live[] {
    const acting = this.missions.get(accountId)
    return [...(acting ? [acting] : []), ...(this.looks.get(accountId) ?? [])]
  }

  /** The run the screen shows: of those running the one that began last, else how the last one ended. */
  latest(accountId: string): Live | undefined {
    const all = this.of(accountId)
    const running = all.filter((live) => live.run.status === 'running')
    return (running.length > 0 ? running : all).reduce<Live | undefined>((latest, live) => (!latest || live.run.startedAt >= latest.run.startedAt ? live : latest), undefined)
  }

  /** The mission that acts running on the account now, if any. */
  acting(accountId: string): Live | null {
    const live = this.missions.get(accountId)
    return live?.run.status === 'running' ? live : null
  }

  /** True while a mission, or a look, is running on the account. */
  working(accountId: string): boolean {
    return this.of(accountId).some((live) => live.run.status === 'running')
  }

  /** Whether a mission that acts ended on the account so lately that the schedule keeps its looks off it. */
  resting(accountId: string): boolean {
    return this.core.clock.now().getTime() < (this.restUntil.get(accountId) ?? 0)
  }

  /** Waits until something changes on the account (a run ends, a place in its line is freed) or `ms` pass, whichever comes first. */
  pause(accountId: string, ms: number): Promise<void> {
    return new Promise((resolve) => {
      const sleepers = this.sleepers.get(accountId) ?? new Set<() => void>()
      this.sleepers.set(accountId, sleepers)
      const wake = (): void => {
        clearTimeout(timer)
        sleepers.delete(wake)
        resolve()
      }
      const timer = setTimeout(wake, ms)
      timer.unref?.()
      sleepers.add(wake)
    })
  }

  wake(accountId: string): void {
    for (const wake of [...(this.sleepers.get(accountId) ?? [])]) wake()
  }

  // ───────────── the question to the owner ─────────────

  /** Every question an AI is waiting on now, with its account. */
  waitingQuestions(): { accountId: string; question: AgentQuestion }[] {
    return [...this.missions].flatMap(([accountId, live]) => (live.run.status === 'running' && live.run.question ? [{ accountId, question: live.run.question }] : []))
  }

  /** The owner's answer to the question the account's mission waits on; the mission, or null when the account has none. */
  answer(accountId: string, answer: string): Live | null {
    const live = this.missions.get(accountId)
    if (!live) return null
    if (live.run.status === 'running' && live.answer) {
      const { resolve } = live.answer
      const text = answer.trim().slice(0, 500)
      live.exchange = { question: live.run.question?.text ?? '', answer: text }
      live.answer = null
      live.run.question = null
      this.core.events.changed('accounts', 'attention')
      resolve(text || 'done')
    }
    return live
  }

  /** The AI asks the owner something; resolves with the answer, rejects when the task is stopped. */
  ask(live: Live, text: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      if (live.run.status !== 'running') return reject(new Error('The mission is over.'))
      live.answer = { resolve, reject }
      live.run.question = { text: text.slice(0, 500), askedAt: this.core.clock.now().toISOString() }
      live.run.summary = 'The AI needs you.'
      this.core.events.changed('accounts', 'attention')
    })
  }

  dropQuestion(live: Live, why: string): void {
    live.run.question = null
    const pending = live.answer
    live.answer = null
    pending?.reject(new Error(why))
  }

  // ───────────── what a run says, and how it ends ─────────────

  note(live: Live, label: string, value: string): void {
    if (live.run.status !== 'running') return
    const existing = live.run.typed.find((t) => t.label === label)
    if (existing) existing.value = value
    else live.run.typed.push({ label, value })
  }

  say(live: Live, line: string): void {
    if (live.run.status !== 'running') return
    live.run.lines.push(line)
    if (live.run.lines.length > MAX_LINES) live.run.lines.shift()
    live.run.summary = line
    this.core.events.changed('accounts')
  }

  /** What the engine said last, as one short line of the run. */
  sayLastWords(live: Live, said: string): void {
    if (said.trim()) this.say(live, `The AI: ${said.trim().replace(/\s+/g, ' ').slice(0, 240)}`)
  }

  finish(live: Live, status: AgentRun['status'], summary: string): void {
    live.run.status = status
    live.run.summary = summary
    live.run.question = null
    live.run.finishedAt = this.core.clock.now().toISOString()
    // The window the AI worked in is closed with the mission: whatever the owner needs to continue they open themselves.
    void live.task?.close()
    // After a mission that acts, the schedule keeps its looks off the account for a few minutes: a look stopped for it does not start again at once.
    if (!onlyLooks(live.run.kind)) this.restUntil.set(live.run.accountId, this.core.clock.now().getTime() + LOOK_REST_MS)
    this.wake(live.run.accountId)
    this.core.events.changed('accounts', 'attention')
  }

  /** The Stop of one run: its engine is ended, a question it waits on is dropped, and it is finished as stopped with the words given. */
  halt(live: Live, summary: string): void {
    live.abort.abort()
    this.dropQuestion(live, 'The owner stopped this task.')
    this.finish(live, 'stopped', summary)
  }
}

/** A copy of the run for the screen: what the AI does next does not change it. */
export const snapshot = (run: AgentRun): AgentRun => ({ ...run, lines: [...run.lines], typed: run.typed.map((t) => ({ ...t })), question: run.question ? { ...run.question } : null, learned: run.learned.map((l) => ({ ...l })) })
