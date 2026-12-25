// Where the link of a post goes on each platform (DEC-036, DEC-044), and the tags that say which channel a visit came from.

import { formOf, platformLabel, type PlatformForm } from './platform-forms'
import { toPlainText } from './post-plain-text'
import type { PostMarkup } from './types'

/**
 * What the AI that writes a post is told about the platform's link: nothing when the form has a field for it, else where it goes. The same
 * rule `renderForPlatform` applies, so the AI does not write what the platform cannot take.
 */
export function linkRuleOf(platform: string): string | null {
  const link = formOf(platform).link
  if (link === 'in_text') return `${platformLabel(platform)} has no link field: a link is added at the end of the text, and counts against the text limit.`
  if (link === 'in_bio') return `${platformLabel(platform)} does not show links in a post: leave "link" empty. The application ends the caption with "${BIO_LINE}" itself, so do not write that line; it counts against the text limit.`
  return null
}

/**
 * Whether the text already holds this very address, not a longer one that starts with it ("https://x.io" is not in "https://x.io/pricing" or
 * in "https://x.io:8080"), with or without a closing slash ("https://x.io" is in "https://x.io/."), and not as the end of another word
 * ("x.io/a" is not in "notx.io/a"). The scheme and the host are read without their case ("https://X.io" is "https://x.io"); the rest of the
 * address is not, because a path can be case-sensitive: "https://x.io/Docs" is not "https://x.io/docs".
 */
function holdsAddress(text: string, address: string): boolean {
  return addressPattern(address)?.test(text) ?? false
}

/** The pattern `holdsAddress` reads with (`g`: every place the address stands); null for an empty address. */
function addressPattern(address: string, flags = 'u'): RegExp | null {
  const base = address.replace(/\/+$/, '')
  if (base === '') return null
  const origin = /^(?:[a-z][a-z0-9+.-]*:\/\/)?[^/?#]*/i.exec(base)?.[0].length ?? 0
  const pattern = [...base]
    .map((c, i) => (i < origin && /[A-Za-z]/.test(c) ? `[${c.toLowerCase()}${c.toUpperCase()}]` : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  const more = '[\\p{L}\\p{N}_%~@+/?#&=-]'
  return new RegExp(`(?<![\\p{L}\\p{N}_@./:-])${pattern}(?:/(?!${more}|\\.[\\p{L}\\p{N}]|:\\d))?(?!${more}|\\.[\\p{L}\\p{N}]|:\\d)`, flags)
}

/** The tags `taggedLink` adds to the site's address. */
const SITE_TAGS = ['utm_source', 'utm_medium', 'utm_campaign'] as const

/** The address without the tags `taggedLink` adds; null when it carries none of them or is not a web address. */
function withoutSiteTags(address: string): string | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !SITE_TAGS.some((key) => url.searchParams.has(key))) return null
  for (const key of SITE_TAGS) url.searchParams.delete(key)
  return url.toString()
}

/**
 * Where the text holds the link's address without its tags, and not the tagged link itself: the owner wrote the site's address in the words, and the link
 * is that address tagged for the channel. That address in the text then carries the tags, and no second address is added (`placeLink`). Null: it does not.
 */
function untaggedAddressIn(text: string, link: string): RegExp | null {
  if (holdsAddress(text, link)) return null
  const bare = withoutSiteTags(link)
  const pattern = bare === null ? null : addressPattern(bare, 'gu')
  return pattern !== null && pattern.test(text) ? pattern : null
}

/** The closing line of a caption on a platform that does not make a link in a post work: the link is in the account's profile (DEC-044). */
export const BIO_LINE = 'Link in bio'

/** Whether the text already sends the reader to the profile ("link in bio", "link in my profile"), so the line is not written twice. */
const holdsBioLine = (text: string): boolean => /\blink\s+in\s+(?:my\s+|our\s+|the\s+)?(?:bio|profile)\b/i.test(text)

/** A post's words with its link placed: `link` is what still goes into a field, `shown` the link as the post shows it, `note` what the owner is told. */
export interface PlacedLink {
  text: string
  link: string | null
  shown: string | null
  note: string | null
}

/**
 * The link of a draft where the platform has no field for it (DEC-036). `in_text`: the last paragraph of the text, unless the text already holds
 * that very address. `in_bio`: the address is not sent; the last paragraph is "Link in bio", unless the text says so already. Either way the link is
 * no longer a separate part of the post, so nothing is typed into a field that is not there, and the preview says what became of it.
 */
export function placeLink(form: PlatformForm, label: string, text: string, link: string | null): PlacedLink {
  const address = link?.trim() ?? ''
  if (address === '' || form.link === 'field') return { text, link, shown: link, note: null }
  if (form.link === 'in_bio') return pointToProfile(label, text)
  if (holdsAddress(text, address)) return { text, link: null, shown: link, note: null }
  const untagged = untaggedAddressIn(text, address)
  if (untagged !== null) {
    // The owner wrote the site's address in the words: that address carries the channel's tags, and the post holds one address, not two.
    untagged.lastIndex = 0
    return { text: text.replace(untagged, () => address), link: null, shown: link, note: `The address in the text carries the tags of the link, so the site's analytics can tell where a visit came from.` }
  }
  return { text: text.trim() === '' ? address : `${text.trimEnd()}\n\n${address}`, link: null, shown: link, note: `${label} has no link field: the link is added at the end of the text.` }
}

/** The caption with the closing line that sends the reader to the profile, where the link lives. */
function pointToProfile(label: string, text: string): PlacedLink {
  // A line that only points to the profile is no caption: with no words of the owner's, a link alone is still nothing to post.
  if (text.trim() === '' || holdsBioLine(text)) return { text, link: null, shown: null, note: null }
  return { text: `${text.trimEnd()}\n\n${BIO_LINE}`, link: null, shown: null, note: `${label} does not make a link in a post clickable and has no field for it: the caption ends with "${BIO_LINE}", and the link belongs in the profile.` }
}

const WEB_ADDRESS = /(?:\bhttps?:\/\/|\bwww\.)[^\s]/i

/** What a platform that never opens an address in a post (Instagram) says when the caption holds one: the reader cannot open it. */
export function deadAddressNote(platform: string, text: string): string | null {
  if (formOf(platform).link !== 'in_bio' || !WEB_ADDRESS.test(text)) return null
  return `${platformLabel(platform)} does not make an address in a caption clickable: put the link in the profile.`
}

/** Raised when where a link goes on a platform, or what is said of it, changes: an approval given under the old placement stops matching. */
export const LINK_PLACEMENT_VERSION = 1
/** The placement of a post whose text holds the site's address without tags: that address gets the channel's tags (one address, not two). */
export const TAGGED_IN_TEXT_VERSION = 2

/**
 * How the link of a draft is placed on `platform` when its form has no field for it (`in_text:1`, `in_bio:1`), or null when the draft has no link
 * or the form has a field. The approval hash carries it (DEC-036): a draft approved before the rule existed, or under another placement, was
 * approved for a different post than the one this rule types, and is approved again. Reddit and a draft without a link are never touched.
 * `in_text:2`: the text holds the site's address without tags, and that address gets them; only a post this changes is approved again.
 */
export function linkPlacementOf(platform: string, link: string | null | undefined, content: { text: string; markup?: PostMarkup }): string | null {
  const form = formOf(platform)
  const how = form.link
  if (how === 'field' || !link || link.trim() === '') return null
  // The words as `renderForPlatform` places the link in them: a post of the post editor reaches a plain platform as plain text.
  const words = content.markup === 'markdown' && form.format === 'plain' ? toPlainText(content.text) : content.text
  return `${how}:${how === 'in_text' && untaggedAddressIn(words, link.trim()) !== null ? TAGGED_IN_TEXT_VERSION : LINK_PLACEMENT_VERSION}`
}

/**
 * The address of the product's site that ends a new post, or null (DEC-044): only where the link goes in the post's text or points to the profile
 * (`in_text`, `in_bio`), never into a platform's link field (a Reddit post with a link is another kind of post), and only when the product keeps
 * the setting on and has a site. The one answer for the core, which writes it into the first draft, and for the composer's preview.
 */
export function siteLinkFor(platform: string, product: { websiteUrl: string | null; addSiteLink: boolean; tagSiteLink?: boolean }, channelTarget?: string): string | null {
  const how = formOf(platform).link
  if (how !== 'in_text' && how !== 'in_bio') return null
  const address = product.websiteUrl?.trim() ?? ''
  if (!product.addSiteLink || address === '') return null
  // On Instagram the address is not printed (the caption says "Link in bio"): there is nothing to tag.
  return product.tagSiteLink && how === 'in_text' && channelTarget ? taggedLink(address, platform, channelTarget) : address
}

/**
 * The site's address with the tags a site's analytics reads (utm_source: the platform, utm_medium: social, utm_campaign: the channel), so a visit
 * says where it came from. Tags the address already has are kept; an address that is not a web address is returned as it is.
 */
export function taggedLink(address: string, platform: string, channelTarget: string): string {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return address
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return address
  const channel = channelTarget.toLowerCase().replace(/^(@|r\/)/, '').replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '')
  const tags: [string, string][] = [['utm_source', platform], ['utm_medium', 'social'], ['utm_campaign', channel]]
  for (const [key, value] of tags) if (value && !url.searchParams.has(key)) url.searchParams.set(key, value)
  return url.toString()
}
