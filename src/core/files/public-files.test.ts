import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { ALLOWED_FILE_PLACE_GUIDE_URLS, awsS3PolicyJson } from '../../shared/file-place-guides'
import { buildDataDeletionHtml, buildPrivacyPolicyHtml } from '../../shared/legal-pages'
import { FAKE_STORE_PLACE, FAKE_STORE_SECRET, FakeStore } from '../net/fake-s3'
import { VERCEL_BLOB_API_BASE } from '../net/vercel-blob'
import type { HttpPort, HttpRequest, HttpResponse } from '../ports'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { FILE_PLACE_SECRET, LEGAL_DELETION_PATH, LEGAL_PRIVACY_PATH } from './public-files'

const FAKE_VERCEL_TOKEN = 'vercel_blob_rw_abc123STORE_secretTokenValue987654321'

/** How Vercel Blob says no. */
const refusal = (status: number, code: string, message: string): HttpResponse => ({ status, headers: {}, text: JSON.stringify({ error: { code, message } }) })

class FakeVercelBlobHttp implements HttpPort {
  readonly blobs = new Map<string, string>()
  readonly requests: HttpRequest[] = []
  privateMode = false
  refuseDelete = false

  async request(req: HttpRequest): Promise<HttpResponse> {
    this.requests.push(req)
    if (req.method === 'PUT' && req.url.startsWith(`${VERCEL_BLOB_API_BASE}/?`)) return this.put(req)
    if (req.method === 'POST' && req.url === `${VERCEL_BLOB_API_BASE}/delete`) return this.remove(req)
    if (req.method === 'GET' && this.blobs.has(req.url)) return { status: 200, headers: {}, text: this.blobs.get(req.url)! }
    return { status: 404, headers: {}, text: 'Not found' }
  }

  private put(req: HttpRequest): HttpResponse {
    if (req.headers?.authorization !== `Bearer ${FAKE_VERCEL_TOKEN}`) return refusal(403, 'forbidden', 'Access denied')
    if (this.privateMode) return refusal(400, 'bad_request', 'Cannot use public access on a private store')
    const pathname = new URL(req.url).searchParams.get('pathname') ?? 'file'
    const suffix = req.headers?.['x-add-random-suffix'] === '0' ? '' : '-rand123'
    const publicUrl = `https://abc123STORE.public.blob.vercel-storage.com/${pathname}${suffix}`
    this.blobs.set(publicUrl, req.file ? readFileSync(req.file.path, 'utf8') : '')
    return { status: 200, headers: {}, text: JSON.stringify({ url: publicUrl, pathname }) }
  }

  private remove(req: HttpRequest): HttpResponse {
    if (this.refuseDelete) return refusal(403, 'forbidden', 'Delete denied')
    const urls = (req.json as { urls?: string[] } | undefined)?.urls ?? []
    for (const u of urls) this.blobs.delete(u)
    return { status: 200, headers: {}, text: '' }
  }
}

let t: TestCore | null = null
afterEach(async () => {
  await t?.core.shutdown()
  t = null
})

function world() {
  const store = new FakeStore()
  // The check writes a real small file: the fake gives its words back as the store would.
  store.contentOf = (path) => readFileSync(path, 'utf8')
  t = makeTestCore({ http: store })
  const core = t.core
  const logged = (): string => JSON.stringify(core.db.prepare('SELECT * FROM log_events').all())
  return { core, store, secrets: t.secrets, logged, call: core.router.call.bind(core.router) as typeof core.router.call }
}

describe('a place for files on a public address', () => {
  it('is saved with its secret key in the vault only, and says what it has without ever giving the key back', async () => {
    const w = world()
    expect(await w.call('filePlace.get', undefined)).toEqual({ place: null, hasSecret: false })
    expect(w.core.services.publicFiles?.ready()).toBe(false)
    const saved = await w.call('filePlace.save', { ...FAKE_STORE_PLACE, endpoint: ' https://store.example.com/ ', secret: ` ${FAKE_STORE_SECRET} ` })
    expect(saved).toEqual({ place: FAKE_STORE_PLACE, hasSecret: true })
    expect(JSON.stringify(saved)).not.toContain(FAKE_STORE_SECRET)
    expect(await w.secrets.get(FILE_PLACE_SECRET)).toBe(FAKE_STORE_SECRET)
    expect(JSON.stringify(w.core.db.prepare('SELECT * FROM settings').all())).not.toContain(FAKE_STORE_SECRET)
    expect(w.logged()).not.toContain(FAKE_STORE_SECRET)
    expect(w.logged()).toMatch(/place for files was saved: bucket my-files at store\.example\.com/)
    expect(w.core.services.publicFiles?.ready()).toBe(true)
    // Another bucket with the key field left empty keeps the saved key.
    expect(await w.call('filePlace.save', { ...FAKE_STORE_PLACE, bucket: 'other-files' })).toEqual({ place: { ...FAKE_STORE_PLACE, bucket: 'other-files' }, hasSecret: true })
    expect(await w.secrets.get(FILE_PLACE_SECRET)).toBe(FAKE_STORE_SECRET)
  })

  it('refuses a place that cannot be one, and a first save with no secret key, and keeps nothing of it', async () => {
    const w = world()
    await expect(w.call('filePlace.save', { ...FAKE_STORE_PLACE, endpoint: 'http://store.example.com', secret: FAKE_STORE_SECRET })).rejects.toThrow(/https:\/\//)
    await expect(w.call('filePlace.save', { ...FAKE_STORE_PLACE, bucket: 'My Files', secret: FAKE_STORE_SECRET })).rejects.toThrow(/bucket's name/)
    await expect(w.call('filePlace.save', { ...FAKE_STORE_PLACE })).rejects.toThrow(/secret access key is required/)
    await expect(w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: 'two words' })).rejects.toThrow(/one word/)
    expect(await w.call('filePlace.get', undefined)).toEqual({ place: null, hasSecret: false })
  })

  it('checks the place by putting a file, reading it through its public address and deleting it', async () => {
    const w = world()
    expect(await w.call('filePlace.check', undefined)).toEqual({ ok: false, detail: 'Save the place and its secret access key first.' })
    await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })
    expect(await w.call('filePlace.check', undefined)).toEqual({ ok: true, detail: 'A file was put, read back through its public address and deleted.' })
    expect(w.store.everPut).toHaveLength(1)
    expect(w.store.objects.size).toBe(0)

    w.store.refuses = { status: 403, code: 'SignatureDoesNotMatch', message: 'The request signature we calculated does not match the signature you provided.' }
    expect(await w.call('filePlace.check', undefined)).toMatchObject({ ok: false, detail: expect.stringMatching(/did not take the file: SignatureDoesNotMatch/) })
    w.store.refuses = null

    w.store.mayDelete = false
    expect(await w.call('filePlace.check', undefined)).toMatchObject({ ok: false, detail: expect.stringMatching(/put and read back.*did not delete the file.*needs the right to delete/) })
    // That one file stays in the bucket: the store would not delete it.
    expect(w.store.objects.size).toBe(1)
    w.store.mayDelete = true

    // A store that keeps the file but gives something else from its address: a platform could not read it either.
    w.store.contentOf = () => 'something else'
    expect(await w.call('filePlace.check', undefined)).toMatchObject({ ok: false, detail: expect.stringMatching(/public address did not give it back/) })
    expect(w.store.objects.size).toBe(1)
  })

  it('is removed with its secret key', async () => {
    const w = world()
    await w.call('filePlace.save', { ...FAKE_STORE_PLACE, secret: FAKE_STORE_SECRET })
    expect(await w.call('filePlace.remove', undefined)).toEqual({ place: null, hasSecret: false })
    expect(await w.secrets.get(FILE_PLACE_SECRET)).toBeNull()
    expect(await w.core.services.publicFiles?.open()).toBeNull()
  })

  it('supports Vercel Blob natively with one token, keeps the token only in the vault, checks upload/read/delete, and refuses private stores cleanly', async () => {
    const http = new FakeVercelBlobHttp()
    t = makeTestCore({ http })
    const core = t.core
    const call = core.router.call.bind(core.router) as typeof core.router.call
    const logged = (): string => JSON.stringify(core.db.prepare('SELECT * FROM log_events').all())

    await expect(call('filePlace.save', { kind: 'vercel_blob', secret: 'not-a-vercel-token' })).rejects.toThrow(/vercel_blob_rw_/)
    const saved = await call('filePlace.save', { kind: 'vercel_blob', label: 'ppd-media', secret: ` ${FAKE_VERCEL_TOKEN} ` })
    expect(saved).toEqual({ place: { kind: 'vercel_blob', storeId: 'abc123STORE', label: 'ppd-media' }, hasSecret: true })
    expect(JSON.stringify(saved)).not.toContain(FAKE_VERCEL_TOKEN)
    expect(JSON.stringify(core.db.prepare('SELECT * FROM settings').all())).not.toContain(FAKE_VERCEL_TOKEN)
    expect(logged()).not.toContain(FAKE_VERCEL_TOKEN)
    expect(await t.secrets.get(FILE_PLACE_SECRET)).toBe(FAKE_VERCEL_TOKEN)

    // Updating label without re-pasting token keeps the saved token.
    const renamed = await call('filePlace.save', { kind: 'vercel_blob', label: 'my-blob' })
    expect(renamed).toEqual({ place: { kind: 'vercel_blob', storeId: 'abc123STORE', label: 'my-blob' }, hasSecret: true })

    // Switching from Vercel Blob to S3 requires a real S3 secret (never reuses the Vercel Blob token!).
    await expect(call('filePlace.save', { kind: 's3', ...FAKE_STORE_PLACE })).rejects.toThrow(/secret access key is required/)

    // Check puts a temporary blob, verifies plain public GET, and deletes via POST /delete.
    expect(await call('filePlace.check', undefined)).toEqual({
      ok: true,
      detail: 'A file was put, read back through its public address and deleted.'
    })
    expect(http.blobs.size).toBe(0)
    const putReq = http.requests.find((r) => r.method === 'PUT')
    expect(putReq?.headers?.['x-vercel-blob-store-id']).toBe('abc123STORE')
    expect(putReq?.headers?.['x-vercel-blob-access']).toBe('public')

    // Private Vercel Blob store gives an actionable message.
    http.privateMode = true
    const privateCheck = await call('filePlace.check', undefined)
    expect(privateCheck.ok).toBe(false)
    expect(privateCheck.detail).toMatch(/Public Blob store/i)
    http.privateMode = false

    // Delete refusal is surfaced clearly.
    http.refuseDelete = true
    const delCheck = await call('filePlace.check', undefined)
    expect(delCheck.ok).toBe(false)
    expect(delCheck.detail).toMatch(/did not delete the file/i)
  })

  it('opens only allowlisted storage setup URLs and builds a bucket-scoped AWS IAM policy', async () => {
    const w = world()
    const allowed = [...ALLOWED_FILE_PLACE_GUIDE_URLS][0]!
    const res = await w.call('filePlace.openGuide', { url: allowed })
    expect(res.tabId).toBeTruthy()
    await expect(w.call('filePlace.openGuide', { url: 'https://evil.example.com/phish' })).rejects.toThrow(/not in the list/)

    expect(awsS3PolicyJson('my-media-bucket')).toContain('arn:aws:s3:::my-media-bucket/ppd/*')
    expect(awsS3PolicyJson('Bad Name!')).toContain('arn:aws:s3:::YOUR-BUCKET-NAME/ppd/*')
  })

  it('publishes stable plain-text Privacy Policy & Data Deletion pages to Vercel Blob, verifies HTTP 200, opens them, and deletes them cleanly', async () => {
    const http = new FakeVercelBlobHttp()
    t = makeTestCore({ http })
    const core = t.core
    const call = core.router.call.bind(core.router) as typeof core.router.call

    // Requires Vercel Blob to publish directly
    await expect(call('filePlace.publishLegal', { appName: 'Natal Mystic', contactEmail: 'owner@gmail.com' })).rejects.toThrow(/Public Vercel Blob/)

    await call('filePlace.save', { kind: 'vercel_blob', label: 'ppd-media', secret: FAKE_VERCEL_TOKEN })
    await expect(call('filePlace.publishLegal', { appName: 'A', contactEmail: 'owner@gmail.com' })).rejects.toThrow(/2 to 100/)
    await expect(call('filePlace.publishLegal', { appName: 'Natal Mystic', contactEmail: 'not-an-email' })).rejects.toThrow(/valid contact e-mail/)

    const state = await call('filePlace.publishLegal', {
      appName: 'Natal Mystic',
      contactEmail: 'natalmystic.dev@gmail.com',
      websiteUrl: 'natalmystic.com'
    })
    expect(state.legal).toMatchObject({
      appName: 'Natal Mystic',
      contactEmail: 'natalmystic.dev@gmail.com',
      websiteUrl: 'https://natalmystic.com/',
      privacyPolicyUrl: `https://abc123STORE.public.blob.vercel-storage.com/${LEGAL_PRIVACY_PATH}`,
      dataDeletionUrl: `https://abc123STORE.public.blob.vercel-storage.com/${LEGAL_DELETION_PATH}`
    })
    // Uploaded with stable paths (no random suffix), overwrite enabled, and text/plain inline MIME type.
    const puts = http.requests.filter((r) => r.method === 'PUT')
    expect(puts).toHaveLength(2)
    for (const req of puts) {
      expect(req.headers?.['x-add-random-suffix']).toBe('0')
      expect(req.headers?.['x-allow-overwrite']).toBe('1')
      expect(req.headers?.['x-content-type']).toBe('text/plain; charset=utf-8')
    }
    expect(http.blobs.get(state.legal!.privacyPolicyUrl)).toContain('PRIVACY POLICY — Natal Mystic')
    expect(http.blobs.get(state.legal!.dataDeletionUrl)).toContain('USER DATA DELETION INSTRUCTIONS — Natal Mystic')

    // Published legal URLs are allowed in filePlace.openGuide
    expect((await call('filePlace.openGuide', { url: state.legal!.privacyPolicyUrl })).tabId).toBeTruthy()

    // Removing deletes both blobs and clears saved legal state
    const afterRemove = await call('filePlace.removeLegal', undefined)
    expect(afterRemove.legal).toBeUndefined()
    expect(http.blobs.size).toBe(0)

    // Standalone HTML generator escapes user inputs safely
    const html = buildPrivacyPolicyHtml({ appName: 'A & <B>', contactEmail: 'a@b.com', updatedDate: '2026-11-28' })
    expect(html).toContain('A &amp; &lt;B&gt;')
    expect(html).not.toContain('<B>')
    expect(buildDataDeletionHtml({ appName: 'Test', contactEmail: 'a@b.com', updatedDate: '2026-11-28' })).toContain('User Data Deletion')
  })
})
