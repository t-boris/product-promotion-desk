// Small pure rules about a channel address, kept apart from model.ts (which the screens import with their components) so they can be tested and shared.

import type { ChannelSuggestion, PlatformInfo } from '../../../../shared/types'

/** What the owner typed, with a handle ("@brand") on a named platform turned into the address it stands for. */
export function typedAddress(info: PlatformInfo | undefined, text: string): string {
  const handle = /^@([A-Za-z0-9_.]{1,60})$/.exec(text.trim())?.[1]
  return handle && info?.handleUrl ? info.handleUrl.replace('{handle}', handle) : text.trim()
}

/** The platform a suggestion is meant for: "other" (or an unknown key) means a site the app has no prepared connector for. */
export function platformOfSuggestion(suggestion: ChannelSuggestion, platforms: PlatformInfo[]): PlatformInfo | undefined {
  return platforms.find((p) => p.platform === suggestion.platform) ?? platforms.find((p) => p.platform === 'web')
}

/** A web address reduced to compare two spellings of it: no scheme, no "www."/"m.", no closing slash, lower case. The query stays: profile.php?id=… is a page by it. */
function plainUrl(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^(www\.|m\.)/, '')
    .replace(/\/+(?=[?#]|$)/, '')
}

/** Whether two web addresses are the same page written two ways ("https://www.instagram.com/brand/" and "instagram.com/brand"). */
export function samePage(a: string, b: string): boolean {
  const left = plainUrl(a)
  return left !== '' && left === plainUrl(b)
}

/** The handle a web address is the page of ("instagram.com/brand", "threads.net/@brand"), without its "@"; null for any other address. */
export function handleInAddress(address: string): string | null {
  const plain = plainUrl(address).replace(/[?#].*$/, '')
  const [host, ...path] = plain.split('/')
  if (!host?.includes('.') || path.length !== 1) return null
  return /^@?([a-z0-9_.]{1,60})$/.exec(path[0] ?? '')?.[1] ?? null
}
