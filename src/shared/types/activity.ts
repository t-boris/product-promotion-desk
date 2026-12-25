// What the application does and did: runs, the log, what needs the owner (REQ-005, REQ-006).

import type { Id, IsoTime } from './basics'

export type RunKind = 'monitor' | 'analysis' | 'send' | 'reconcile' | 'metrics' | 'assess' | 'draft'
export type RunStatus = 'running' | 'ok' | 'failed' | 'skipped' | 'suspended'

export interface Run {
  id: Id
  kind: RunKind
  channelId: Id | null
  productId: Id | null
  status: RunStatus
  startedAt: IsoTime
  finishedAt: IsoTime | null
  summary: string
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEvent {
  id: number
  ts: IsoTime
  level: LogLevel
  source: string
  message: string
  channelId: Id | null
}

export type AttentionKind =
  | 'approval'
  | 'draft'
  | 'question'
  | 'login'
  | 'captcha'
  | 'connection'
  | 'error'
  | 'unknown_result'

export interface AttentionItem {
  id: string
  kind: AttentionKind
  title: string
  detail: string
  refType: 'opportunity' | 'channel' | 'account' | 'product' | 'action'
  refId: Id
  createdAt: IsoTime
}

export interface AutomationState {
  /** User paused all automation. */
  paused: boolean
  /** The scheduler loop is alive. */
  running: boolean
  activeRuns: number
  lastTickAt: IsoTime | null
  nextDueAt: IsoTime | null
  /** True while no application window is open. */
  background: boolean
}
