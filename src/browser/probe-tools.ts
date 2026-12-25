// What the probes of a mission on a REAL browser back end share (join-probe.ts, post-picture-probe.ts): a list of checks, a site on 127.0.0.1
// that writes down what it was asked, and a few words for reading a tool's answer. Not imported by production code.

import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { McpToolResult } from '../core/mcp/protocol'

export interface ProbeCheck {
  name: string
  ok: boolean
  detail: string
}

export type Check = (name: string, ok: boolean, detail?: string) => void

/** A function that adds to the list, so that a probe reads as what it checks. */
export const checkInto =
  (checks: ProbeCheck[]): Check =>
  (name, ok, detail = '') =>
    void checks.push({ name, ok, detail })

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Waits for the site to hear of something, a tenth of a second at a time. The check that follows says whether it did. */
export async function waitFor(heard: () => boolean, tries: number): Promise<void> {
  for (let i = 0; i < tries && !heard(); i++) await pause(100)
}

/** The tool refused, and for the reason meant. */
export const refused = (result: McpToolResult, why = /(?:)/): boolean => result.isError === true && why.test(result.text)

export interface LocalSite {
  server: Server
  base: string
  /** Every request the site saw, as "METHOD path", in order. */
  hits: string[]
  close(): Promise<void>
}

export interface SiteRequest {
  method: string | undefined
  path: string
  body: string
}

/** A site on 127.0.0.1: writes every request down, then lets `answer` reply to it. */
export async function startLocalSite(answer: (asked: SiteRequest, response: ServerResponse) => void): Promise<LocalSite> {
  const hits: string[] = []
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const path = (request.url ?? '').split('?')[0] ?? ''
      hits.push(`${request.method} ${path}`)
      answer({ method: request.method, path, body }, response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { server, base, hits, close: () => new Promise<void>((resolve) => server.close(() => resolve())) }
}
