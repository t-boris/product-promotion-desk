// The card of a post the core makes by itself (a post of a series on a picture channel, when the session has no picture and no video). A card is
// drawn only by a window: its canvas is the one drawing of the card (the post form's own, DEC-045), and the core has none. So the core asks: it
// sends the event `card` with what the card is made of, an open window draws it exactly as the post form does when a post is saved, stores the
// picture in the product's library and answers with `studio.cards.drawn`. The first answer is taken; with no window open nothing answers, and the
// request fails in words after a wait, so the row of the series says why and offers "Try again".

import { ApiError } from '../../shared/api'
import type { QuickCard } from '../../shared/quick-post'
import type { Attachment, Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'

/** How long a window is given to draw and store a card. */
export const CARD_WAIT_MS = 30_000

interface Waiting {
  productId: Id
  done: (picture: Attachment) => void
  failed: (error: Error) => void
}

export class CardRequests {
  private readonly waiting = new Map<string, Waiting>()

  constructor(
    private readonly core: Core,
    private readonly waitMs = CARD_WAIT_MS
  ) {}

  /** The card drawn and stored by a window, as the one picture of a post. */
  draw(productId: Id, card: QuickCard): Promise<Attachment> {
    const requestId = newId()
    return new Promise<Attachment>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(requestId)
        reject(new ApiError('card_not_drawn', 'The card of this post is drawn by the application’s window, and no window answered. Open the window and try again.'))
      }, this.waitMs)
      const settle = <T>(finish: (value: T) => void) => (value: T) => {
        clearTimeout(timer)
        this.waiting.delete(requestId)
        finish(value)
      }
      this.waiting.set(requestId, { productId, done: settle(resolve), failed: settle(reject) })
      this.core.events.emit({ type: 'card', requestId, productId, card })
    })
  }

  /** A window's answer. `taken` is false for a request that is over (another window answered first, or the wait ended). */
  drawn(args: { requestId: string; mediaId?: Id; error?: string }): { taken: boolean } {
    const request = typeof args?.requestId === 'string' ? this.waiting.get(args.requestId) : undefined
    if (!request) return { taken: false }
    if (typeof args.mediaId !== 'string' || args.mediaId === '') {
      // The window's own words say why (they are the words the post form shows when a card cannot be drawn).
      request.failed(new ApiError('card_not_drawn', typeof args.error === 'string' && args.error.trim() !== '' ? args.error.trim().slice(0, 300) : 'The card could not be drawn.'))
      return { taken: true }
    }
    // Only a picture of this product's library is a card of its post.
    const item = this.core.services.media?.store.get(args.mediaId)
    if (!item || item.productId !== request.productId || !item.mime.startsWith('image/')) {
      request.failed(new ApiError('card_not_drawn', 'The card could not be drawn: the picture the window stored is not in this product’s library.'))
      return { taken: true }
    }
    request.done({ name: item.name, path: item.path, mime: item.mime, sha256: item.sha256, mediaId: item.id })
    return { taken: true }
  }
}
