// The post editor (DEC-030): a toolbar over the text, the pictures of the post, and the way to make a picture. Three parts that share the
// text box: `usePostEditor` holds what they share, `PostTextBox` is the toolbar and the text, `PostPictures` is the strip under it.

import { useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from '../../ui'
import { imageFilesOf, type Mark } from './editor-marks'
import { videoFilesOf } from './useMedia'
import type { PostEditorState } from './usePostEditor'

export { PostPictures } from './PostPictures'
export { keyOf, toAttachment, usePostEditor, type PostEditorState } from './usePostEditor'

const TOOLS: { mark: Mark; label: string; title: string }[] = [
  { mark: 'bold', label: 'B', title: 'Bold (⌘B)' },
  { mark: 'italic', label: 'I', title: 'Italic (⌘I)' },
  { mark: 'strike', label: 'S', title: 'Strikethrough' },
  { mark: 'sup', label: 'x²', title: 'Superscript' },
  { mark: 'heading', label: 'H', title: 'Heading' },
  { mark: 'bullets', label: '•', title: 'Bulleted list' },
  { mark: 'numbers', label: '1.', title: 'Numbered list' },
  { mark: 'quote', label: '❝', title: 'Quote' },
  { mark: 'spoiler', label: 'Spoiler', title: 'Spoiler: hidden until the reader presses it (Reddit)' },
  { mark: 'code', label: '</>', title: 'Code' },
  { mark: 'codeblock', label: '{ }', title: 'Code block' },
  { mark: 'table', label: 'Table', title: 'Table' },
  { mark: 'link', label: 'Link', title: 'Link (⌘K)' }
]

const KEYS: Record<string, Mark> = { b: 'bold', i: 'italic', k: 'link' }

/** The buttons that mark the selected text. */
function Toolbar({ disabled, onMark }: { disabled: boolean; onMark: (mark: Mark) => void }) {
  return (
    <div className="post-toolbar" role="toolbar" aria-label="Formatting">
      {TOOLS.map((tool) => (
        <Button key={tool.mark} variant="ghost" className={`post-tool post-tool-${tool.mark}`} title={tool.title} aria-label={tool.title} disabled={disabled} onClick={() => onMark(tool.mark)} data-testid={`mark-${tool.mark}`}>
          {tool.label}
        </Button>
      ))}
    </div>
  )
}

/** Whether something dragged over the text brings files with it (a picture, or a file of any other kind, which is refused in words when it is dropped). */
function carriesFiles(data: DataTransfer): boolean {
  const files = data.items ? Array.from(data.items).map((i) => i.getAsFile()).filter((f): f is File => f !== null) : data.files
  return imageFilesOf(files).length > 0 || Array.from(data.types).includes('Files')
}

/** What the text does with files: a pasted picture, and files dragged over it and dropped. `over`: something is held over the text now. */
function useFileDrops(editor: PostEditorState) {
  const [over, setOver] = useState(false)
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const images = imageFilesOf(event.clipboardData.files)
    if (images.length === 0) return
    // A copy from a spreadsheet or a notes app carries the words and a picture of them: the words are what was meant, so they are pasted.
    if (Array.from(event.clipboardData.types).includes('text/plain')) return
    event.preventDefault()
    void editor.addFiles(images, 'pasted')
  }
  const onDrop = (event: DragEvent<HTMLTextAreaElement>): void => {
    const images = imageFilesOf(event.dataTransfer.files)
    const videos = videoFilesOf(event.dataTransfer.files)
    setOver(false)
    // A file that is dropped and not taken would open in this window and lose the post that is being written: it is always taken, and refused in words.
    if (event.dataTransfer.files.length > 0) event.preventDefault()
    if (images.length + videos.length === 0) {
      if (event.dataTransfer.files.length > 0) editor.tell('Only PNG, JPEG, GIF and WebP pictures and MP4, MOV, M4V and WebM videos can be added to a post.')
      return
    }
    void editor.addFiles(images, 'dropped', event.dataTransfer.files.length - images.length - videos.length, videos)
  }
  const onDragOver = (event: DragEvent<HTMLTextAreaElement>): void => {
    if (!carriesFiles(event.dataTransfer)) return
    event.preventDefault()
    setOver(true)
  }
  return { over, onPaste, onDrop, onDragOver, onDragLeave: () => setOver(false) }
}

interface PostTextBoxProps {
  id: string
  value: string
  onChange: (text: string) => void
  disabled: boolean
  autoFocus: boolean
  editor: PostEditorState
  /** Told where the selection is (the same start and end when nothing is selected), so a part of the text can be changed by the AI. */
  onSelection?: (start: number, end: number) => void
  /** Something that belongs between the toolbar and the text (the bar that changes a selected part). */
  slot?: ReactNode
}

/** The toolbar and the text. A picture on the clipboard, or dropped on the text, goes into the post at the cursor. */
export function PostTextBox({ id, value, onChange, disabled, autoFocus, editor, onSelection, slot }: PostTextBoxProps) {
  const { over, ...drops } = useFileDrops(editor)
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    const mark = event.metaKey || event.ctrlKey ? KEYS[event.key.toLowerCase()] : undefined
    if (!mark || event.altKey) return
    event.preventDefault()
    editor.mark(mark)
  }
  return (
    <div className="post-box">
      <Toolbar disabled={disabled} onMark={editor.mark} />
      {slot}
      <textarea
        ref={editor.textRef}
        id={id}
        className={`input draft-text post-text${over ? ' over' : ''}`}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        rows={12}
        onChange={(e) => onChange(e.target.value)}
        {...drops}
        onKeyDown={onKeyDown}
        onSelect={(e) => onSelection?.(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
        data-testid="draft-text"
      />
    </div>
  )
}
