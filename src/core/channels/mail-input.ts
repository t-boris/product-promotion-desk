// What the owner types about a base mailbox (REQ-013): the IMAP server, the user name, the webmail address and the passwords, checked in one place.

import { ApiError } from '../../shared/api'

const MAX_HOST = 253
const MAX_USER = 254
const MAX_PASSWORD = 256
const MAX_URL = 500

const HOST_PATTERN = /^[a-z0-9.-]+$/i

export function cleanHost(input: unknown): string | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'string') throw new ApiError('invalid_input', 'The IMAP host must be a server name.')
  const trimmed = input.trim().toLowerCase()
  if (trimmed === '') return null
  if (trimmed.length > MAX_HOST || !HOST_PATTERN.test(trimmed) || !trimmed.includes('.')) {
    if (trimmed !== 'localhost') throw new ApiError('invalid_input', 'The IMAP host must be a valid hostname (for example, imap.gmail.com).')
  }
  return trimmed
}

export function cleanPort(input: unknown, fallback = 993): number {
  if (input === undefined || input === null) return fallback
  const n = Number(input)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new ApiError('invalid_input', 'The IMAP port must be a whole number between 1 and 65535.')
  return n
}

/** The IMAP user name; null means the mailbox's own address is used. */
export function cleanUser(input: string | null): string | null {
  const user = input === null ? null : String(input).trim() || null
  if (user && user.length > MAX_USER) throw new ApiError('invalid_input', `The IMAP username is too long (limit ${MAX_USER} characters).`)
  return user
}

export function cleanWebmailUrl(input: unknown): string | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'string') throw new ApiError('invalid_input', 'The webmail address must be an http(s) URL.')
  const trimmed = input.trim()
  if (trimmed === '') return null
  if (trimmed.length > MAX_URL || !/^https?:\/\//i.test(trimmed)) throw new ApiError('invalid_input', 'The webmail address must start with http:// or https://.')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new ApiError('invalid_input', 'The webmail address is not a valid URL.')
  }
  if (parsed.username || parsed.password) throw new ApiError('invalid_input', 'The webmail address must not contain credentials.')
  return parsed.toString()
}

export function checkPasswordInput(raw: unknown, label: string): string {
  const password = typeof raw === 'string' ? raw : ''
  if (password === '') throw new ApiError('invalid_input', `${label} is required.`)
  if (password.length > MAX_PASSWORD) throw new ApiError('invalid_input', `${label} is too long (limit ${MAX_PASSWORD} characters).`)
  if ([...password].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    throw new ApiError('invalid_input', `${label} contains a control character or line break. Check what was pasted.`)
  }
  return password
}
