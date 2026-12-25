import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApiError, type ApiArgs } from '../../shared/api'
import { ALLOWED_FILE_PLACE_GUIDE_URLS } from '../../shared/file-place-guides'
import type { Account, FilePlace, FilePlaceState, PublishedLegalPages, S3FilePlace, VercelBlobFilePlace } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { HttpNoAnswerError } from '../net/http'
import { S3Store, placeProblem } from '../net/s3'
import { VercelBlobStore, parseVercelBlobToken, vercelBlobTokenProblem } from '../net/vercel-blob'
import type { HttpFile, PublicFile, PublicFiles } from '../ports'
import { legalPageDetails, legalPageTexts, putLegalPages } from './legal-pages'
import { temporaryBlobs, temporaryObjects, type TemporaryStore } from './temporary-store'

export { LEGAL_DELETION_PATH, LEGAL_PRIVACY_PATH } from './legal-pages'

/** The setting that holds the place (everything but the secret key/token), and the vault entry of the secret. */
export const FILE_PLACE_SETTING = 'filePlace'
export const FILE_PLACE_LEGAL_SETTING = 'filePlaceLegal'
export const FILE_PLACE_SECRET = 'fileplace:secret'
/** How long the S3 presigned address of a put file works: the platform reads the file within minutes of being given it. */
export const PUBLIC_ADDRESS_SECONDS = 3600

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** A file's name as part of an object's key: its letters, digits, dots and hyphens, so the address needs no guessing. */
const safeName = (name: string): string => name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-80) || 'file'

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

type SaveArgs = ApiArgs<'filePlace.save'>
type BlobArgs = Extract<SaveArgs, { kind: 'vercel_blob' }>
type BucketArgs = Exclude<SaveArgs, { kind: 'vercel_blob' }>

function guideBrowserAccount(nowIso: string): Account {
  return {
    id: 'ppd-file-place-guide',
    productId: null,
    platform: 'web',
    label: 'Storage setup',
    identity: 'storage-setup',
    loginName: null,
    email: null,
    mailboxId: null,
    profileId: null,
    role: null,
    partition: 'persist:ppd-storage-setup',
    browser: 'internal',
    access: 'browser',
    signsInVia: null,
    kind: null,
    status: 'ready',
    createdAt: nowIso,
    lastCheckedAt: null,
    lastCheckSignal: null,
    identityUrl: null
  }
}

function isVercelBlob(place: FilePlace | null): place is VercelBlobFilePlace {
  return place !== null && place.kind === 'vercel_blob'
}

/** The id of the store a token opens; a text that is not such a token is refused in words. */
function storeIdOf(token: string): string {
  const problem = vercelBlobTokenProblem(token)
  if (problem) throw new ApiError('invalid_input', problem)
  return parseVercelBlobToken(token)!.storeId
}

/** A new secret access key must be given unless the saved one is of a bucket too, and must look like one. */
function checkBucketSecret(secret: string, hasBucketSecret: boolean): void {
  if (secret === '') {
    if (hasBucketSecret) return
    throw new ApiError('invalid_input', 'The secret access key is required: the store signs every request with it.')
  }
  if (/\s/.test(secret) || secret.length > 512) {
    throw new ApiError('invalid_input', 'This does not look like a secret access key: it is one word. Copy it whole from where the store shows it.')
  }
}

/**
 * A place for files on a public address (D5 of the publishing plan, DEC-081): either a Vercel Blob store
 * (one read-write token) or an S3-compatible bucket (Cloudflare R2, Amazon S3, Backblaze B2, etc.).
 * A platform that takes a picture or a video only from an address on the internet (Instagram, Threads) is
 * given a temporary HTTPS address; the file is deleted right after the send ends. The secret key/token is
 * kept only in the encrypted keychain vault.
 */
export class PublicFileService {
  constructor(private readonly core: Core) {}

  private place(): FilePlace | null {
    return this.core.settings.getRaw<FilePlace | null>(FILE_PLACE_SETTING, null)
  }

  private legal(): PublishedLegalPages | null {
    return this.core.settings.getRaw<PublishedLegalPages | null>(FILE_PLACE_LEGAL_SETTING, null)
  }

  state(): FilePlaceState {
    const legal = this.legal()
    return {
      place: this.place(),
      hasSecret: this.core.secrets.has(FILE_PLACE_SECRET),
      ...(legal ? { legal } : {})
    }
  }

  /** Whether a file can be put: the place and its secret key/token are both saved. Asks the vault file only, never the keychain. */
  ready(): boolean {
    const state = this.state()
    return state.place !== null && state.hasSecret
  }

  /** Saves either a Vercel Blob store or an S3-compatible bucket. The secret goes only to the keychain vault. */
  async save(args: SaveArgs): Promise<FilePlaceState> {
    const previous = this.place()
    const hasSecret = this.core.secrets.has(FILE_PLACE_SECRET)
    if (args.kind === 'vercel_blob') return this.saveBlobStore(args, hasSecret && isVercelBlob(previous) ? previous.storeId : null)
    // S3-compatible bucket (default, backwards compatible with legacy saved records without `kind`).
    return this.saveBucket(args, hasSecret && !isVercelBlob(previous))
  }

  /** `savedStoreId`: the store whose token is in the vault already, so the token may be left empty; null when there is none. */
  private async saveBlobStore(args: BlobArgs, savedStoreId: string | null): Promise<FilePlaceState> {
    const secret = text(args.secret)
    const label = text(args.label).slice(0, 80)
    const storeId = secret === '' && savedStoreId !== null ? savedStoreId : storeIdOf(secret)
    await this.keepSecret(secret, 'The Vercel Blob token could not be saved to the vault.')
    const place: VercelBlobFilePlace = { kind: 'vercel_blob', storeId, ...(label ? { label } : {}) }
    return this.keepPlace(place, `Vercel Blob store ${storeId}${label ? ` (${label})` : ''}`)
  }

  private async saveBucket(args: BucketArgs, hasBucketSecret: boolean): Promise<FilePlaceState> {
    const place: S3FilePlace = {
      endpoint: text(args.endpoint).replace(/\/+$/, ''),
      region: text(args.region),
      bucket: text(args.bucket),
      accessKeyId: text(args.accessKeyId)
    }
    const problem = placeProblem(place)
    if (problem) throw new ApiError('invalid_input', problem)
    const secret = text(args.secret)
    checkBucketSecret(secret, hasBucketSecret)
    await this.keepSecret(secret, 'The secret access key could not be saved to the vault.')
    return this.keepPlace(place, `bucket ${place.bucket} at ${new URL(place.endpoint).host}`)
  }

  /** Puts a newly given secret in the vault; an empty one leaves the saved one as it is. */
  private async keepSecret(secret: string, failure: string): Promise<void> {
    if (secret === '') return
    try {
      await this.core.secrets.set(FILE_PLACE_SECRET, secret)
    } catch {
      throw new ApiError('vault_failed', failure)
    }
  }

  private keepPlace(place: FilePlace, inWords: string): FilePlaceState {
    this.core.settings.setRaw(FILE_PLACE_SETTING, place)
    this.core.log.info('settings', `The place for files was saved: ${inWords}.`)
    this.core.events.changed('settings')
    return this.state()
  }

  remove(): FilePlaceState {
    this.core.settings.setRaw(FILE_PLACE_SETTING, null)
    this.core.settings.setRaw(FILE_PLACE_LEGAL_SETTING, null)
    this.core.secrets.delete(FILE_PLACE_SECRET)
    this.core.log.info('settings', 'The place for files was removed.')
    this.core.events.changed('settings')
    return this.state()
  }

  /**
   * Publishes permanent plain-text Privacy Policy & User Data Deletion pages to the connected
   * Vercel Blob store (served inline with HTTP 200 OK — ready for Meta / LinkedIn App Dashboard)
   * and verifies both URLs are publicly readable before saving them.
   */
  async publishLegal(args: ApiArgs<'filePlace.publishLegal'>): Promise<FilePlaceState> {
    const place = this.place()
    if (!isVercelBlob(place) || !this.core.secrets.has(FILE_PLACE_SECRET)) {
      throw new ApiError(
        'invalid_state',
        'Connect a Public Vercel Blob store first to publish permanent Privacy Policy & Data Deletion URLs directly (private S3 buckets only issue expiring links; copy the HTML version below for your own website instead).'
      )
    }
    const details = legalPageDetails(args)

    const secret = await this.core.secrets.get(FILE_PLACE_SECRET)
    if (!secret) throw new ApiError('invalid_state', 'The saved Vercel Blob token could not be opened. Save it again.')
    const store = new VercelBlobStore(this.core.http, secret)
    const now = this.core.clock.now()
    const texts = legalPageTexts(details, now)

    const dir = mkdtempSync(join(tmpdir(), 'ppd-legal-'))
    try {
      const addresses = await putLegalPages(this.core.http, store, texts, dir)
      const published: PublishedLegalPages = { ...details, ...addresses, publishedAt: now.toISOString() }
      this.core.settings.setRaw(FILE_PLACE_LEGAL_SETTING, published)
      this.core.log.info('settings', `Published Privacy Policy and Data Deletion pages to Vercel Blob (${published.privacyPolicyUrl}).`)
      this.core.events.changed('settings')
      return this.state()
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('publish_failed', error instanceof HttpNoAnswerError ? `Vercel Blob did not answer (${error.message}).` : messageOf(error))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Removes the published Privacy Policy & Data Deletion blobs from Vercel Blob and clears the saved URLs. */
  async removeLegal(): Promise<FilePlaceState> {
    const legal = this.legal()
    const place = this.place()
    if (legal && isVercelBlob(place) && this.core.secrets.has(FILE_PLACE_SECRET)) {
      const secret = await this.core.secrets.get(FILE_PLACE_SECRET)
      if (secret) {
        const store = new VercelBlobStore(this.core.http, secret)
        await store.remove(legal.privacyPolicyUrl).catch(() => undefined)
        await store.remove(legal.dataDeletionUrl).catch(() => undefined)
      }
    }
    this.core.settings.setRaw(FILE_PLACE_LEGAL_SETTING, null)
    this.core.log.info('settings', 'Published Privacy Policy and Data Deletion pages were removed.')
    this.core.events.changed('settings')
    return this.state()
  }

  /** Opens one of the curated provider setup pages (or the owner's own published legal page URL) in a dedicated Chrome window. */
  async openGuide(args: { url: string }): Promise<{ tabId: string }> {
    const url = text(args?.url)
    const legal = this.legal()
    const isOwnLegal = legal !== null && (url === legal.privacyPolicyUrl || url === legal.dataDeletionUrl)
    if (!ALLOWED_FILE_PLACE_GUIDE_URLS.has(url) && !isOwnLegal) {
      throw new ApiError('invalid_input', 'That setup link is not in the list of supported storage provider pages.')
    }
    const account = guideBrowserAccount(this.core.clock.now().toISOString())
    const usePlainChrome =
      typeof this.core.browser.openPlainBrowser === 'function' && this.core.browser.chromeFound?.() !== false
    const result = usePlainChrome
      ? await this.core.browser.openPlainBrowser!(account, url)
      : await this.core.browser.openForUser(account, url)
    this.core.log.info('settings', `Opened storage setup page (${new URL(url).host}) in ${usePlainChrome ? 'dedicated Chrome' : 'the app browser'}.`)
    return { tabId: result.tabId }
  }

  private async backend(): Promise<TemporaryStore | null> {
    const place = this.place()
    if (!place || !this.core.secrets.has(FILE_PLACE_SECRET)) return null
    const secret = await this.core.secrets.get(FILE_PLACE_SECRET)
    if (!secret) return null

    if (isVercelBlob(place)) return temporaryBlobs(new VercelBlobStore(this.core.http, secret))
    return temporaryObjects(new S3Store(this.core.http, place, secret, () => this.core.clock.now()))
  }

  /** The place as a connector uses it; null when none is set up. */
  async open(): Promise<PublicFiles | null> {
    const backend = await this.backend()
    if (!backend) return null
    return {
      put: async (given: HttpFile, options?: { jpegUnder?: number }): Promise<PublicFile> => {
        const jpegUnder = options?.jpegUnder
        if (jpegUnder === undefined || given.mime === 'image/jpeg') return this.keep(backend, given)
        return this.keepAsJpeg(backend, given, jpegUnder)
      }
    }
  }

  /** A platform that takes only JPEG gets a JPEG copy of a picture of another kind, made here and deleted once it is put. */
  private async keepAsJpeg(backend: TemporaryStore, given: HttpFile, jpegUnder: number): Promise<PublicFile> {
    const copyDir = mkdtempSync(join(tmpdir(), 'ppd-jpeg-'))
    try {
      return await this.keep(backend, await this.jpegCopy(given, jpegUnder, copyDir))
    } finally {
      rmSync(copyDir, { recursive: true, force: true })
    }
  }

  private async jpegCopy(given: HttpFile, jpegUnder: number, copyDir: string): Promise<HttpFile> {
    if (!this.core.imageShrinker) throw new Error(`“${given.name}” is not a JPEG picture, and this build of the application cannot make one from it.`)
    try {
      const path = await this.core.imageShrinker.shrink(given.path, jpegUnder, copyDir)
      return { path, name: `${given.name.replace(/\.[A-Za-z0-9]+$/, '')}.jpg`, mime: 'image/jpeg' }
    } catch (error) {
      throw new Error(
        `“${given.name}” is not a JPEG picture, and a JPEG copy of it could not be made (${messageOf(error)}) Save it as JPEG or PNG and put that one on the post.`,
        { cause: error }
      )
    }
  }

  /** Puts one file under a name of its own, and gives its temporary public address with the way to delete it. */
  private async keep(backend: TemporaryStore, file: HttpFile): Promise<PublicFile> {
    const key = `ppd/${newId()}/${safeName(file.name)}`
    const stored = await backend.put(key, file, PUBLIC_ADDRESS_SECONDS)
    return {
      url: stored.url,
      // A file that could not be deleted does not change what became of the send: it is said in the log.
      remove: async () => {
        try {
          await stored.remove()
        } catch (error) {
          this.core.log.warn('settings', `A file put for a send could not be deleted from the place for files (${key}): ${messageOf(error)}`)
        }
      }
    }
  }

  /** Puts a small file, reads it back through its public address as a platform would, and deletes it. Says in words what did not work. */
  async check(): Promise<{ ok: boolean; detail: string }> {
    const backend = await this.backend()
    if (!backend) return { ok: false, detail: 'Save the place and its secret access key first.' }
    const words = `Product Promotion Desk checks this place for files. ${this.core.clock.now().toISOString()}`
    const dir = mkdtempSync(join(tmpdir(), 'ppd-file-place-'))
    const path = join(dir, 'check.txt')
    const key = `ppd/check-${newId()}.txt`
    try {
      writeFileSync(path, words, 'utf8')
      let stored: PublicFile
      try {
        stored = await backend.put(key, { path, name: 'check.txt', mime: 'text/plain' }, 300)
      } catch (error) {
        return { ok: false, detail: error instanceof HttpNoAnswerError ? `The store did not answer (${error.message}). Check its address.` : messageOf(error) }
      }
      const problem = await this.readBackProblem(stored.url, words)
      try {
        await stored.remove()
      } catch (error) {
        return {
          ok: false,
          detail: `${problem ?? 'The file was put and read back.'} ${messageOf(error)} The key needs the right to delete: the application deletes every file after its send.`
        }
      }
      if (problem) return { ok: false, detail: problem }
      return { ok: true, detail: 'A file was put, read back through its public address and deleted.' }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  /** Reads the put file through its public address; null when it came back as it was put, else what did not work. */
  private async readBackProblem(url: string, words: string): Promise<string | null> {
    try {
      const read = await this.core.http.request({ method: 'GET', url })
      if (read.status === 200 && read.text === words) return null
      return `The file was put, but its public address did not give it back (HTTP ${read.status}): a platform could not read it either.`
    } catch (error) {
      return `The file was put, but its public address did not answer (${messageOf(error)}).`
    }
  }
}
