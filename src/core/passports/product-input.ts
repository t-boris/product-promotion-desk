// Validation of what the UI sends about products and their goals. Everything crossing the API boundary is untrusted.

import { ApiError } from '../../shared/api'
import { MAX_LOCATION_LENGTH, cleanLocation } from '../../shared/post-location'
import type { PromotionGoalInput } from '../../shared/types'
import { normalizeHttpUrl } from './url-reader'

const MAX_NAME = 120
const MAX_DESCRIPTION = 60_000

export function requireId(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value) throw new ApiError('invalid_input', `${what} is missing.`)
  return value
}

export function parseName(value: unknown): string {
  const name = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (!name) throw new ApiError('invalid_input', 'Give the product a name.')
  if (name.length > MAX_NAME) throw new ApiError('invalid_input', `The name is too long (limit ${MAX_NAME} characters).`)
  return name
}

/** undefined = not given; null = cleared; otherwise the normalized value. */
export function parseOptionalUrl(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null || (typeof value === 'string' && !value.trim())) return null
  return normalizeHttpUrl(value as string)
}

export function parseOptionalDescription(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value !== 'string') throw new ApiError('invalid_input', 'The description must be text.')
  const text = value.trim()
  if (text.length > MAX_DESCRIPTION) throw new ApiError('invalid_input', `The description is too long (limit ${MAX_DESCRIPTION} characters).`)
  return text || null
}

/** The product's own place of posts (DEC-002): a few words, or nothing (null), which means the application's. */
export function parseOptionalLocation(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value !== null && typeof value !== 'string') throw new ApiError('invalid_input', 'The place of posts must be text.')
  const place = cleanLocation(value)
  if (place && place.length > MAX_LOCATION_LENGTH) throw new ApiError('invalid_input', `A place is at most ${MAX_LOCATION_LENGTH} characters.`)
  return place
}

export function parseGoal(value: unknown): PromotionGoalInput {
  const goal = (value ?? {}) as Partial<PromotionGoalInput>
  const metrics = Array.isArray(goal.successMetrics) ? goal.successMetrics : []
  const targetAction = typeof goal.targetAction === 'string' ? goal.targetAction.trim().slice(0, 500) : ''
  if (!targetAction) throw new ApiError('invalid_input', 'A goal needs a target action: what a person should do.')
  return {
    ...(typeof goal.id === 'string' && goal.id ? { id: goal.id } : {}),
    targetAction,
    successMetrics: metrics.filter((m): m is string => typeof m === 'string').map((m) => m.trim().slice(0, 300)).filter(Boolean).slice(0, 30),
    notes: typeof goal.notes === 'string' ? goal.notes.trim().slice(0, 5000) : ''
  }
}
