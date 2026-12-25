// What the parts of the post editor (DEC-030) share: the text box with its cursor, the pictures of the post, and how files come into it.

import { useLayoutEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { Attachment, MediaItem } from '../../../../shared/types'
import type { DraftForm } from './DraftEditor'
import { applyMark, insertPicture, withoutPicture, type Mark, type Selection } from './editor-marks'
import { addImageFiles, addVideoFiles } from './useMedia'

/** A part of the text, by its first character and the one after its last. */
interface Span {
  start: number
  end: number
}

/** What tells one picture of a post from another: its library id, or its file for a post written before the library. */
export const keyOf = (a: Attachment): string => a.mediaId ?? a.path

export const toAttachment = (item: MediaItem): Attachment => ({ name: item.name, path: item.path, mime: item.mime, sha256: item.sha256, mediaId: item.id })

const withoutExtension = (name: string): string => name.replace(/\.[A-Za-z0-9]+$/, '')

/** The alternative text of a picture in the text: what the owner said it shows, else its name without the extension. */
const altOf = (item: MediaItem): string => (item.description || withoutExtension(item.name)).slice(0, 80)

/** The cursor as it was read, kept inside a text that may have become shorter since. */
const within = (text: string, at: Span): Selection => ({ text, start: Math.min(at.start, text.length), end: Math.min(at.end, text.length) })

export interface PostEditorState {
  textRef: RefObject<HTMLTextAreaElement | null>
  mark: (mark: Mark) => void
  /** Puts a picture of the library into the post; `insert` also places it in the text, at the cursor. */
  attach: (item: MediaItem, insert: boolean) => void
  /** The same for several pictures at once, in order. */
  attachMany: (items: MediaItem[], insert: boolean, at?: Span) => void
  /** Something the owner did that could not be done, in words, under the pictures. */
  tell: (message: string) => void
  /** Puts the selection on these characters once the next change of the text is on the screen (the part the AI changed). */
  select: (range: Span) => void
  detach: (attachment: Attachment) => void
  insertAgain: (attachment: Attachment) => void
  /** `videos`: dropped videos, copied from where they are (never read into the window). `skipped`: files that came with them and are neither; the owner is told they were left out. */
  addFiles: (files: File[], origin: 'pasted' | 'dropped', skipped?: number, videos?: File[]) => Promise<void>
  adding: boolean
  notice: string | null
}

/** The post with the pictures added, each one only once; with `insert`, also placed in its text from the cursor on, each after the one before it. */
function withPictures(current: DraftForm, items: MediaItem[], insert: boolean, where: Span): { attachments: Attachment[]; text: string; cursor: Span } {
  let attachments = current.attachments
  let at = within(current.text, where)
  for (const item of items) {
    if (!attachments.some((a) => a.mediaId === item.id)) attachments = [...attachments, toAttachment(item)]
    if (!insert) continue
    const placed = insertPicture(at, item.id, altOf(item))
    at = { text: placed.text, start: placed.end, end: placed.end }
  }
  return { attachments, text: at.text, cursor: { start: at.start, end: at.end } }
}

/** The text box, where its cursor is, and the selection it takes once the next change of the text is on the screen (`after`). */
function useCursor(formText: string) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  const after = useRef<Span | null>(null)

  // A mark moves the selection to where it belongs once the text is on the screen.
  useLayoutEffect(() => {
    const box = textRef.current
    if (box && after.current) {
      box.setSelectionRange(after.current.start, after.current.end)
      box.focus()
      after.current = null
    }
  })

  const caret = (): Selection => {
    const box = textRef.current
    const text = box?.value ?? formText
    return { text, start: box?.selectionStart ?? text.length, end: box?.selectionEnd ?? text.length }
  }
  return { textRef, after, caret }
}

const leftOut = (count: number): string => `${count} file${count === 1 ? ' that is' : 's that are'} neither a picture nor a video ${count === 1 ? 'was' : 'were'} left out.`

/** Pasted and dropped files: they are stored in the library of the product, then put into the post at the cursor. */
function useFileAdding(productId: string, caret: () => Selection, attachMany: PostEditorState['attachMany']) {
  const [notice, setNotice] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const addFiles: PostEditorState['addFiles'] = async (files, origin, skipped = 0, videos = []) => {
    if (files.length + videos.length === 0) return
    // Where the cursor was when the pictures came, not where it is when they have been read and stored.
    const where = caret()
    setAdding(true)
    setNotice(null)
    try {
      const { items, refused } = await addImageFiles(productId, files, origin)
      const clips = videos.length > 0 ? await addVideoFiles(productId, videos) : { items: [], refused: [] }
      items.push(...clips.items)
      refused.push(...clips.refused)
      if (skipped > 0) refused.push(leftOut(skipped))
      // Each goes after the one before it, in the order they came.
      attachMany(items, true, where)
      if (refused.length > 0) setNotice(refused.join(' '))
    } finally {
      setAdding(false)
    }
  }
  return { notice, adding, addFiles, tell: (message: string) => setNotice(message) }
}

export function usePostEditor(form: DraftForm, onChange: Dispatch<SetStateAction<DraftForm>>, productId: string): PostEditorState {
  const { textRef, after, caret } = useCursor(form.text)
  const change = (patch: (current: DraftForm) => Partial<DraftForm>): void => onChange((current) => ({ ...current, ...patch(current), markup: 'markdown' }))

  /**
   * Puts pictures of the library into the post, and, with `insert`, into the text at the cursor, one after another: each goes after the one
   * before it, in the order given. All of it is one change of the form, so the cursor read from the text box is read once, not once per picture.
   */
  const attachMany = (items: MediaItem[], insert: boolean, at?: Span): void => {
    if (items.length === 0) return
    const where = at ?? caret()
    change((current) => {
      const { cursor, ...post } = withPictures(current, items, insert, where)
      if (insert) after.current = cursor
      return post
    })
  }
  const mark = (kind: Mark): void => {
    const next = applyMark(caret(), kind)
    after.current = { start: next.start, end: next.end }
    change(() => ({ text: next.text }))
  }
  const insertAgain = ({ mediaId, name }: Attachment): void => {
    if (!mediaId) return
    const where = caret()
    change((current) => {
      const placed = insertPicture(within(current.text, where), mediaId, withoutExtension(name))
      after.current = { start: placed.start, end: placed.end }
      return { text: placed.text }
    })
  }
  const files = useFileAdding(productId, caret, attachMany)

  return {
    textRef,
    ...files,
    mark,
    attach: (item, insert) => attachMany([item], insert),
    attachMany,
    select: (range) => {
      after.current = range
    },
    // A picture is told apart by its library id, or by its file for a post that was written before the library (two of those have no id).
    detach: (attachment) => change((current) => ({ attachments: current.attachments.filter((a) => keyOf(a) !== keyOf(attachment)), text: attachment.mediaId ? withoutPicture(current.text, attachment.mediaId) : current.text })),
    insertAgain
  }
}
