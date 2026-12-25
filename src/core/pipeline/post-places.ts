// The place a post is published with (feature default-location-on-published-posts-miami-fl): which name it is, resolved when the post is sent
// (channel, then product, then Settings: DEC-002), and the Facebook place of that name that the Instagram and Facebook APIs take (DEC-004).
// The Facebook place is found through a connector that may ask Meta (`findPlace`), or read from the address of the place's page the owner gives in
// Settings; what was found, or why nothing was, is kept in the settings by the name, so a post does not ask Meta again each time.

import type { Channel, KnownPlace } from '../../shared/types'
import { effectiveLocation, facebookPlaceId, placeKey, samePlace, takesLocation, type PlaceStatus, type PostLocation } from '../../shared/post-location'
import { ApiError } from '../../shared/api'
import { errorMessage } from './util'
import type { Core } from '../core'

/** A name Meta refused or did not know is asked about again only after this long, so a post does not wait on the same answer every time. */
export const PLACE_RETRY_MS = 24 * 60 * 60 * 1000

/** Why a send whose connector stopped with an error is marked: the place may have gone with the request, and nobody can say. */
export const PLACE_LOST = 'the connector stopped with an error, so it is not known whether the place went on.'

/** The connector of a Facebook Page: its key is the one Meta's Pages Search is meant for, so it is asked first. */
const PAGE_CONNECTOR = 'facebook-page'
/** At most this many keys are asked about one name: they are keys of the same Meta app, and would be told the same. */
const MOST_ASKED = 3
const NO_ASKER = 'no channel sends through the Facebook or Instagram API with a key that may ask Facebook for places.'

/** The name of the place a post on this channel is sent with now. Read at the moment of sending, so a change made after the approval counts (REQ-002). */
export function placeNameFor(core: Core, channel: Channel): string {
  return effectiveLocation({ channel: channel.settings.location, product: core.repos.product(channel.productId).location, app: core.settings.app().postLocation })
}

export class PostPlaces {
  constructor(private readonly core: Core) {}

  /**
   * The place of a send, with what is known of its Facebook place; null when no place applies: a reply, or a platform the application puts no place
   * on (DEC-003). Never asks Meta: `complete` does, for a send through an API.
   */
  forSend(channel: Channel, kind: 'post' | 'reply'): PostLocation | null {
    if (kind !== 'post' || !takesLocation(channel.platform)) return null
    const name = placeNameFor(this.core, channel)
    const known = this.known(name)
    return { name, facebookId: known?.facebookId ?? null, missing: known?.facebookId ? null : (known?.problem ?? null) }
  }

  /**
   * The place of a send through an API, with its Facebook id when one can be had: the one known, else Meta is asked once (unless it was asked about
   * this name less than a day ago). Never throws: a place without an id goes out as a post without a place, and `missing` says why (DEC-001).
   */
  async complete(location: PostLocation, channelId: string): Promise<PostLocation> {
    if (location.facebookId) return location
    try {
      const known = this.known(location.name)
      if (known?.facebookId) return { ...location, facebookId: known.facebookId, missing: null }
      if (known && this.core.clock.now().getTime() - Date.parse(known.checkedAt) < PLACE_RETRY_MS) return { ...location, missing: known.problem }
      const found = await this.ask(location.name, channelId)
      return { ...location, facebookId: found.facebookId, missing: found.facebookId ? null : found.problem }
    } catch (error) {
      // Keeping the answer failed (the settings could not be written): the send goes on, without the place.
      this.core.log.error('send', `The Facebook place of "${location.name}" could not be looked up: ${errorMessage(error)}`)
      return { ...location, missing: `the place could not be looked up (${errorMessage(error)}).` }
    }
  }

  /** Every place in use (Settings, each product's own, each channel's own) with what is known of its Facebook place, for the Settings card. */
  list(): PlaceStatus[] {
    const app = this.core.settings.app()
    const uses = new Map<string, { name: string; usedBy: string[] }>()
    const use = (name: string | null | undefined, by: string): void => {
      if (!name) return
      const key = placeKey(name)
      const entry = uses.get(key) ?? { name, usedBy: [] }
      if (!entry.usedBy.includes(by)) entry.usedBy.push(by)
      uses.set(key, entry)
    }
    use(app.postLocation, 'Settings')
    for (const product of this.core.repos.listProducts()) use(product.location, product.name)
    for (const channel of this.core.repos.listChannels()) {
      if (takesLocation(channel.platform)) use(channel.settings.location, channel.name || channel.target)
    }
    return [...uses.values()].map(({ name, usedBy }) => this.status(name, usedBy))
  }

  /** Asks Meta for the Facebook place of a name now (the owner's press in Settings), whatever was found before but a place the owner gave. */
  async find(name: string): Promise<PlaceStatus> {
    this.mustBeInUse(name)
    const known = this.known(name)
    if (known?.source !== 'owner') await this.ask(name, null)
    return this.status(name, this.usedBy(name))
  }

  /**
   * The Facebook place of a name from the address of its page the owner pasted (DEC-004): the id is read from the address, and is used for every post
   * with that place until the owner clears it. An empty address forgets it, and Meta may be asked again.
   */
  setLink(name: string, link: string): PlaceStatus {
    const key = placeKey(name)
    if (!key) throw new ApiError('invalid_input', 'Name the place first.')
    const places = { ...this.core.settings.app().postPlaces }
    if (link.trim() === '') {
      delete places[key]
    } else {
      this.mustBeInUse(name)
      const id = facebookPlaceId(link)
      if (!id) throw new ApiError('invalid_input', 'This address has no number of a Facebook page in it. Open the place on Facebook and copy an address that ends in its number (facebook.com/pages/…/108…), or paste the number itself.')
      places[key] = { name, facebookId: id, facebookName: null, source: 'owner', problem: null, checkedAt: this.core.clock.now().toISOString() }
    }
    this.core.settings.updateApp({ postPlaces: places })
    this.core.events.changed('settings')
    return this.status(name, this.usedBy(name))
  }

  /** Only a place that Settings, a product or a channel uses is looked up or given, so what is kept stays the list the owner sees. */
  private mustBeInUse(name: string): void {
    if (!this.list().some((p) => samePlace(p.name, name))) throw new ApiError('invalid_input', 'This place is not used by Settings, a product or a channel.')
  }

  private known(name: string): KnownPlace | null {
    return this.core.settings.app().postPlaces[placeKey(name)] ?? null
  }

  private usedBy(name: string): string[] {
    return this.list().find((p) => samePlace(p.name, name))?.usedBy ?? []
  }

  private status(name: string, usedBy: string[]): PlaceStatus {
    const known = this.known(name)
    return {
      name,
      usedBy,
      facebookId: known?.facebookId ?? null,
      facebookName: known?.facebookName ?? null,
      source: known?.source ?? null,
      problem: known?.facebookId ? null : (known?.problem ?? null),
      checkedAt: known?.checkedAt ?? null
    }
  }

  /**
   * Asks Meta through the connectors that can, and keeps the answer by the name. A key that may not search (an Instagram Login key, a Page without
   * the permission) says so, and the next one is asked; the first place found is the answer, else the first reason given. `channelId`: the sending
   * channel, asked first among those of its connector.
   */
  private async ask(name: string, channelId: string | null): Promise<KnownPlace> {
    const now = this.core.clock.now().toISOString()
    let answer: KnownPlace | null = null
    let problem: string | null = null
    for (const channel of this.askers(channelId).slice(0, MOST_ASKED)) {
      const said = await this.askThrough(channel, name)
      if (said === null) continue
      if ('id' in said) {
        answer = { name, facebookId: said.id, facebookName: said.name, source: 'search', problem: null, checkedAt: now }
        break
      }
      problem ??= said.problem
    }
    answer ??= { name, facebookId: null, facebookName: null, source: null, problem: problem ?? NO_ASKER, checkedAt: now }
    // A place the owner gave in the meantime is theirs: an answer of the search never replaces it.
    const given = this.known(name)
    if (given?.source === 'owner') return given
    this.core.settings.updateApp({ postPlaces: { ...this.core.settings.app().postPlaces, [placeKey(name)]: answer } })
    this.core.events.changed('settings')
    return answer
  }

  /** What Meta says of a name to the key of one channel: the place, or why there is none; null when this channel cannot ask. */
  private async askThrough(channel: Channel, name: string): Promise<{ id: string; name: string } | { problem: string } | null> {
    let pair
    try {
      pair = this.core.connectorContext(channel.id)
    } catch {
      return null
    }
    if (!pair.connector.findPlace) return null
    try {
      return await pair.connector.findPlace(pair.ctx, name)
    } catch (error) {
      return { problem: `Facebook could not be asked (${errorMessage(error)}).` }
    }
  }

  /** The active channels whose connector may ask Meta for a place: a Page's first (Pages Search is meant for its key), the sending channel first among its own. */
  private askers(channelId: string | null): Channel[] {
    const rank = (c: Channel): number => (c.id === channelId ? 0 : 1) + (c.connectorId === PAGE_CONNECTOR ? 0 : 2)
    return this.core.repos
      .listChannels()
      .filter((c) => c.status === 'active' && this.core.connectors.get(c.connectorId)?.findPlace !== undefined)
      .sort((a, b) => rank(a) - rank(b))
  }
}
