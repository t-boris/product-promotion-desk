// The conversation of the assistant's panel: what the owner says, what is being answered, and which message is in view.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { AssistantView } from '../../../shared/assistant'
import { call, useAction } from '../hooks'
import type { PageId } from '../route'
import type { MessageActions } from './Message'

/** A message of the owner still waits for its answer. */
const isAnswering = (view: AssistantView | undefined): boolean => view?.messages.some((message) => message.kind === 'text' && message.status === 'waiting') ?? false

/** What is new in the conversation counts as seen once the panel shows it. */
function useSeen(view: AssistantView | undefined, productId: string): void {
  useEffect(() => {
    if (view?.unseen) void call('assistant.seen', { productId }).catch(() => undefined)
  }, [view?.unseen, productId])
}

/** `studyId` is the study open on the screen: the assistant is told where the owner is. */
export function useConversation({ productId, page, studyId, view }: { productId: string; page: PageId; studyId: string | null; view: AssistantView | undefined }) {
  const [marked, setMarked] = useState<string | null>(null)
  const [text, setText] = useState('')

  const [send, sending] = useAction(async (words: string) => {
    await call('assistant.send', { productId, text: words, place: { screen: page, studyId } })
    return true
  })
  const [act, acting] = useAction((work: () => Promise<unknown>) => work())
  const answering = isAnswering(view)
  const busy = sending.busy || acting.busy
  useSeen(view, productId)

  const say = async (words: string, typed = false): Promise<void> => {
    if (!words.trim() || answering || busy) return
    setMarked(null)
    if (await send(words) && typed) setText('')
  }
  const actions: MessageActions = {
    busy: busy || answering,
    say: (words) => void say(words),
    run: (work) => void act(work)
  }
  return {
    marked,
    setMarked,
    text,
    setText,
    answering,
    busy,
    error: sending.error ?? acting.error,
    actions,
    sayTyped: () => void say(text, true),
    stop: () => void act(() => call('assistant.stop', { productId }))
  }
}

export type Conversation = ReturnType<typeof useConversation>

/** The newest message is shown when it comes; a message asked for from the memory is shown instead. */
export function useMessageInView(view: AssistantView | undefined, marked: string | null, remembering: boolean): RefObject<HTMLDivElement | null> {
  const log = useRef<HTMLDivElement>(null)
  const last = view?.messages.at(-1)
  const tail = `${last?.id}:${last?.status}:${view?.proposalState}`
  useLayoutEffect(() => {
    const box = log.current
    if (!box || remembering) return
    const source = marked ? box.querySelector(`[data-message="${marked}"]`) : null
    if (source) source.scrollIntoView({ block: 'center' })
    else {
      // A long message is read from its beginning.
      const newest = box.querySelector<HTMLElement>('[data-message]:last-of-type')
      box.scrollTop = newest && newest.offsetHeight > box.clientHeight ? newest.offsetTop - box.offsetTop : box.scrollHeight
    }
  }, [tail, marked, remembering])
  return log
}
