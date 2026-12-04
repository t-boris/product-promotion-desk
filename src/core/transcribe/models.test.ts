// The download of the speech model, against a server on this computer: a fresh download, one that continues where it stopped, a file that is
// not the expected one, a stop in the middle, and servers that answer a range in other ways.

import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DOWNLOAD_CANCELLED, ModelFetcher, type ModelFile } from './models'

const BIG = Buffer.from(Array.from({ length: 300_000 }, (_, i) => (i * 31) % 251))
const SMALL = Buffer.from('a small model that finds where somebody speaks')
const sha = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

let dir: string
let server: Server
let base: string
/** What the server was asked: the path and the Range header of each request. */
let asked: { path: string; range: string | undefined }[]
/** How the server answers; a test replaces it. */
let answer: (request: IncomingMessage, response: ServerResponse, body: Buffer) => void

const plain = (request: IncomingMessage, response: ServerResponse, body: Buffer): void => {
  const range = /^bytes=(\d+)-$/.exec(request.headers.range ?? '')
  if (range) {
    const from = Number(range[1])
    if (from >= body.length) {
      response.writeHead(416).end()
      return
    }
    response.writeHead(206, { 'content-length': body.length - from })
    response.end(body.subarray(from))
    return
  }
  response.writeHead(200, { 'content-length': body.length })
  response.end(body)
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ppd-models-'))
  asked = []
  answer = plain
  server = createServer((request, response) => {
    asked.push({ path: request.url ?? '', range: request.headers.range })
    answer(request, response, request.url === '/big.bin' ? BIG : SMALL)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
  rmSync(dir, { recursive: true, force: true })
})

const files = (over: Partial<ModelFile> = {}): ModelFile[] => [
  { name: 'small.bin', url: `${base}/small.bin`, bytes: SMALL.length, sha256: sha(SMALL) },
  { name: 'big.bin', url: `${base}/big.bin`, bytes: BIG.length, sha256: sha(BIG), ...over }
]
const fetcher = (list = files(), ticks = { n: 0 }): ModelFetcher => new ModelFetcher(join(dir, 'models'), list, () => (ticks.n += 1))
const path = (name: string): string => join(dir, 'models', name)

describe('downloading the speech model', () => {
  it('fetches every file, checks it, and only then gives it its name', async () => {
    const ticks = { n: 0 }
    const models = fetcher(files(), ticks)
    expect(models.state()).toEqual({ at: 'missing' })
    expect(models.total).toBe(SMALL.length + BIG.length)
    const done = models.start()
    expect(models.state()).toMatchObject({ at: 'downloading', total: SMALL.length + BIG.length })
    await done
    expect(models.state()).toEqual({ at: 'ready' })
    expect(models.ready()).toBe(true)
    expect(readFileSync(path('big.bin')).equals(BIG)).toBe(true)
    expect(readFileSync(path('small.bin')).equals(SMALL)).toBe(true)
    expect(existsSync(path('big.bin.part'))).toBe(false)
    expect(asked).toEqual([
      { path: '/small.bin', range: undefined },
      { path: '/big.bin', range: undefined }
    ])
    expect(ticks.n).toBeGreaterThan(1)
    expect(models.error).toBeNull()
    // What is there is not asked for again.
    await models.start()
    expect(asked).toHaveLength(2)
  })

  it('continues a download from the byte it stopped at', async () => {
    const models = fetcher()
    await models.start().catch(() => undefined)
    rmSync(path('big.bin'))
    writeFileSync(path('big.bin.part'), BIG.subarray(0, 100_000))
    asked = []
    expect(models.state()).toEqual({ at: 'missing' })
    await models.start()
    expect(asked).toEqual([{ path: '/big.bin', range: 'bytes=100000-' }])
    expect(readFileSync(path('big.bin')).equals(BIG)).toBe(true)
  })

  it('removes a file that is not the expected one and says so; nothing takes the model’s name', async () => {
    const models = fetcher(files({ sha256: sha(Buffer.from('another file')) }))
    await expect(models.start()).rejects.toThrow(/not the one expected, so it was removed/)
    expect(models.error).toMatch(/not the one expected/)
    expect(existsSync(path('big.bin'))).toBe(false)
    expect(existsSync(path('big.bin.part'))).toBe(false)
    expect(models.state()).toEqual({ at: 'missing' })
    expect(models.ready()).toBe(false)
  })

  it('stops when asked, keeps what came, and the next start continues from it', async () => {
    // The server sends the first part and then waits, so the stop comes in the middle.
    let release: () => void = () => undefined
    answer = (request, response, body) => {
      if (request.url !== '/big.bin' || request.headers.range) return plain(request, response, body)
      response.writeHead(200, { 'content-length': body.length })
      response.write(body.subarray(0, 120_000))
      release = () => response.destroy()
    }
    const models = fetcher()
    const done = models.start()
    const until = Date.now() + 3000
    while (Date.now() < until && (!existsSync(path('big.bin.part')) || statSync(path('big.bin.part')).size < 120_000)) await new Promise((r) => setTimeout(r, 10))
    expect(models.state()).toMatchObject({ at: 'downloading', received: SMALL.length + 120_000 })
    await models.cancel()
    release()
    await expect(done).rejects.toThrow(DOWNLOAD_CANCELLED)
    expect(models.error).toBe(DOWNLOAD_CANCELLED)
    expect(statSync(path('big.bin.part')).size).toBe(120_000)
    expect(models.state()).toEqual({ at: 'missing' })

    answer = plain
    asked = []
    await models.start()
    expect(asked).toEqual([{ path: '/big.bin', range: 'bytes=120000-' }])
    expect(readFileSync(path('big.bin')).equals(BIG)).toBe(true)
    expect(models.error).toBeNull()
  })

  it('writes the file from its start when the server ignores the range, and starts over when the piece on the disk is longer than the file', async () => {
    const models = fetcher()
    await models.start()
    rmSync(path('big.bin'))
    writeFileSync(path('big.bin.part'), Buffer.alloc(50_000, 1))
    // This server sends the whole file whatever is asked.
    answer = (_request, response, body) => {
      response.writeHead(200, { 'content-length': body.length })
      response.end(body)
    }
    await models.start()
    expect(readFileSync(path('big.bin')).equals(BIG)).toBe(true)

    rmSync(path('big.bin'))
    // A piece longer than the whole file can only be something else.
    writeFileSync(path('big.bin.part'), Buffer.alloc(BIG.length + 10, 2))
    answer = plain
    asked = []
    await models.start()
    expect(asked).toEqual([{ path: '/big.bin', range: undefined }])
    expect(readFileSync(path('big.bin')).equals(BIG)).toBe(true)
  })

  it('says what the server answered when it refuses, and keeps nothing wrong', async () => {
    answer = (_request, response) => response.writeHead(503).end()
    const models = fetcher()
    await expect(models.start()).rejects.toThrow(/The server answered 503/)
    expect(models.ready()).toBe(false)
  })

  it('removes the model and anything half-downloaded', async () => {
    const models = fetcher()
    await models.start()
    writeFileSync(path('big.bin.part'), 'left over')
    await models.remove()
    expect(existsSync(path('big.bin'))).toBe(false)
    expect(existsSync(path('small.bin'))).toBe(false)
    expect(existsSync(path('big.bin.part'))).toBe(false)
    expect(models.state()).toEqual({ at: 'missing' })
  })
})
