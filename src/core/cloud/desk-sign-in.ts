// Signing in to the cloud copy and out of it. After a sign-in the desk decides what this computer is: the holder of the work, or a
// computer the work is not on.

import { ApiError } from '../../shared/api'
import { CloudError, type Desk } from './client'
import type { DeskHolder } from './desk-holder'
import { reasonOf, type DeskRun } from './desk-run'
import type { CloudLocalState } from './local'
import { CLOUD_SECRETS_KEY, deriveSecretsKey, newSalt } from './secrets-copy'
import { CLOUD_WORDS, cloudRefused, signedInElsewhere } from './words'

/** A refusal of the cloud as the API says it: a wrong password is the owner's input, the rest a failure, both in the cloud's words. */
export function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof CloudError) return new ApiError(error.code === 'refused' ? 'invalid_input' : 'failed', error.message)
  return new ApiError('failed', reasonOf(error))
}

/** The address as it is signed in with; refuses an address or a password that cannot be right before the cloud is asked. */
function checkedEmail(rawEmail: string, password: string): string {
  const email = String(rawEmail ?? '').trim()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('invalid_input', CLOUD_WORDS.badEmail)
  if (typeof password !== 'string' || password.length < 8) throw new ApiError('invalid_input', CLOUD_WORDS.passwordShort)
  return email
}

/** Where the desk says the work is, seen from this computer; `let-go`: saved, and nobody holds it. */
type Whereabouts = 'here' | 'another' | 'let-go' | 'never-saved'

function whereabouts(desk: Desk | null, computerId: string): Whereabouts {
  if (desk?.holderId) return desk.holderId === computerId ? 'here' : 'another'
  return desk?.snapshotKey ? 'let-go' : 'never-saved'
}

const heldTheWork = (before: CloudLocalState): boolean => before.email !== null && before.role === 'holder'

/**
 * Whether the work went on without the computer that held it: another computer holds it, or saved after this one's last save and let go.
 * This computer's work is then not the newest one.
 */
function workWentOn(work: Whereabouts, desk: Desk | null, before: CloudLocalState): boolean {
  return work === 'another' || (work === 'let-go' && desk?.generation !== before.generation)
}

export class DeskSignIn {
  constructor(
    private readonly run: DeskRun,
    private readonly holder: DeskHolder
  ) {}

  async enter(kind: 'sign-up' | 'sign-in', rawEmail: string, password: string): Promise<void> {
    const { run } = this
    const { account, client } = run.setup
    const email = checkedEmail(rawEmail, password)
    const before = run.state()
    const again = before.email !== null
    if (again && !before.sessionEnded) throw new ApiError('invalid_state', CLOUD_WORDS.alreadySignedIn)
    try {
      await account.enter(kind, email, password)
    } catch (error) {
      throw asApiError(error)
    }
    try {
      await this.keepSecretsKey(password)
      await this.decide(await client.rpc('desk_state', {}), email, before)
      run.problem = null
    } catch (error) {
      // A first sign-in that could not be finished leaves nothing behind: this computer goes on working on its own.
      if (!again) await account.signOut()
      throw asApiError(error)
    } finally {
      run.emit()
    }
  }

  /** The key of the secrets copy: from the password and the desk's salt (chosen once, by the first computer). */
  private async keepSecretsKey(password: string): Promise<void> {
    const { client, secrets } = this.run.setup
    const salted = await client.rpc('desk_vault_salt', { salt: newSalt() })
    if (!salted?.vaultSalt) throw new CloudError('failed', cloudRefused(200))
    const key = await deriveSecretsKey(password, salted.vaultSalt)
    await secrets.set(CLOUD_SECRETS_KEY, key.toString('base64')).catch(() => {
      throw new CloudError('failed', CLOUD_WORDS.vaultUnavailable)
    })
  }

  /** After a sign-in: this computer holds the work, or another one does, or nobody does with a saved copy (it comes here only when asked). */
  private async decide(desk: Desk | null, email: string, before: CloudLocalState): Promise<void> {
    const work = whereabouts(desk, this.run.setup.identity.id)
    if (heldTheWork(before)) {
      if (workWentOn(work, desk, before)) {
        this.run.update({ email, sessionEnded: false })
        await this.holder.becomeLost(desk)
        return
      }
    } else if (desk && work === 'another') {
      this.stayElsewhere(email, desk, desk.holderName, signedInElsewhere(desk.holderName ?? CLOUD_WORDS.anotherComputer))
      return
    } else if (desk && work === 'let-go') {
      // Saved and let go: the copy in the cloud may be newer than this computer's; it comes here by "Move the work here".
      this.stayElsewhere(email, desk, null, CLOUD_WORDS.nobodyHolds)
      return
    } else if (work === 'never-saved' && !this.hasWork()) {
      // No copy in the cloud yet: the first one is made only from a computer with work. An empty computer (a fresh install signing in to
      // reach its work) would otherwise become the copy, and the computer with the work would then download nothing.
      throw new CloudError('failed', CLOUD_WORDS.noCopyYet)
    }
    await this.claim(email)
  }

  /** Whether this computer has work of its own: a product (everything else hangs on one). */
  private hasWork(): boolean {
    return this.run.core.db.prepare('SELECT 1 FROM products LIMIT 1').get() !== undefined
  }

  private async claim(email: string): Promise<void> {
    const { run } = this
    const me = run.setup.identity
    const claimed = await run.setup.client.rpc('desk_claim', { computer_id: me.id, computer_name: me.name, force: false })
    if (!claimed || claimed.holderId !== me.id) {
      const holderName = claimed?.holderName ?? null
      this.stayElsewhere(email, claimed, holderName, holderName ? signedInElsewhere(holderName) : CLOUD_WORDS.nobodyHolds)
      return
    }
    run.update({ email, role: 'holder', holderName: null, sessionEnded: false, leftBehind: null, request: null, ...this.known(claimed) })
    this.holder.beginHolding(CLOUD_WORDS.switchedOn)
  }

  private stayElsewhere(email: string, desk: Desk | null, holderName: string | null, line: string): void {
    this.run.update({ email, role: 'elsewhere', holderName, sessionEnded: false, ...(desk ? this.known(desk) : {}) })
    this.run.note('info', line)
  }

  private known(desk: Desk): Partial<CloudLocalState> {
    return { generation: desk.generation, savedAt: desk.savedAt, snapshotKey: desk.snapshotKey, checkedAt: this.run.nowIso() }
  }

  async signOut(): Promise<void> {
    const { run } = this
    if (run.state().email === null) return
    // The holder saves and lets go first, so another computer can take the work without "Take over now".
    if (run.role() === 'holder' && !run.state().sessionEnded) await this.holder.handOver(null)
    await run.setup.account.signOut()
    // From now on the work on this computer is its own again: a later download keeps it aside instead of replacing it unseen.
    run.update({ email: null, role: null, holderName: null, request: null, requestedAt: null, sessionEnded: false, secretsNotOpened: false, pendingSave: false, vaultCopy: null, syncedGeneration: null })
    this.holder.forgetSaved()
    run.problem = null
    run.disarm()
    run.note('info', CLOUD_WORDS.signedOut)
    run.emit()
  }
}
