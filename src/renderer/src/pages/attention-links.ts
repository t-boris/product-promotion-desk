import type { AttentionItem, Channel, Product } from '../../../shared/types'
import { accountHref, productHref } from '../route'

export interface FixLink {
  href: string
  label: string
  /** The product the problem belongs to, when it could be worked out. */
  productName: string | null
}

export interface LinkSources {
  channels: Channel[]
  products: Product[]
}

type LinkOf = (refId: string, sources: LinkSources) => FixLink | null

const nameOf = (products: Product[], id: string | null): string | null => products.find((p) => p.id === id)?.name ?? null
const ownerOf = (channels: Channel[], channelId: string): string | null => channels.find((c) => c.id === channelId)?.productId ?? null

/** A trial that is over is answered, and a post that took off is read, where the numbers are: on the channel's Results tab. */
const resultsLink =
  (label: string): LinkOf =>
  (channelId, { channels, products }) => {
    const owner = ownerOf(channels, channelId)
    return { href: `#/channels/${channelId}/results${owner ? `?product=${owner}` : ''}`, label, productName: nameOf(products, owner) }
  }

/** Dates ahead are prepared on the Posts screen, in the calendar. */
const datesLink: LinkOf = (productId, { products }) => ({
  href: `#/posts?${new URLSearchParams({ product: productId, view: 'calendar' }).toString()}`,
  label: 'Open the dates ahead',
  productName: nameOf(products, productId)
})

const channelLink: LinkOf = (channelId, { channels, products }) => {
  const productId = ownerOf(channels, channelId)
  if (!productId) return { href: productHref(null), label: 'Open Setup', productName: null }
  const productName = nameOf(products, productId)
  return { href: productHref(productId, 'channels'), label: productName ? `Open ${productName} channels` : 'Open channels', productName }
}

const accountLink: LinkOf = (accountId, { channels, products }) => {
  const users = [...new Set(channels.filter((c) => c.accountId === accountId).map((c) => c.productId))]
  const names = users.flatMap((id) => nameOf(products, id) ?? [])
  return { href: accountHref(accountId), label: 'Open Accounts', productName: names.length > 0 ? names.join(', ') : null }
}

const productLink: LinkOf = (productId, { products }) => ({ href: productHref(productId), label: 'Open Setup', productName: nameOf(products, productId) })

/** The items with a place of their own, known by how their id begins. */
const LINK_BY_ID: readonly { prefix: string; linkOf: LinkOf }[] = [
  { prefix: 'trial:', linkOf: resultsLink('Open the trial') },
  { prefix: 'tookoff:', linkOf: resultsLink('Open the results') },
  { prefix: 'seasonal:', linkOf: datesLink }
]

/** Every other item, by what it is about; an opportunity and an action are decisions about content and have no such link. */
const LINK_BY_REF: Partial<Record<AttentionItem['refType'], LinkOf>> = { channel: channelLink, account: accountLink, product: productLink }

/**
 * Where the owner fixes a problem that is not a decision about content. A channel belongs to a product (DEC-009), so its
 * link opens that product's Channels screen. An account belongs to no product (DEC-015): its link opens the Accounts section with that
 * account selected, and the products that use it are named. The attention item carries only the channel or account id, so everything is looked up here.
 */
export function fixLinkFor(item: AttentionItem, sources: LinkSources): FixLink | null {
  const linkOf = LINK_BY_ID.find(({ prefix }) => item.id.startsWith(prefix))?.linkOf ?? LINK_BY_REF[item.refType]
  return linkOf ? linkOf(item.refId, sources) : null
}

/** Where the owner connects a channel: the Channels screen of the product, or Setup (where a product is added) when there is none,
 *  since a channel always belongs to a product (DEC-009). */
export function connectChannelHref(productId: string | null | undefined): string {
  return productId ? productHref(productId, 'channels') : productHref(null)
}
