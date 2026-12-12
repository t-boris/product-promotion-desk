// The secrets travel with the work (account passwords, API keys, mailbox passwords, the file place's key), encrypted on this computer with
// a key made from the owner's password of the cloud copy (scrypt with the desk's salt): the cloud never sees them or the key. The key is
// kept in this Mac's vault so the saves every 15 minutes need no password. A new password cannot open an old copy: then the secrets are
// entered again on that computer, and nothing else stops.

import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { SecretOpenError, type SecretStore } from '../ports'

/** The session with the cloud: this Mac's own, never copied. */
export const CLOUD_SESSION_KEY = 'cloud:session'
/** The key the secrets copy is encrypted with: this Mac's own, never copied. */
export const CLOUD_SECRETS_KEY = 'cloud:secrets-key'

/** Entries that belong to this Mac alone and never travel: the cloud copy's own. */
export const thisMacOnly = (key: string): boolean => key.startsWith('cloud:')

const MAGIC = Buffer.from('PPDV1')
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export class SecretsNotOpened extends Error {
  constructor() {
    super('The secrets copy cannot be opened with this key.')
    this.name = 'SecretsNotOpened'
  }
}

export function deriveSecretsKey(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), 32, SCRYPT, (error, key) => (error ? reject(error) : resolve(key))))
}

export function newSalt(): string {
  return randomBytes(16).toString('base64')
}

/** "PPDV1", a 12-byte nonce, the 16-byte tag, then the encrypted JSON of the entries. */
export function sealSecrets(key: Buffer, entries: Record<string, string>): Buffer {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(MAGIC)
  const body = Buffer.concat([cipher.update(JSON.stringify({ version: 1, entries }), 'utf8'), cipher.final()])
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body])
}

/** The entries of a copy; throws SecretsNotOpened for another key or a damaged copy. */
export function openSecrets(key: Buffer, blob: Buffer): Record<string, string> {
  if (blob.length < MAGIC.length + 28 || !blob.subarray(0, MAGIC.length).equals(MAGIC)) throw new SecretsNotOpened()
  try {
    const iv = blob.subarray(MAGIC.length, MAGIC.length + 12)
    const tag = blob.subarray(MAGIC.length + 12, MAGIC.length + 28)
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    decipher.setAAD(MAGIC)
    decipher.setAuthTag(tag)
    const text = Buffer.concat([decipher.update(blob.subarray(MAGIC.length + 28)), decipher.final()]).toString('utf8')
    const parsed = JSON.parse(text) as { entries?: Record<string, unknown> }
    const entries: Record<string, string> = {}
    for (const [name, value] of Object.entries(parsed.entries ?? {})) if (typeof value === 'string' && !thisMacOnly(name)) entries[name] = value
    return entries
  } catch {
    throw new SecretsNotOpened()
  }
}

/** The fingerprint of what travels: changes whenever a secret that travels is stored, changed or removed. */
export const travellingFingerprint = (store: SecretStore): string => store.fingerprint((key) => !thisMacOnly(key))

/** The key of the copy kept on this Mac, or null when there is none (not signed in with the password here) or it cannot be read. */
export async function secretsKey(store: SecretStore): Promise<Buffer | null> {
  try {
    const stored = await store.get(CLOUD_SECRETS_KEY)
    return stored ? Buffer.from(stored, 'base64') : null
  } catch {
    return null
  }
}

/** Every secret that travels, read from this Mac's vault. A value that cannot be opened here is left out and counted. */
export async function readTravelling(store: SecretStore): Promise<{ entries: Record<string, string>; unreadable: number }> {
  const entries: Record<string, string> = {}
  let unreadable = 0
  for (const name of store.keys().filter((key) => !thisMacOnly(key)).sort()) {
    try {
      const value = await store.get(name)
      if (value !== null) entries[name] = value
    } catch (error) {
      if (error instanceof SecretOpenError) unreadable += 1
      else throw error
    }
  }
  return { entries, unreadable }
}

/**
 * Every entry of the copy is stored in this Mac's vault. Nothing is removed: an entry the copy does not have belongs to this computer's own
 * earlier work (kept aside in left-behind/ when the downloaded work replaced it), and a secret is never lost unseen.
 */
export async function writeTravelling(store: SecretStore, entries: Record<string, string>): Promise<number> {
  for (const [name, value] of Object.entries(entries)) if (!thisMacOnly(name)) await store.set(name, value)
  return Object.keys(entries).filter((name) => !thisMacOnly(name)).length
}
