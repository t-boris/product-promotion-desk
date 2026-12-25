// The platforms the application can connect, how an account of each is connected, and the profiles of other sites.

import type { Id } from './basics'

/** What a post on a platform can contain. */
export type PlatformContentKind = 'text' | 'image' | 'video' | 'link'

/** A kind of account a platform has (DEC-074): Instagram's professional or personal, Facebook's Page or personal profile. Asked for each account. */
export interface AccountKindChoice {
  id: string
  label: string
  /** One sentence: what this kind is, so the owner can tell which one the account is. */
  hint: string
}

/** One step of connecting an account (DEC-074). A step with an address has a button that opens it in the account's own browser. */
export interface GuideStep {
  text: string
  url?: string
  /** The words of the button that opens `url`. */
  link?: string
}

/** The key of an API account as it is written inside a sentence: its label in lower case, unless the label starts with a name ("Threads access token"). */
export const keyNameOf = (api: { keyLabel: string; keyName?: string }): string => api.keyName ?? api.keyLabel.toLowerCase()

/** A key's name after its article: "a bot token", "an Instagram access token". */
export const aKeyNameOf = (api: { keyName?: string; keyLabel: string }): string => {
  const name = keyNameOf(api)
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`
}

/** A platform the application can connect, taken from the registered connectors (DEC-009). */
export interface PlatformInfo {
  /** Connector id, e.g. "reddit" or "universal". */
  connectorId: string
  /** Key stored on accounts and channels, e.g. "reddit" or "instagram". */
  platform: string
  label: string
  /** False for the universal connector and for the named platforms served by it: each site needs a site profile. */
  prepared: boolean
  loginUrl: string
  /** The platform's registration page, opened in the account's own browser (DEC-015); empty when there is none. */
  signupUrl?: string
  /** Said instead of the registration steps when the platform has no registration page on the web. */
  signupNote?: string
  /** Where channels of the platform are found and chosen (a list or a search of communities, groups, accounts), opened in the account's own browser (DEC-028); empty when the platform has none. */
  browseUrl?: string
  /** Present when the platform can also be worked through its own API with a key the owner saves (DEC-055): a Telegram bot. */
  /** `renews`: the platform's keys end, and the application renews a saved one by itself before it does (a Threads access token, DEC-080). */
  /** `work`: what the application does through such an account, when it is not everything. `keyDays`: a key ends that many days after it is made and is not renewed (LinkedIn, DEC-084). */
  api?: { accountKind: string; keyLabel: string; keyName?: string; steps: GuideStep[]; onceSecret?: { label: string; hint: string }; renews?: true; work?: string; keyDays?: number; keyId?: { label: string; hint: string }; channel?: { example: string; hint: string }; signIn?: { label: string } }
  /** The kinds of account the platform has (DEC-074); absent when it has one. */
  kinds?: AccountKindChoice[]
  /** How a browser account of the platform is connected, per kind; the key '' is for a kind not said yet, or a platform with no kinds (DEC-074). */
  guides?: Record<string, GuideStep[]>
  /** True when the connector can tell whether the account has joined a channel, so the AI may be asked to join one (DEC-029). */
  canJoin?: boolean
  /** The platform whose account this one signs in through (DEC-027): Threads signs in with Instagram. Such an account has no credentials of its own. */
  signsInWith?: string
  /** Named platform served by the universal connector (DEC-013): what address to give, what a post holds, what to know. */
  hint?: string
  /** A typical address to type, shown as the placeholder; and the template that turns "@name" into an address (`{handle}`). */
  example?: string
  handleUrl?: string
  accepts?: PlatformContentKind[]
  note?: string
}

/** An idea for a channel to connect. Unverified: the address is checked only when the channel is assessed. */
export interface ChannelSuggestion {
  /** Platform key from `PlatformInfo.platform`, or "other" for an unknown site. */
  platform: string
  /** Address or short form, e.g. "r/astrology" or "https://forum.example.com/". */
  target: string
  /** Why it may fit this product, in plain words. */
  reason: string
}

/**
 * Draft of a declarative site profile prepared by the AI for the universal connector. It is never executable
 * code: it is validated against the connector's schema, shown to the owner, and saved only after the owner accepts.
 */
export interface SiteProfileDraft {
  host: string
  /** The profile definition in the connector's schema; opaque to the interface, saved back unchanged. */
  definition: unknown
  valid: boolean
  /** Validation problems; empty when valid. */
  problems: string[]
  /** What the profile says, in plain lines for the owner to review (pages, sign-in check, what can be published). */
  summary: string[]
  /** Set when no usable draft could be made: step-by-step manual instructions, with the reason first. */
  instructions: string[]
}

export interface SavedSiteProfile {
  id: Id
  host: string
  version: number
  valid: boolean
  errors: string[]
}
