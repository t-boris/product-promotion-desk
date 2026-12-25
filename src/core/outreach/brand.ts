// The brand of a product as its letters and its site show it, and the check of that site.
import { ApiError } from '../../shared/api'
import { BRIEF_FIELDS, type Brand, type BrandInput, type DomainOption, type Material } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { parseEmail } from '../channels/mailboxes'
import { publicAddress } from '../research/intake'
import { line, long, pick, type OutreachBase } from './base'
import { date } from './fields'
import { plainDomain } from './reading'
import { checkSite, type SiteProbe } from './site'

/** The brand with the words of the form; what the form does not carry stays. */
function withTexts(old: Brand, input: BrandInput): Brand {
  const next: Brand = { ...old }
  for (const key of ['publicName', 'founder', 'site', 'siteText', 'replyTested', 'language'] as const) if (input[key] !== undefined) next[key] = line(input[key], 300)
  for (const key of ['description', 'signature', 'postal', 'optOut', 'siteBrief'] as const) if (input[key] !== undefined) next[key] = long(input[key], 3000)
  if (input.brief) next.brief = Object.fromEntries(BRIEF_FIELDS.map((f) => [f, long(input.brief![f], 1000)])) as unknown as Brand['brief']
  if (next.description !== old.description) next.descriptionVersion = Math.max(old.descriptionVersion, old.description ? 1 : 0) + 1
  return next
}

const materialsOf = (materials: Material[]): Material[] => materials.slice(0, 30).map((m) => ({ name: line(m.name, 160), kind: pick(m.kind, ['working', 'simulation', 'local'] as const, 'simulation'), url: line(m.url, 1000), note: line(m.note, 500) })).filter((m) => m.name)

function requirePublicMaterials(materials: Material[]): void {
  for (const m of materials) if (m.kind !== 'local' && m.url && !publicAddress(m.url)) throw new ApiError('invalid_input', `The address of "${m.name}" is not public. Mark it as local, or give its public address.`)
}

const domainsOf = (domains: DomainOption[]): DomainOption[] => domains.slice(0, 20).map((d) => ({ domain: plainDomain(String(d.domain)), state: pick(d.state, ['proposed', 'free', 'bought', 'connected', 'rejected'] as const, 'proposed'), risk: line(d.risk, 300), source: line(d.source, 300), firstYear: line(d.firstYear, 40), renewal: line(d.renewal, 40), checkedAt: date(d.checkedAt) })).filter((d) => d.domain)

/** The addresses and signatures the brand had before: a letter that still has one of them is out of date. */
const formerWords = (old: Brand, next: Brand): string[] => [...new Set([...old.earlier, ...(['postal', 'signature'] as const).filter((k) => old[k] && old[k] !== next[k]).map((k) => old[k])])].filter((t) => t !== next.postal && t !== next.signature).slice(-10)

export class OutreachBrand {
  constructor(private readonly base: OutreachBase, private readonly probe: SiteProbe | null) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  saveBrand(rawProduct: Id, input: BrandInput): Brand {
    const productId = this.base.product(rawProduct), old = this.store.brand(productId), next = withTexts(old, input)
    if (input.sender !== undefined) next.sender = input.sender.trim() ? parseEmail(input.sender, 'The sender address') : ''
    if (!/\p{L}{3}/u.test(next.optOut)) throw new ApiError('invalid_input', 'The wording of refusal is required in every letter.')
    if (input.materials) next.materials = materialsOf(input.materials)
    requirePublicMaterials(next.materials)
    if (input.domains) next.domains = domainsOf(input.domains)
    next.earlier = formerWords(old, next)
    // Checks of another site or of another sender say nothing about this one.
    if (plainDomain(next.site) !== plainDomain(old.site)) Object.assign(next, { checks: [], dns: null })
    if (next.sender !== old.sender) Object.assign(next, { dns: null, replyTested: input.replyTested === undefined ? '' : next.replyTested })
    this.store.setBrand(productId, next)
    this.base.changed()
    return next
  }
  async checkSite(rawProduct: Id): Promise<Brand> {
    const productId = this.base.product(rawProduct)
    if (!this.probe) throw new ApiError('unavailable', 'The site cannot be checked from here.')
    const site = this.store.brand(productId).site
    const result = await checkSite(this.probe, this.store.brand(productId), this.store.now())
    const now = this.store.brand(productId)
    if (now.site === site) this.store.setBrand(productId, { ...now, ...result })
    this.base.changed()
    return this.store.brand(productId)
  }
}
