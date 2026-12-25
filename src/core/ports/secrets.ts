// Passwords and keys: where they are kept, and how one reaches the clipboard.

import type { VaultUnavailable } from '../../shared/types'

/** Where passwords are kept (DEC-014): encrypted by the operating system, never in the database. The core never sees how. */
export interface SecretStore {
  /**
   * Whether the system can encrypt now. This asks the keychain, and macOS may show a prompt for it, so only a save, a reveal or a
   * sign-in calls it. It is asynchronous so that an open prompt does not stop the application.
   */
  available(): Promise<boolean>
  /** Why the vault is known not to work, from the last real attempt; null while it worked or nobody has tried. Never asks the keychain. */
  blocked(): VaultUnavailable | null
  /** Whether a value is stored under the key. Reads the vault file only, never the keychain, so it never prompts. */
  has(key: string): boolean
  /** The value, or null when none is stored. Throws `SecretOpenError` when one is stored and cannot be opened. */
  get(key: string): Promise<string | null>
  /** Throws if the vault is unavailable; nothing is ever stored in plain text. */
  set(key: string, value: string): Promise<void>
  delete(key: string): void
  /** The keys of every stored value. Reads the vault file only, never the keychain. */
  keys(): string[]
  /**
   * A short text that changes whenever a value under one of the chosen keys is stored, changed or removed. Reads the vault file only, never
   * the keychain: the cloud copy compares it with the one of its last copy of the secrets.
   */
  fingerprint(include: (key: string) => boolean): string
}

/**
 * A value is stored but cannot be opened. `blocked` says why when the whole vault is unusable (macOS refused the app its keychain item, or
 * there is no keychain); it is null when the keychain answered and only this value cannot be read (it was made with another key).
 */
export class SecretOpenError extends Error {
  readonly blocked: VaultUnavailable | null
  constructor(blocked: VaultUnavailable | null) {
    super('A stored value cannot be opened.')
    this.name = 'SecretOpenError'
    this.blocked = blocked
  }
}

/** Puts a secret on the clipboard for a limited time. Supplied by the main process. */
export interface SecretClipboard {
  copy(text: string, clearAfterMs: number): void
}
