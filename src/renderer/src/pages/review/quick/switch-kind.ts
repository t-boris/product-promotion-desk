// What the new-post form does when the channels ticked change the kind of the post (owner, 2026-12-04: "when I change the channels I am going to
// publish to, it erases the text"). The form has two sets of fields, one for a picture post and one for an article, and shows the one the ticked
// channels make. Two things looked like an erased text: with the last channel unticked the form fell back to the article's (empty) fields, and a
// tick of a channel of the other kind showed that kind's fields, which had never been given the words. Now the form keeps its kind while nothing
// is ticked, and when the kind does change, the words and the picture or video go with it. Pure, so the rules are tested without the screen.

import type { PostType } from '../../../../../shared/quick-post'
import { isVideoMime } from '../../../../../shared/types'
import type { DraftForm } from '../DraftEditor'
import { kindOfChannels } from './kinds'
import { drawnCard, isCardPicture, withHeadline, withMaterial, type QuickForm } from './quick-form'

/** The kind of post the form shows after the ticks changed: the kind the ticked channels make, and the kind it had while nothing is ticked. */
export const kindAfter = (platforms: readonly string[], current: PostType): PostType => (platforms.length === 0 ? current : kindOfChannels(platforms))

/** The two sets of fields of the form, and what each was last given from the other (null: nothing yet). */
export interface FormPair {
  form: DraftForm
  quick: QuickForm
  /** The text each kind's fields held right after the words were last carried into them: while they still hold it, the owner has not changed them there. */
  given: { article: string | null; quick: string | null }
}

export const NOTHING_GIVEN: FormPair['given'] = { article: null, quick: null }

/** The one picture or video a picture post carries of the owner's own (never the card, which is drawn when the post is saved). */
const ownFileOf = (quick: QuickForm) => (quick.source === 'video' ? quick.video : quick.source === 'picture' ? quick.picture : null)

const hasWords = (text: string): boolean => text.trim() !== ''

/** The words of the other kind may go into a text that is empty, or that still holds what was carried into it before. */
const takesWords = (text: string, given: string | null): boolean => !hasWords(text) || text === given

/** The article's words, title and first file (a video before a picture) as a picture post. */
function articleToQuick(pair: FormPair): FormPair {
  const { form, quick, given } = pair
  if (!hasWords(form.text) && !hasWords(form.title) && form.attachments.length === 0) return pair
  let next = quick
  if (takesWords(quick.caption, given.quick) && hasWords(form.text)) next = { ...next, caption: form.text }
  // The card's headline follows the caption until it is set: an article's title is the better headline, when the card has none of its own.
  if (!next.card.headlineEdited && hasWords(form.title)) next = withHeadline(next, form.title.trim())
  const file = form.attachments.find((attachment) => isVideoMime(attachment.mime)) ?? form.attachments[0]
  if (file) next = withMaterial(next, file)
  return { form, quick: next, given: { ...given, quick: next.caption } }
}

/** The card's own headline (the owner's, or the AI's), or '' when there is none; a headline that only follows the caption is not one. */
const ownHeadline = (quick: QuickForm): string => (isCardPicture(quick) && quick.card.headlineEdited ? drawnCard(quick).headline : '')

/** The picture post's caption, own headline and own file as an article. */
function quickToArticle(pair: FormPair): FormPair {
  const { form, quick, given } = pair
  const file = ownFileOf(quick)
  if (!hasWords(quick.caption) && !file && !quick.card.headlineEdited) return pair
  let next = form
  if (takesWords(form.text, given.article) && hasWords(quick.caption)) next = { ...next, text: quick.caption }
  const headline = ownHeadline(quick)
  if (!hasWords(next.title) && hasWords(headline)) next = { ...next, title: headline }
  if (file && next.attachments.length === 0) next = { ...next, attachments: [file] }
  return { form: next, quick, given: { ...given, article: next.text } }
}

/**
 * The fields of the kind the form now shows (`to`), filled from the other kind's. The words are carried when the fields they go to are empty, or
 * still hold what was carried into them before (so the latest words follow the owner); words the owner changed there are never written over. A
 * picture or a video is carried only into fields that have none. An article's title becomes the card's headline, and the card's own headline the
 * article's title, each only where there is none.
 */
export const carried = (to: PostType, pair: FormPair): FormPair => (to === 'quick' ? articleToQuick(pair) : quickToArticle(pair))

/**
 * The form after the ticks changed: its kind (`kindAfter`), and, when the kind changed, the fields of the new kind filled from the old one's.
 * With the same kind nothing is touched: adding or removing a channel of the same kind never changes a word.
 */
export function afterTicks(platforms: readonly string[], current: PostType, pair: FormPair): { kind: PostType; pair: FormPair } {
  const kind = kindAfter(platforms, current)
  return { kind, pair: kind === current ? pair : carried(kind, pair) }
}
