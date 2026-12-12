import { generateKeyPairSync, sign as edSign } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { forgetKeys, handle, safeKey, type SyncDeps } from './handler'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const x = (publicKey.export({ format: 'jwk' }) as { x: string }).x
const other = generateKeyPairSync('ed25519')

const ISSUER = 'https://auth.example.test'
const NOW = new Date('2026-12-12T12:00:00Z')
const b64 = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url')

function token(claims: Record<string, unknown>, key = privateKey, kid = 'k1'): string {
  const head = b64({ alg: 'EdDSA', kid })
  const body = b64({ sub: 'user-1', iss: ISSUER, exp: NOW.getTime() / 1000 + 600, ...claims })
  return `${head}.${body}.${edSign(null, Buffer.from(`${head}.${body}`), key).toString('base64url')}`
}

const deps = (calls: string[] = []): SyncDeps => ({
  env: { jwksUrl: 'https://auth.example.test/jwks', issuer: ISSUER, bucket: 'desk', endpoint: 'https://store.example.test', region: 'us-east-2', accessKeyId: 'AKIDEXAMPLE1', secret: 'secret' },
  now: () => NOW,
  fetch: (async (url: string) => {
    calls.push(String(url))
    if (String(url).endsWith('/jwks')) return new Response(JSON.stringify({ keys: [{ kty: 'OKP', crv: 'Ed25519', kid: 'k1', x }] }))
    return new Response('<ListBucketResult><Contents><Key>u/user-1/files/ab</Key><Size>5</Size></Contents><Contents><Key>u/user-2/files/zz</Key><Size>1</Size></Contents><IsTruncated>false</IsTruncated></ListBucketResult>')
  }) as typeof fetch
})

const post = (body: unknown, auth?: string): Request =>
  new Request('https://fn.example.test/', { method: 'POST', headers: auth ? { authorization: `Bearer ${auth}` } : {}, body: JSON.stringify(body) })

beforeEach(() => forgetKeys())

describe('the sync function', () => {
  it('signs addresses only inside the caller’s own folder', async () => {
    const answer = await handle(deps(), post({ op: 'sign', method: 'PUT', keys: ['snapshots/3.gz', 'files/abc'] }, token({})))
    expect(answer.status).toBe(200)
    const { signed } = (await answer.json()) as { signed: Array<{ method: string; url: string }> }
    expect(signed.map((s) => new URL(s.url).pathname)).toEqual(['/desk/u/user-1/snapshots/3.gz', '/desk/u/user-1/files/abc'])
    expect(signed[0]?.method).toBe('PUT')
    expect(new URL(signed[0]!.url).searchParams.get('X-Amz-Expires')).toBe('900')
  })

  it('refuses a request without a valid token', async () => {
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }))).status).toBe(401)
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }, token({}, other.privateKey)))).status).toBe(401)
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }, token({ exp: NOW.getTime() / 1000 - 1 })))).status).toBe(401)
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }, token({ iss: 'https://elsewhere.test' })))).status).toBe(401)
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }, token({}, privateKey, 'unknown')))).status).toBe(401)
    expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: ['a'] }, token({ sub: '../user-2' })))).status).toBe(401)
  })

  it('refuses keys that could leave the folder', async () => {
    for (const key of ['../user-2/x', 'a//b', '/abs', 'a/./b', 'sp ace', '']) {
      expect((await handle(deps(), post({ op: 'sign', method: 'GET', keys: [key] }, token({})))).status, key).toBe(400)
    }
    expect(safeKey('snapshots/12-mac.sqlite.gz')).toBe('snapshots/12-mac.sqlite.gz')
  })

  it('lists only the caller’s folder, keys relative to it', async () => {
    const calls: string[] = []
    const answer = await handle(deps(calls), post({ op: 'list', prefix: 'files/' }, token({})))
    expect(await answer.json()).toEqual({ keys: [{ key: 'files/ab', size: 5 }], next: null })
    expect(new URL(calls.at(-1)!).searchParams.get('prefix')).toBe('u/user-1/files/')
  })

  it('refuses other methods and operations', async () => {
    expect((await handle(deps(), new Request('https://fn.example.test/', { method: 'GET' }))).status).toBe(405)
    expect((await handle(deps(), post({ op: 'sign', method: 'POST', keys: ['a'] }, token({})))).status).toBe(400)
    expect((await handle(deps(), post({ op: 'drop' }, token({})))).status).toBe(400)
  })
})
