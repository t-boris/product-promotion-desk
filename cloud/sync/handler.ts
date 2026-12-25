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

/** The keys read less than an hour ago from this address, or null. */
function heldKeys(deps: SyncDeps): Map<string, KeyObject> | null {
  if (!keys || keys.url !== deps.env.jwksUrl) return null
  return deps.now().getTime() - keys.at < 60 * 60 * 1000 ? keys.byKid : null
}

/** The branch's published Ed25519 keys by id, or null when the address refuses. */
async function publishedKeys(deps: SyncDeps): Promise<Map<string, KeyObject> | null> {
  const answer = await deps.fetch(deps.env.jwksUrl)
  if (!answer.ok) return null
  const body = (await answer.json()) as { keys?: Array<Record<string, string>> }
  const byKid = new Map<string, KeyObject>()
  for (const jwk of body.keys ?? []) {
    if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.kid) continue
    byKid.set(jwk.kid, createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x as string }, format: 'jwk' }))
  }
  return byKid
}

async function keyFor(deps: SyncDeps, kid: string): Promise<KeyObject | null> {
  const held = heldKeys(deps)?.get(kid)
  if (held) return held
  // A key that is not held may be a new one, so the keys are read again even within the hour.
  const byKid = await publishedKeys(deps)
  if (!byKid) return null
  keys = { url: deps.env.jwksUrl, at: deps.now().getTime(), byKid }
  return byKid.get(kid) ?? null
}

interface Claims {
  sub?: string
  iss?: string
  exp?: number
  nbf?: number
}

interface Token {
  header: { alg?: string; kid?: string }
  claims: Claims
  /** The part of the token the signature covers. */
  signed: string
  signature: Buffer
}

/** The parts of a bearer token, nothing checked yet; null when it has not the shape of one. */
function readToken(authorization: string | null): Token | null {
  if (!authorization?.toLowerCase().startsWith('bearer ')) return null
  const parts = authorization.slice(7).trim().split('.')
  if (parts.length !== 3) return null
  const [head, body, sig] = parts as [string, string, string]
  try {
    const header = JSON.parse(b64url(head).toString('utf8'))
    const claims = JSON.parse(b64url(body).toString('utf8'))
    return { header, claims, signed: `${head}.${body}`, signature: b64url(sig) }
  } catch {
    return null
  }
}

/** The owner a signed token names, or null when it is expired, not valid yet, or from another issuer. */
function ownerInClaims(deps: SyncDeps, claims: Claims): string | null {
  const now = deps.now().getTime() / 1000
  if (typeof claims.exp !== 'number' || claims.exp <= now) return null
  if (typeof claims.nbf === 'number' && claims.nbf > now + 60) return null
  if (claims.iss !== deps.env.issuer) return null
  if (typeof claims.sub !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(claims.sub)) return null
  return claims.sub
}

/** The owner's id from a valid token, or null: bad shape, unknown key, bad signature, another issuer, or expired. */
export async function ownerOf(deps: SyncDeps, authorization: string | null): Promise<string | null> {
  const token = readToken(authorization)
  if (!token) return null
  if (token.header.alg !== 'EdDSA' || !token.header.kid) return null
  const key = await keyFor(deps, token.header.kid)
  if (!key) return null
  if (!verify(null, Buffer.from(token.signed), key, token.signature)) return null
  return ownerInClaims(deps, token.claims)
}

function sign(deps: SyncDeps, method: Signed['method'], fullKey: string): Signed {
  const host = new URL(deps.env.endpoint).host
  const path = `/${encodePath(`${deps.env.bucket}/${fullKey}`)}`
  const query = presignedQuery({ method, host, path, accessKeyId: deps.env.accessKeyId, secret: deps.env.secret, region: deps.env.region, now: deps.now(), expiresSeconds: SECONDS })
  return { method, url: `https://${host}${path}?${query}` }
}

interface Listed {
  key: string
  size: number
}

/** The objects a ListObjectsV2 answer names, with keys relative to the folder. */
function listedObjects(text: string, folder: string): Listed[] {
  const found: Listed[] = []
  for (const match of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = /<Key>([^<]*)<\/Key>/.exec(match[1] as string)?.[1]
    const size = Number(/<Size>(\d+)<\/Size>/.exec(match[1] as string)?.[1] ?? 0)
    if (key?.startsWith(folder)) found.push({ key: key.slice(folder.length), size })
  }
  return found
}

/** The keys under the owner's folder that start with `prefix`, relative to the folder (ListObjectsV2, signed here). */
async function list(deps: SyncDeps, folder: string, prefix: string, after: string | null): Promise<{ keys: Listed[]; next: string | null }> {
  const host = new URL(deps.env.endpoint).host
  const path = `/${encodePath(deps.env.bucket)}`
  const query: Record<string, string> = { 'list-type': '2', prefix: `${folder}${prefix}`, 'max-keys': String(MAX_KEYS_PER_CALL) }
  if (after) query['continuation-token'] = after
  const headers = signedHeaders({ method: 'GET', host, path, query, payloadHash: 'UNSIGNED-PAYLOAD', accessKeyId: deps.env.accessKeyId, secret: deps.env.secret, region: deps.env.region, now: deps.now() })
  const search = new URLSearchParams(query).toString().replace(/\+/g, '%20')
  const answer = await deps.fetch(`https://${host}${path}?${search}`, { headers })
  const text = await answer.text()
  if (!answer.ok) throw new Error(`list refused: HTTP ${answer.status}`)
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(text)
  const next = truncated ? (/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(text)?.[1] ?? null) : null
  return { keys: listedObjects(text, folder), next }
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

interface SyncRequest {
  op?: string
  method?: string
  keys?: unknown
  prefix?: unknown
  after?: unknown
}

function signKeys(deps: SyncDeps, folder: string, body: SyncRequest): Response {
  const method = body.method
  if (method !== 'PUT' && method !== 'GET' && method !== 'HEAD' && method !== 'DELETE') return json(400, { error: 'method' })
  if (!Array.isArray(body.keys) || body.keys.length < 1 || body.keys.length > MAX_KEYS_PER_CALL) return json(400, { error: 'keys' })
  const safe = body.keys.map(safeKey)
  if (safe.some((key) => key === null)) return json(400, { error: 'key' })
  return json(200, { signed: (safe as string[]).map((key) => sign(deps, method, `${folder}${key}`)) })
}

/** A prefix may be empty or end in "/" (a folder); the rest must be a safe key. */
function safePrefix(prefix: unknown): string | null {
  if (typeof prefix !== 'string') return null
  if (prefix === '') return ''
  return safeKey(prefix.endsWith('/') ? prefix.slice(0, -1) : prefix) ? prefix : null
}

async function listKeys(deps: SyncDeps, folder: string, body: SyncRequest): Promise<Response> {
  const prefix = safePrefix(body.prefix)
  if (prefix === null) return json(400, { error: 'prefix' })
  const after = typeof body.after === 'string' && body.after.length < 2000 ? body.after : null
  return json(200, await list(deps, folder, prefix, after))
}

/**
 * POST {"op":"sign","method":"PUT"|"GET"|"HEAD"|"DELETE","keys":["snapshots/12.gz", ...]} → {"signed":[{method,url}, ...]}
 * POST {"op":"list","prefix":"files/","after":null} → {"keys":[{key,size}], "next": token|null}
 */
export async function handle(deps: SyncDeps, request: Request): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method' })
  const owner = await ownerOf(deps, request.headers.get('authorization'))
  if (!owner) return json(401, { error: 'signed_out' })
  let body: SyncRequest
  try {
    body = (await request.json()) as SyncRequest
  } catch {
    return json(400, { error: 'body' })
  }
  const folder = `u/${owner}/`
  if (body.op === 'sign') return signKeys(deps, folder, body)
  if (body.op === 'list') return listKeys(deps, folder, body)
  return json(400, { error: 'op' })
}

/** For tests: forget the cached keys. */
export function forgetKeys(): void {
  keys = null
}
