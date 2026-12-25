// The AI engines, and one run of an engine as the person watches it.

import type { Id, IsoTime } from './basics'

export type EngineId = 'claude' | 'codex'

/** A model an AI engine offers: `id` is the name `--model` takes, `label` and `description` are the engine's own words for it. */
export interface EngineModel {
  id: string
  label: string
  description: string
}

export interface EngineStatus {
  id: EngineId
  label: string
  installed: boolean
  version: string | null
  path: string | null
  /** True when a trivial task completed successfully. */
  ready: boolean
  detail: string
  checkedAt: IsoTime
}

/** One run of an AI engine for the person to watch (progress of every AI help and mission): what it does, for how long, the latest lines. */
export interface AiTaskState {
  id: Id
  /** What it is in words, e.g. "Proposing a profile". */
  title: string
  engineLabel: string
  /** What it is about (a profile, an account), so the block that started it can show only its own. */
  subject: string | null
  startedAt: IsoTime
  finishedAt: IsoTime | null
  status: 'running' | 'done' | 'failed' | 'stopped'
  /** The latest lines, oldest first. */
  lines: string[]
  error: string | null
}
