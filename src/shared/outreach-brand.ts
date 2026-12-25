// The brand a product writes to companies under, its site and domains, and its working mailbox (REQ-028).
import type { CampaignBrief } from './outreach'
import type { OfferTerms } from './outreach-records'
import type { IsoTime } from './types'

export type MaterialKind = 'working' | 'simulation' | 'local'
export interface Material {
  name: string
  kind: MaterialKind
  url: string
  note: string
}
export type DomainState = 'proposed' | 'free' | 'bought' | 'connected' | 'rejected'
export interface DomainOption {
  domain: string
  state: DomainState
  risk: string
  source: string
  firstYear: string
  renewal: string
  checkedAt: string
}
export interface SiteCheck {
  url: string
  at: IsoTime
  finalUrl: string
  status: number | null
  https: boolean
  result: 'ok' | 'placeholder' | 'different' | 'unavailable'
  title: string
  /** The addresses the page gives for an answer. */
  addresses: string[]
  /** Where the forms of the page send what is typed. Who reads it there cannot be seen from outside. */
  forms?: string[]
}
/** What a page about the offer must tell (REQ-028). */
export const BRIEF_FIELDS = ['audience', 'firstScreen', 'example', 'trial', 'limits', 'contact'] as const
export type SiteBrief = Record<(typeof BRIEF_FIELDS)[number], string>
export const EMPTY_SITE_BRIEF: SiteBrief = { audience: '', firstScreen: '', example: '', trial: '', limits: '', contact: '' }
/** The brief as the campaign and its offer already say it. Only the owner's own terms: nothing is made up for a field nobody filled. */
export function siteBriefFrom(campaign: Pick<CampaignBrief, 'companyType' | 'buyerRole' | 'geography'>, offer: OfferTerms | null, brand: Pick<Brand, 'sender' | 'materials'>): SiteBrief {
  const shown = brand.materials.find((m) => m.kind !== 'local' && m.url)
  return {
    audience: [campaign.companyType, campaign.buyerRole, campaign.geography].filter(Boolean).join(', '), firstScreen: offer?.promise ?? '', example: shown ? `${shown.name}: ${shown.url}` : '',
    trial: offer?.test ?? '', limits: offer?.excludes ?? '', contact: brand.sender
  }
}

export type DnsFact = 'found' | 'absent' | 'unknown'
export interface Brand {
  publicName: string
  founder: string
  description: string
  /** Grows with every change of the description. */
  descriptionVersion: number
  language: string
  signature: string
  sender: string
  postal: string
  optOut: string
  site: string
  siteText: string
  siteBrief: string
  brief: SiteBrief
  materials: Material[]
  domains: DomainOption[]
  checks: SiteCheck[]
  dns: { at: IsoTime; domain: string; mx: DnsFact; spf: DnsFact; dkim: DnsFact; dmarc: DnsFact } | null
  /** The owner tested that an answer arrives: when, in the owner's words. */
  replyTested: string
  /** Postal addresses and signatures used before: a letter that still has one is out of date. */
  earlier: string[]
}
export const EMPTY_BRAND: Brand = {
  publicName: '', founder: '', description: '', descriptionVersion: 0, language: '', signature: '', sender: '', postal: '', optOut: 'If you would prefer not to hear from me again, please reply and let me know.', site: '', siteText: '', siteBrief: '', brief: EMPTY_SITE_BRIEF,
  materials: [], domains: [], checks: [], dns: null, replyTested: '', earlier: []
}
export type BrandInput = Partial<Pick<Brand, 'publicName' | 'founder' | 'description' | 'signature' | 'sender' | 'postal' | 'optOut' | 'site' | 'siteText' | 'siteBrief' | 'brief' | 'language' | 'materials' | 'domains' | 'replyTested'>>

export type MailboxState = 'none' | 'wrong' | 'connected' | 'lost' | 'off'
export interface MailboxView {
  state: MailboxState
  expected: string
  /** The address the provider let in. */
  connected: string
  alias: string
  drafts: boolean
  /** Places of the mailbox a check cannot read, in words. */
  missing: string[]
  error: string | null
  since: IsoTime | null
  /** The cloud copy is on: correspondence leaves this computer with it. */
  cloudOn: boolean
}
