// A new post left open while its video is made in the Studio. The form is not a draft yet (it may have no picture, which a draft needs), so it is kept
// here, in memory, under a key of its own: the video remembers the key, and the way back opens the same form. It lives as long as the window does.

import type { MediaSuggestion, PostOrigin } from '../../../../shared/studio'
import type { PostType } from '../../../../shared/quick-post'
import type { Id, IsoTime } from '../../../../shared/types'
import type { DraftForm } from './DraftEditor'
import type { QuickForm } from './quick/quick-form'
import type { FormPair } from './quick/switch-kind'

export interface KeptPost {
  key: string
  productId: Id
  /** The channel the form was opened on, the time it is planned for and what it is made from: what the screen gave it. */
  channelId: Id
  plannedAt: IsoTime | null
  origin: PostOrigin | null
  /** Everything the owner typed and chose. */
  form: DraftForm
  quick: QuickForm
  picked: Id[] | null
  lastKind: PostType
  given: FormPair['given']
  suggestion: MediaSuggestion | null
}

const posts = new Map<string, KeptPost>()

export const newPostKey = (): string => crypto.randomUUID()

/** Keeps the form as it is now; the newest one of a product is the one its Posts screen opens again. */
export function keepPost(post: KeptPost): void {
  posts.delete(post.key)
  posts.set(post.key, post)
}

/** The kept form of that key; without a key the newest one of the product. */
export function keptPost(productId: Id, key: string | null = null): KeptPost | null {
  const mine = [...posts.values()].filter((post) => post.productId === productId)
  return (key ? mine.find((post) => post.key === key) : mine.at(-1)) ?? null
}

/** The post was saved or given up: there is nothing to come back to. */
export function dropPost(key: string | null): void {
  if (key) posts.delete(key)
}
