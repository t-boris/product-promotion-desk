// Storing the card (REQ-003): the card is drawn at its full size and goes into the picture library like any picture (origin `card`), so the post
// holds an ordinary attachment and everything that sends, shows or approves pictures works on it as it is. The same bytes give the same library
// picture, so a save that was repeated stores nothing twice.

import type { QuickCard } from '../../../../../shared/quick-post'
import type { Attachment, Id } from '../../../../../shared/types'
import { call } from '../../../hooks'
import { toAttachment } from '../PostEditorParts'
import { renderCardPng } from './card-canvas'
import { cardFileName, drawnCard, drawnSlides, isCardPicture, isCarousel, slideFileName, type DrawnSlide, type QuickForm } from './quick-form'

/** Draws a card at its full size and stores it in the library of the product; the picture that came back is the one attachment of its post. */
export async function storeDrawnCard(productId: Id, card: QuickCard): Promise<Attachment> {
  const png = await renderCardPng(card, cardFileName(card.headline))
  const item = await call('media.add', { productId, name: png.name, base64: png.base64, origin: 'card', description: card.headline })
  return toAttachment(item)
}

/** Draws the card of the form and stores it. */
export const storeCard = (productId: Id, form: QuickForm): Promise<Attachment> => storeDrawnCard(productId, drawnCard(form))

/** Draws one slide at its full size and stores it; `number` is its place in the carousel, which its name carries. */
export async function storeDrawnSlide(productId: Id, slide: DrawnSlide, number: number): Promise<Attachment> {
  const png = await renderCardPng(slide, slideFileName(number, slide.headline))
  const item = await call('media.add', { productId, name: png.name, base64: png.base64, origin: 'card', description: [slide.headline, slide.text].filter((part) => part !== '').join(' — ') })
  return toAttachment(item)
}

/**
 * Draws every slide of the form's carousel and stores it, one after another, in the slides' order: the pictures that come back are the post's
 * pictures in that order. Each slide carries its number, so no two are the same picture and the library never folds two slides into one.
 */
export async function storeSlides(productId: Id, form: QuickForm, store: (productId: Id, slide: DrawnSlide, number: number) => Promise<Attachment> = storeDrawnSlide): Promise<Attachment[]> {
  const pictures: Attachment[] = []
  for (const [index, slide] of drawnSlides(form).entries()) pictures.push(await store(productId, slide, index + 1))
  return pictures
}

/** What a save draws first: the card, every slide of the carousel, or nothing (a picture or a video of the owner's own is in the library already). */
export async function storeDrawn(productId: Id, form: QuickForm): Promise<Attachment | Attachment[] | undefined> {
  if (isCarousel(form)) return storeSlides(productId, form)
  return isCardPicture(form) ? storeCard(productId, form) : undefined
}

/**
 * The core's request to draw the card of a post it made by itself (a post of a series; the event `card`): the window draws and stores it exactly
 * as a save of the post form does, and answers with the picture, or with why it could not. The answer of a request that is already over is ignored
 * by the core, so several open windows may all answer.
 */
export async function answerCardRequest(request: { requestId: string; productId: Id; card: QuickCard }, draw: (productId: Id, card: QuickCard) => Promise<Attachment> = storeDrawnCard): Promise<void> {
  try {
    const picture = await draw(request.productId, request.card)
    await call('studio.cards.drawn', { requestId: request.requestId, mediaId: picture.mediaId })
  } catch (error) {
    await call('studio.cards.drawn', { requestId: request.requestId, error: error instanceof Error ? error.message : String(error) }).catch(() => undefined)
  }
}
