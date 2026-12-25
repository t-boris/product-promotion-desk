// The owner's account of the cloud copy on this computer: the session cookie is kept in this Mac's vault (never in the database or a log),
// and a short-lived token is made from it when a call needs one, kept until shortly before it ends.

import { noteProblem } from '../../shared/problems'
import { SecretOpenError, type SecretStore } from '../ports'
import { CloudError, tokenExpiry, type NeonAuth, type TokenSource } from './client'
import { CLOUD_SECRETS_KEY, CLOUD_SESSION_KEY } from './secrets-copy'
import { CLOUD_WORDS } from './words'

/** A token is renewed this long before it ends. */
const RENEW_BEFORE_MS = 60_000
/** A token whose end cannot be read is kept this long (the cloud's are 15 minutes). */
const UNKNOWN_LIFE_MS = 10 * 60_000

export class CloudAccount implements TokenSource {
  private cached: { jwt: string; until: number } | null = null
  private inFlight: Promise<string> | null = null

  constructor(
    private readonly auth: NeonAuth,
    private readonly secrets: SecretStore,
    private readonly nowMs: () => number
  ) {}

  /** Whether a session is kept on this Mac. Reads the vault file only. */
  hasSession(): boolean {
    return this.secrets.has(CLOUD_SESSION_KEY)
  }

  /** Signs up or in and keeps the session on this Mac. */
  async enter(kind: 'sign-up' | 'sign-in', email: string, password: string): Promise<void> {
    const cookie = kind === 'sign-up' ? await this.auth.signUp(email, password) : await this.auth.signIn(email, password)
    try {
      await this.secrets.set(CLOUD_SESSION_KEY, cookie)
    } catch {
      throw new CloudError('failed', CLOUD_WORDS.vaultUnavailable)
    }
    this.cached = null
  }

  token(): Promise<string> {
    if (this.cached && this.cached.until - RENEW_BEFORE_MS > this.nowMs()) return Promise.resolve(this.cached.jwt)
    // Several transfers at once ask together: one question to the cloud.
    this.inFlight ??= this.fetchToken().finally(() => (this.inFlight = null))
    return this.inFlight
  }

  forget(): void {
    this.cached = null
  }

  private async fetchToken(): Promise<string> {
    let cookie: string | null
    try {
      cookie = await this.secrets.get(CLOUD_SESSION_KEY)
    } catch (error) {
      throw new CloudError('session_ended', error instanceof SecretOpenError ? CLOUD_WORDS.sessionUnreadable : CLOUD_WORDS.sessionEnded)
    }
    if (!cookie) throw new CloudError('session_ended', CLOUD_WORDS.sessionEnded)
    const session = await this.auth.session(cookie)
    if (!session) throw new CloudError('session_ended', CLOUD_WORDS.sessionEnded)
    if (session.cookie !== cookie) await this.secrets.set(CLOUD_SESSION_KEY, session.cookie).catch(() => undefined)
    this.cached = { jwt: session.jwt, until: tokenExpiry(session.jwt) ?? this.nowMs() + UNKNOWN_LIFE_MS }
    return session.jwt
  }

  /** Ends the session in the cloud when it can, and forgets it and the secrets key on this Mac whatever the cloud says. */
  async signOut(): Promise<void> {
    try {
      const cookie = await this.secrets.get(CLOUD_SESSION_KEY)
      if (cookie) await this.auth.signOut(cookie)
    } catch (error) {
      // Offline or unreadable: the session is forgotten here anyway and ends by itself in the cloud.
      noteProblem('cloud', 'The session was not ended in the cloud', error)
    }
    this.secrets.delete(CLOUD_SESSION_KEY)
    this.secrets.delete(CLOUD_SECRETS_KEY)
    this.cached = null
  }
}
