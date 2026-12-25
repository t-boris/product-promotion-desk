// What the application already knows that the board offers as ideas with one press (studio.ideas.sources).

import { MAX_IDEA_DETAIL, MAX_IDEA_SOURCE_NOTE, MAX_IDEA_TITLE, ideaTitleKey, type IdeaSourceItem, type IdeaSourcesView } from '../../shared/studio'
import type { Id } from '../../shared/types'
import { plainText } from '../assist/kit'
import type { Core } from '../core'
import { audienceQuestionsOf, datesAheadOf, feedThemesOf, notesOf } from './material'

/** How many items of each kind the board offers as ideas with one press. */
const SOURCE_ITEMS = 20

/** The whole of what was said is kept beside a title that had to be cut. */
const detailOfCut = (title: string, whole: string): string => (title.endsWith('…') ? plainText(whole, MAX_IDEA_DETAIL) : '')

const fromFeed = (core: Core, productId: Id): IdeaSourceItem[] =>
  feedThemesOf(core, productId)
    .filter((theme) => theme.idea.trim() !== '')
    .map((theme) => ({
      kind: 'feed',
      key: `feed:${ideaTitleKey(theme.name)}`,
      title: plainText(theme.name, MAX_IDEA_TITLE),
      detail: plainText(theme.idea, MAX_IDEA_DETAIL),
      sourceNote: plainText(theme.name, MAX_IDEA_SOURCE_NOTE)
    }))

const fromWords = (core: Core, productId: Id): IdeaSourceItem[] =>
  audienceQuestionsOf(core, productId, SOURCE_ITEMS * 2).map((word) => {
    const title = plainText(word.text, MAX_IDEA_TITLE)
    return {
      kind: 'words',
      key: `words:${ideaTitleKey(word.text)}`,
      title,
      detail: detailOfCut(title, word.text),
      sourceNote: plainText(word.text, MAX_IDEA_SOURCE_NOTE)
    }
  })

const fromDates = (core: Core, productId: Id): IdeaSourceItem[] =>
  datesAheadOf(core, productId).map((date) => {
    // The day is part of the name: a full moon comes every month, and each one is its own occasion.
    const title = plainText(`${date.name}, ${date.day}`, MAX_IDEA_TITLE)
    return { kind: 'dates', key: `dates:${date.key}`, title, detail: '', sourceNote: title }
  })

const fromNotes = (core: Core, productId: Id): IdeaSourceItem[] =>
  notesOf(core, productId)
    .filter((note) => !note.used)
    .map((note) => {
      const title = plainText(note.text, MAX_IDEA_TITLE)
      return { kind: 'notes', key: `notes:${note.id}`, title, detail: detailOfCut(title, note.text), sourceNote: '' }
    })

/**
 * The themes of the Feed that carry an idea, the audience's questions and objections, the dates ahead, the owner's notes no post was written from.
 * An item whose title is among `taken` (the title keys of the ideas there are), or was offered already, is not offered.
 */
export function ideaSources(core: Core, productId: Id, taken: ReadonlySet<string>): IdeaSourcesView {
  const seen = new Set(taken)
  const items: IdeaSourceItem[] = []
  const counts = { feed: 0, words: 0, dates: 0, notes: 0 }
  for (const item of [...fromFeed(core, productId), ...fromWords(core, productId), ...fromDates(core, productId), ...fromNotes(core, productId)]) {
    const key = ideaTitleKey(item.title)
    if (item.title === '' || seen.has(key) || counts[item.kind] >= SOURCE_ITEMS) continue
    seen.add(key)
    counts[item.kind] += 1
    items.push(item)
  }
  return { counts, items }
}
