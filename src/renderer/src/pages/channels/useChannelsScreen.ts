import { useEffect, useRef } from 'react'
import type { Account, Channel, PlatformInfo } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { channelHref, type ChannelRoute } from '../../route'
import { platformOfAddress } from './add-channel'
import { neighbour, shownChannelId, type ChannelRow } from './channels-list'
import { suggestionBlock, type Blocked } from './suggestion-block'

/** Everything the Channels screen of a product asks the core for, except the numbers of the Overview. */
export function useChannelsData(productId: string) {
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const channels = useQuery('channels.list', { productId }, ['channels'])
  const everyChannel = useQuery('channels.list', undefined, ['channels'])
  const products = useQuery('products.list', undefined, ['products', 'passport'])
  const platforms = useQuery('platforms.list', undefined, [])
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const engines = useQuery('engines.list', undefined, ['settings'])
  return { accounts, channels, everyChannel, products, platforms, settings, engines }
}

export type ChannelsData = ReturnType<typeof useChannelsData>

/** What was read as lists: empty until they have arrived. */
export const listsOf = ({ accounts, channels, everyChannel, products, platforms }: ChannelsData) => ({
  accounts: accounts.data ?? [],
  channels: channels.data ?? [],
  everyChannel: everyChannel.data ?? [],
  products: products.data ?? [],
  platforms: platforms.data ?? []
})

/** The first thing that could not be read, or null. */
export const readError = ({ accounts, channels, products, platforms }: ChannelsData): string | null => accounts.error ?? channels.error ?? products.error ?? platforms.error

/** Why the AI cannot be asked about this product (null when it can), and the name of the engine it would be asked with. */
export function aiOf(productId: string, { products, settings, engines }: ChannelsData): { blocked: Blocked | null; engineLabel: string | undefined } {
  const product = products.data?.find((p) => p.id === productId)
  const engineId = settings.data?.engineId
  const blocked = suggestionBlock({
    productId,
    approved: product ? product.activePassportVersionId !== null : null,
    engineId,
    engines: engines.data,
    ready: !settings.loading && !engines.loading
  })
  return { blocked, engineLabel: engines.data?.find((e) => e.id === engineId)?.label }
}

/** The platform the flow starts on, as the link says it: the platform itself, the one of its address, or the one of the account just made for it. */
export function startPlatformOf(route: ChannelRoute, accounts: Account[], platforms: PlatformInfo[]): string | null {
  const ofAddress = route.address ? platformOfAddress(route.address, platforms) : null
  const account = route.accountId !== null ? accounts.find((a) => a.id === route.accountId) : undefined
  return route.platform ?? ofAddress ?? account?.platform ?? null
}

/** What stands beside the list. */
export interface ShownDetail {
  /** The "Add a channel" flow is open. */
  adding: boolean
  shownId: string | null
  selected: Channel | undefined
  /** The address names a channel that is not on the list. */
  missing: boolean
}

export function shownDetail(route: ChannelRoute, channels: ChannelsData['channels'], loaded: boolean, rows: ChannelRow[], visible: ChannelRow[]): ShownDetail {
  const channelList = channels.data ?? []
  // With no channel the flow is all there is (the way into the screen's first use); a channel asked for that is not on the list says so.
  const adding = route.adding || (loaded && channelList.length === 0)
  if (adding) return { adding, shownId: null, selected: undefined, missing: false }
  const shownId = shownChannelId(visible, rows, route.channelId)
  const missing = route.channelId !== null && loaded && !channels.loading && !rows.some((r) => r.id === route.channelId)
  return { adding, shownId, selected: channelList.find((c) => c.id === shownId), missing }
}

/** True while the key goes to a field the owner is typing in: the arrow keys then belong to the caret. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
}

const isPlainArrow = (event: KeyboardEvent): boolean => (event.key === 'ArrowDown' || event.key === 'ArrowUp') && !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)

/** Whether a key pressed now walks the list: a focused field, button or link of the page beside it keeps its own keys. */
function walksList(event: KeyboardEvent): boolean {
  if (!isPlainArrow(event) || event.defaultPrevented || isEditable(event.target)) return false
  const target = event.target as HTMLElement
  return target === document.body || target.closest('[data-testid="channel-list"]') !== null
}

/** The arrow keys walk the list, except while the "Add a channel" flow is open. */
export function useListArrows(adding: boolean, visible: ChannelRow[], shownId: string | null): void {
  const latest = useRef({ visible, shownId })
  latest.current = { visible, shownId }
  useEffect(() => {
    if (adding) return
    const onKey = (event: KeyboardEvent): void => {
      if (!walksList(event)) return
      const next = neighbour(latest.current.visible, latest.current.shownId, event.key === 'ArrowDown' ? 1 : -1)
      if (next === null || next === latest.current.shownId) return
      event.preventDefault()
      window.location.hash = channelHref(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [adding])
}
