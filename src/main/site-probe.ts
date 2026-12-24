// Opens the public site of a product the way a visitor's browser does and asks its domain for the records of mail (REQ-028). It only reads.
import { Resolver } from 'node:dns/promises'
import type { SitePage, SiteProbe } from '../core/outreach/site'

const TIMEOUT_MS = 15_000
const MAX_PAGE = 2 * 1024 * 1024

export class NetSiteProbe implements SiteProbe {
  async open(url: string): Promise<SitePage> {
    const answer = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'text/html,*/*;q=0.5', 'user-agent': 'Mozilla/5.0 (Macintosh) SiteCheck/1.0' } })
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of answer.body ?? []) {
      chunks.push(chunk)
      size += chunk.length
      if (size > MAX_PAGE) break
    }
    return { status: answer.status, finalUrl: answer.url || url, html: Buffer.concat(chunks).toString('utf8') }
  }
  async records(name: string, type: 'MX' | 'TXT'): Promise<string[]> {
    const resolver = new Resolver({ timeout: 5000, tries: 2 })
    try {
      return type === 'MX' ? (await resolver.resolveMx(name)).map((r) => r.exchange) : (await resolver.resolveTxt(name)).map((r) => r.join(''))
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === 'ENODATA' || code === 'ENOTFOUND') return []
      throw error
    }
  }
}
