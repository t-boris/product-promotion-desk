import { useState } from 'react'
import { IDEAS_COUNT_DEFAULT, type IdeasMade } from '../../../../shared/studio'
import { call, useAction } from '../../hooks'
import { repeatedNote, toggleSelected } from './studio-view'

/**
 * The two ways the AI makes ideas on the board: asked for with a wish and a count, or mixed from the ticked ones. After either answer the ideas it
 * gave are marked until the next answer, and `showAll` clears whatever narrowed the board, so they are not hidden by a chip or a search.
 */
export function useIdeaMaking(productId: string, showAll: () => void) {
  const [wish, setWish] = useState('')
  const [count, setCount] = useState(IDEAS_COUNT_DEFAULT)
  const [fresh, setFresh] = useState<readonly string[]>([])
  const [note, setNote] = useState<string | null>(null)
  /** The new ideas are shown at the top. */
  const showMade = (made: IdeasMade): void => {
    setFresh(made.ideas.map((idea) => idea.id))
    setNote(repeatedNote(made))
    showAll()
  }
  const [ask, asking] = useAction(async () => {
    setNote(null)
    showMade(
      await call('studio.ideas.suggest', {
        productId,
        wish: wish.trim() || undefined,
        count
      })
    )
    setWish('')
  })

  // Mixing: the ticked ideas, kept while the owner moves between the chips.
  const [selected, setSelected] = useState<string[]>([])
  const [mixWish, setMixWish] = useState('')
  const [mix, mixing] = useAction(async () => {
    setNote(null)
    showMade(
      await call('studio.ideas.mix', {
        productId,
        ideaIds: selected,
        wish: mixWish.trim() || undefined
      })
    )
    setSelected([])
    setMixWish('')
  })
  const toggle = (id: string): void => setSelected((ids) => toggleSelected(ids, id))
  const untick = (id: string): void => setSelected((ids) => ids.filter((other) => other !== id))

  return {
    wish, setWish, count, setCount, ask, asking,
    selected, toggle, untick, clearSelected: () => setSelected([]), mixWish, setMixWish, mix, mixing,
    fresh, note,
    /** The AI is working on ideas or on a mix. */
    busy: asking.busy || mixing.busy,
    error: asking.error ?? mixing.error
  }
}
export type IdeaMaking = ReturnType<typeof useIdeaMaking>
