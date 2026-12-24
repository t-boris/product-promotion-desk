// Whether the recipient finds what a letter names (REQ-028): the site, its www address and where they lead, and what the domain says about mail.
// Reading only: no form is submitted, no message is sent, and nothing found here is called a delivery.
import { ApiError } from '../../shared/api'
import type { Brand, DnsFact, SiteCheck } from '../../shared/outreach'
import { canonicalAddress, publicAddress } from '../research/intake'
import { plainDomain } from './reading'

export interface SitePage { status: number; finalUrl: string; html: string }
export interface SiteProbe {
  /** Opens a page as a browser would, following its redirects. Throws when it does not open. */
  open(url: string): Promise<SitePage>
  /** The records of a name; empty when there are none; throws when the question itself failed. */
  records(name: string, type: 'MX' | 'TXT'): Promise<string[]>
}

const PLACEHOLDER = /coming soon|under construction|launching soon|parked (?:domain|free)|domain (?:is )?for sale|website is (?:not )?(?:published|available)|account suspended|default web page|сайт в разработке|скоро открытие/i
const visible = (html: string): string => html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

/** Where the forms of a page send what is typed: an address when the page names one, else the page that takes it. */
function formsOf(page: SitePage): string[] {
  return [...new Set([...page.html.matchAll(/<form\b([^>]*)>/gi)].map(([, attributes]) => {
    const action = (/\baction\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attributes!)?.slice(1).find((v) => v !== undefined) ?? '').replace(/&amp;/g, '&')
    const address = /[^\s/:?&=]+@[^\s/?&]+\.[a-z]{2,}/i.exec(action)?.[0]
    if (address) return address.toLowerCase()
    try { const to = new URL(action, page.finalUrl); return `${to.host}${to.pathname}` } catch { return '' }
  }).filter(Boolean))].slice(0, 5)
}

export async function checkSite(probe: SiteProbe, brand: Brand, now: string): Promise<Pick<Brand, 'checks' | 'dns'>> {
  const domain = plainDomain(brand.site)
  if (!canonicalAddress(`https://${domain}`)) throw new ApiError('invalid_input', 'Enter the public address of the site first.')
  // The examples a letter may link to are opened as well: one that is gone must not be offered.
  const examples = brand.materials.filter((m) => m.kind !== 'local' && publicAddress(m.url)).map((m) => publicAddress(m.url)!)
  const path = /^[^/]+(\/.*)$/.exec(brand.site.trim().replace(/^https?:\/\//i, ''))?.[1] ?? '/'
  const checks: SiteCheck[] = []
  for (const url of [`https://${domain}${path}`, ...(domain.split('.').length === 2 ? [`https://www.${domain}${path}`] : []), ...examples]) {
    if (checks.some((c) => c.url === url)) continue
    const main = !examples.includes(url)
    try {
      const page = await probe.open(url)
      const words = visible(page.html), title = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(page.html)?.[1] ?? '').replace(/\s+/g, ' ').trim().slice(0, 160)
      const ok = page.status >= 200 && page.status < 300
      // An answer of 200 with a "Coming soon" page is a placeholder, whatever its code says.
      const result = !ok ? 'unavailable' : PLACEHOLDER.test(`${title} ${words.slice(0, 1500)}`) || words.length < 40 ? 'placeholder' : main && brand.siteText.trim() && !words.toLowerCase().includes(brand.siteText.trim().replace(/\s+/g, ' ').toLowerCase()) ? 'different' : 'ok'
      checks.push({ url, at: now, finalUrl: page.finalUrl, status: page.status, https: page.finalUrl.startsWith('https://'), result, title, addresses: [...new Set([...page.html.matchAll(/mailto:([^"'?\s>]+)/gi)].map((m) => decodeURIComponent(m[1]!).toLowerCase()))].slice(0, 5), forms: formsOf(page) })
    } catch {
      checks.push({ url, at: now, finalUrl: '', status: null, https: false, result: 'unavailable', title: '', addresses: [] })
    }
  }
  const mail = brand.sender ? plainDomain(brand.sender.slice(brand.sender.lastIndexOf('@') + 1)) : domain
  const look = async (name: string, type: 'MX' | 'TXT', test: RegExp, absent: DnsFact = 'absent'): Promise<DnsFact> => {
    try { return (await probe.records(name, type)).some((r) => test.test(r)) ? 'found' : absent } catch { return 'unknown' }
  }
  const [mx, spf, dkim, dmarc] = await Promise.all([
    look(mail, 'MX', /./), look(mail, 'TXT', /^v=spf1/i),
    // The name of a DKIM key is not published, so a key that is not under Google's usual name is unknown, not absent.
    look(`google._domainkey.${mail}`, 'TXT', /p=/i, 'unknown'), look(`_dmarc.${mail}`, 'TXT', /^v=DMARC1/i)
  ])
  // The former check of an address stays beside the new one, so a change can be seen.
  const former = checks.flatMap((c) => brand.checks.filter((k) => k.url === c.url).slice(0, 1))
  return { checks: [...checks, ...former], dns: { at: now, domain: mail, mx, spf, dkim, dmarc } }
}
