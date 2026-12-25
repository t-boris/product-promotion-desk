// The card as a small picture on the screen (REQ-003): drawn again whenever the card would look different, by the same function that draws the
// PNG that is saved. The page may show only data addresses, so the picture is one.

import { useMemo, useRef } from 'react'
import { cardAltText, slideAltText } from './preview-model'
import { cardDataUrl } from './card-canvas'
import { cardSignature, drawnCard, drawnSlides, isCardPicture, isCarousel, slideSignature, type DrawnSlide, type QuickForm } from './quick-form'
import type { LivePicture } from '../PostPreview'

/** How wide the small card is drawn: twice what the screen shows it at, so it stays sharp on a Retina display. */
const LIVE_WIDTH = 720

/** The card of the form as a picture, or null while the picture is the owner's own. */
export function useLiveCard(form: QuickForm): LivePicture | null {
  const card = drawnCard(form)
  const signature = cardSignature(card)
  const isCard = isCardPicture(form)
  const alt = cardAltText(form)
  return useMemo(() => {
    if (!isCard) return null
    try {
      return { url: cardDataUrl(card, LIVE_WIDTH), alt }
    } catch {
      // A window with no canvas draws nothing; the post can still be saved and the card is drawn when it is.
      return null
    }
    // The card is rebuilt from its signature: the same look is never drawn twice.
  }, [signature, isCard, alt])
}

/** How wide a slide is drawn for the screen: the strip shows it small and the preview at the card's width, so one drawing serves both. */
const LIVE_SLIDE_WIDTH = 540

/** One slide as a data address, or '' in a window with no canvas: it draws nothing there, and the slides are drawn when the post is saved. */
function slideUrl(slide: DrawnSlide): string {
  try {
    return cardDataUrl(slide, LIVE_SLIDE_WIDTH)
  } catch {
    return ''
  }
}

/**
 * The slides of the form's carousel as pictures, in order; empty while the post is not a carousel. A slide is drawn again only when it would look
 * different: typing in one slide leaves the pictures of the others as they are.
 */
export function useLiveSlides(form: QuickForm): LivePicture[] {
  const drawn = useRef(new Map<string, string>())
  const shown = isCarousel(form)
  const slides = shown ? drawnSlides(form) : []
  const signatures = slides.map(slideSignature)
  const key = signatures.join('\n')
  return useMemo(() => {
    const kept = new Map<string, string>()
    const pictures = slides.map((slide, index): LivePicture => {
      const signature = signatures[index]
      const url = drawn.current.get(signature) ?? kept.get(signature) ?? slideUrl(slide)
      kept.set(signature, url)
      return { url, alt: slideAltText(slide, index + 1, slides.length) }
    })
    drawn.current = kept
    return pictures
    // The pictures are rebuilt from the slides' signatures: the same look is never drawn twice.
  }, [key])
}
