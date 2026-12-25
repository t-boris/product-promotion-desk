// What the parts of a visit to a website share (REQ-012): what the application gives the visit and is told by it, and the answers the AI gets.

import { oneLine } from '../assist/kit'
import type { McpToolResult } from '../mcp/protocol'
import { cleanText, NOTE_LEFT_OUT, safeLine } from '../pipeline/triage-prompt'
import type { BrowserPage } from '../ports'
import type { ConsequenceKind } from './visit-consequence'
import type { VisitSite } from './visit-site'

export type VisitEnding = { ended: 'done' | 'refused' | 'no_sign_in' | 'failed'; step: number | null; reason: string }

export interface VisitSetup {
  site: VisitSite
  /** The language of the application, for what the owner reads. */
  language: 'en' | 'ru'
  /** A retry: the steps as they were planned, and the numbers of the ones that are done. */
  titles?: string[]
  done?: number[]
  minGapMs: number
  now?: () => number
  planned(titles: string[]): void
  /** The recording runs when it resolves. */
  stepStarted(n: number): Promise<void>
  /** The application takes its screenshot before it resolves. */
  stepDone(n: number, saw: string): Promise<void>
  at(address: string): void
  /** Ask the owner; the recording stands still until the answer. */
  askSignIn(): Promise<boolean>
  askPermission(wanted: { step: number; press: string; kind: ConsequenceKind }): Promise<boolean>
  ended(end: VisitEnding): void
}

/** What carries the visit: its page, its log and its clock. */
export interface VisitHost {
  withPage<T>(work: (page: BrowserPage) => Promise<T>): Promise<T>
  sleep(ms: number): Promise<void>
  say(line: string): void
  /** How long one call waits for the owner before it asks the AI to call again. */
  waitMs: number
}

/** Something that is done after the page was let go of. */
export interface Later {
  later: () => Promise<McpToolResult>
}

/** Asks the owner for the one press, and makes it only after a yes. */
export type Permit = (kind: ConsequenceKind, press: string, make: () => Promise<McpToolResult>) => Promise<McpToolResult>

export const ok = (text: string): McpToolResult => ({ text })
export const fail = (text: string): McpToolResult => ({ text, isError: true })
/** An argument of a call as a text; empty when it is none. */
export const str = (value: unknown): string => (typeof value === 'string' ? value : '')
export const START_FIRST = 'Start the step first (visit_step): what is done outside a step is not filmed.'

/** The longest name of a control that is said to the owner. */
export const PRESS_MAX = 80
const NAMELESS = { en: 'a button without a name', ru: 'кнопка без названия' }

/** The first of the names as the owner reads it. */
export function nameFor(names: string[], language: VisitSetup['language']): string {
  return oneLine(cleanText(names[0] ?? ''), PRESS_MAX) || NAMELESS[language]
}

/** One line the AI wrote for the owner, without hidden characters, addresses and instructions; null when there is nothing left to show. */
export function told(value: string, max: number): string | null {
  const line = safeLine(value, max, true)
  return line === null || line === NOTE_LEFT_OUT ? null : line
}
