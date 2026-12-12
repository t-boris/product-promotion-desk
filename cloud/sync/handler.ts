// The one Neon Function of the cloud copy: it hands the signed-in owner short-lived signed addresses for objects in their own folder
// of the private bucket, and lists that folder. Neon does not check who calls a function, so every request carries the owner's Neon Auth
// token (EdDSA, 15 minutes), checked here against the branch's published keys. The function never sees a file: the application puts and
// gets the bytes at the address it was given. Nothing here is a library: the token check is node:crypto, the signing is the documented
// algorithm the application already uses for the owner's own buckets (src/core/net/s3.ts).
import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { encodePath, presignedQuery, signedHeaders } from '../../src/core/net/s3'

export interface SyncEnv {
  jwksUrl: string
  /** The issuer the tokens name: the origin of the Neon Auth address. */
  issuer: string
  bucket: string
  endpoint: string
  region: string
  accessKeyId: string
  secret: string
}

export interface SyncDeps {
  env: SyncEnv
  fetch: typeof fetch
  now: () => Date
}

/** An address the application may call once: method, full URL, and the headers it must send with it. */
export interface Signed {
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE'
  url: string
}

const SECONDS = 15 * 60
const MAX_KEYS_PER_CALL = 200

/** A key inside the owner's folder: letters, digits and . _ - / only, no empty or dot parts. */
export function safeKey(key: unknown): string | null {
  if (typeof key !== 'string' || key.length < 1 || key.length > 300) return null
  if (!/^[A-Za-z0-9._\-/]+$/.test(key)) return null
  const parts = key.split('/')
  if (parts.some((part) => part === '' || part === '.' || part === '..')) return null
  return key
}

const b64url = (text: string): Buffer => Buffer.from(text.replace(/-/g, '+').replace(/_/g, '/'), 'base64')

let keys: { url: string; at: number; byKid: Map<string, KeyObject> } | null = null

async function keyFor(deps: SyncDeps, kid: string): Promise<KeyObject | null> {
  const fresh = keys && keys.url === deps.env.jwksUrl && deps.now().getTime() - keys.at < 60 * 60 * 1000
  if (!fresh || !keys?.byKid.has(kid)) {
    const answer = await deps.fetch(deps.env.jwksUrl)
    if (!answer.ok) return null
    const body = (await answer.json()) as { keys?: Array<Record<string, string>> }
    const byKid = new Map<string, KeyObject>()
    for (const jwk of body.keys ?? []) {
      if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.kid) continue
      byKid.set(jwk.kid, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x as string }, format: 'jwk' }))
    }
    keys = { url: deps.env.jwksUrl, at: deps.now().getTime(), byKid }
  }
  return keys.byKid.get(kid) ?? null
}

/** The owner's id from a valid token, or null: bad shape, unknown key, bad signature, another issuer, or expired. */
export async function ownerOf(deps: SyncDeps, authorization: string | null): Promise<string | null> {
  if (!authorization?.toLowerCase().startsWith('bearer ')) return null
  const token = authorization.slice(7).trim()
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [head, body, sig] = parts as [string, string, string]
  let header: { alg?: string; kid?: string }
  let claims: { sub?: string; iss?: string; exp?: number; nbf?: number }
  try {
    header = JSON.parse(b64url(head).toString('utf8'))
    claims = JSON.parse(b64url(body).toString('utf8'))
  } catch {
    return null
  }
  if (header.alg !== 'EdDSA' || !header.kid) return null
  const key = await keyFor(deps, header.kid)
  if (!key) return null
  if (!verify(null, Buffer.from(`${head}.${body}`), key, b64url(sig))) return null
  const now = deps.now().getTime() / 1000
  if (typeof claims.exp !== 'number' || claims.exp <= now) return null
  if (typeof claims.nbf === 'number' && claims.nbf > now + 60) return null
  if (claims.iss !== deps.env.issuer) return null
  if (typeof claims.sub !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(claims.sub)) return null
  return claims.sub
}

function sign(deps: SyncDeps, method: Signed['method'], fullKey: string): Signed {
  const host = new URL(deps.env.endpoint).host
  const path = `/${encodePath(`${deps.env.bucket}/${fullKey}`)}`
  const query = presignedQuery({ method, host, path, accessKeyId: deps.env.accessKeyId, secret: deps.env.secret, region: deps.env.region, now: deps.now(), expiresSeconds: SECONDS })
  return { method, url: `https://${host}${path}?${query}` }
}

/** The keys under the owner's folder that start with `prefix`, relative to the folder (ListObjectsV2, signed here). */
async function list(deps: SyncDeps, folder: string, prefix: string, after: string | null): Promise<{ keys: Array<{ key: string; size: number }>; next: string | null }> {
  const host = new URL(deps.env.endpoint).host
  const path = `/${encodePath(deps.env.bucket)}`
  const query: Record<string, string> = { 'list-type': '2', prefix: `${folder}${prefix}`, 'max-keys': String(MAX_KEYS_PER_CALL) }
  if (after) query['continuation-token'] = after
  const headers = signedHeaders({ method: 'GET', host, path, query, payloadHash: 'UNSIGNED-PAYLOAD', accessKeyId: deps.env.accessKeyId, secret: deps.env.secret, region: deps.env.region, now: deps.now() })
  const search = new URLSearchParams(query).toString().replace(/\+/g, '%20')
  const answer = await deps.fetch(`https://${host}${path}?${search}`, { headers })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`list refused: HTTP ${answer.status}`)
  const found: Array<{ key: string; size: number }> = []
  for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = /<Key>([^<]*)<\/Key>/.exec(match[1] as string)?.[1]
    const size = Number(/<Size>(\d+)<\/Size>/.exec(match[1] as string)?.[1] ?? 0)
    if (key?.startsWith(folder)) found.push({ key: key.slice(folder.length), size })
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(text)
  const next = truncated ? (/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(text)?.[1] ?? null) : null
  return { keys: found, next }
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/**
 * POST {"op":"sign","method":"PUT"|"GET"|"HEAD"|"DELETE","keys":["snapshots/12.gz", ...]} → {"signed":[{method,url}, ...]}
 * POST {"op":"list","prefix":"files/","after":null} → {"keys":[{key,size}], "next": token|null}
 */
export async function handle(deps: SyncDeps, request: Request): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' })
  const owner = await ownerOf(deps, request.headers.get('authorization'))
  if (!owner) return json(401, { error: 'signed_out' })
  let body: { op?: string; method?: string; keys?: unknown; prefix?: unknown; after?: unknown }
  try {
    body = (await request.json()) as typeof body
  } catch {
    return json(400, { error: 'body' })
  }
  const folder = `u/${owner}/`
  if (body.op === 'sign') {
    const method = body.method
    if (method !== 'PUT' && method !== 'GET' && method !== 'HEAD' && method !== 'DELETE') return json(400, { error: 'method' })
    if (!Array.isArray(body.keys) || body.keys.length < 1 || body.keys.length > MAX_KEYS_PER_CALL) return json(400, { error: 'keys' })
    const safe = body.keys.map(safeKey)
    if (safe.some((key) => key === null)) return json(400, { error: 'key' })
    return json(200, { signed: (safe as string[]).map((key) => sign(deps, method, `${folder}${key}`)) })
  }
  if (body.op === 'list') {
    // A prefix may end in "/" (a folder); the rest must be a safe key.
    const raw = typeof body.prefix === 'string' ? body.prefix : null
    const prefix = raw === '' ? '' : raw !== null && safeKey(raw.endsWith('/') ? raw.slice(0, -1) : raw) ? raw : null
    if (prefix === null) return json(400, { error: 'prefix' })
    const after = typeof body.after === 'string' && body.after.length < 2000 ? body.after : null
    return json(200, await list(deps, folder, prefix, after))
  }
  return json(400, { error: 'op' })
}

/** For tests: forget the cached keys. */
export function forgetKeys(): void {
  keys = null
}
