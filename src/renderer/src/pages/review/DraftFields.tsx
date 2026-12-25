// The fields every draft has: the title and the text with the AI beside them, the link, and the images of a reply.

import type { ReactNode } from 'react'
import type { Attachment } from '../../../../shared/types'
import { AiTextField } from '../../assist/AiField'
import { FileLoader } from '../../FileLoader'
import { Badge, Button, Field } from '../../ui'
import type { DraftForm } from './draft-form'
import { fileName } from './labels'
import { PostTextBox, type PostEditorState } from './PostEditorParts'
import type { DraftHelp } from './useDraftEditor'

interface FormProps {
  form: DraftForm
  set: (patch: Partial<DraftForm>) => void
  disabled: boolean
}

interface HelpedProps extends FormProps {
  autoFocus: boolean
  /** Null for an editor without an AI control. */
  help: DraftHelp | null
}

// An answer is checked against the other field and the target it was asked for; if either moved on meanwhile, it is dropped (AiTextField).
const aroundOf = (help: DraftHelp, otherField: string): string => JSON.stringify([help.target, otherField])

export function DraftTitleField({ form, set, disabled, autoFocus, help }: HelpedProps) {
  const input = (id?: string): ReactNode => <input id={id} className="input" value={form.title} disabled={disabled} onChange={(e) => set({ title: e.target.value })} autoFocus={autoFocus} data-testid="draft-title" />
  if (!help) return <Field label="Title">{input()}</Field>
  return (
    <AiTextField key={`title-${help.draftKey}`} label="Title" value={form.title} onChange={(title) => set({ title })} ask={help.askFor('title')} blocked={help.blocked} disabled={disabled} around={aroundOf(help, form.text)} testId="draft-title-help">
      {input}
    </AiTextField>
  )
}

/** What the box of the post editor needs beside the text: `slot` is the bar that changes a selected part. */
export interface PostBox {
  editor: PostEditorState
  onSelection: (start: number, end: number) => void
  slot: ReactNode
}

interface TextProps extends HelpedProps {
  withTitle: boolean
  /** A post is written in the box of the post editor; null: the text is a plain field. */
  postBox: PostBox | null
}

export function DraftTextField({ form, set, disabled, autoFocus, help, withTitle, postBox }: TextProps) {
  const label = withTitle ? 'Text' : 'Reply'
  const onText = (text: string): void => set({ text })
  const box = (id?: string): ReactNode =>
    postBox ? (
      <PostTextBox id={id ?? 'draft-text-box'} value={form.text} onChange={onText} disabled={disabled} autoFocus={autoFocus} {...postBox} />
    ) : (
      <textarea id={id} className="input draft-text" value={form.text} disabled={disabled} onChange={(e) => onText(e.target.value)} autoFocus={autoFocus} data-testid="draft-text" rows={4} />
    )
  if (!help) return <Field label={label}>{box()}</Field>
  return (
    <AiTextField
      key={`text-${help.draftKey}`}
      label={label}
      value={form.text}
      onChange={onText}
      ask={help.askFor('text')}
      blocked={help.blocked}
      disabled={disabled}
      around={aroundOf(help, form.title)}
      progressSubject={withTitle ? help.target || undefined : undefined}
      onSettled={help.onTextSettled}
      testId="draft-text-help"
    >
      {box}
    </AiTextField>
  )
}

/** The chosen files as attachments, each one once and without those the draft already has. */
function newAttachments(paths: string[], attached: readonly Attachment[]): Attachment[] {
  const added = paths.map((path) => path.trim()).filter((path, index, all) => path !== '' && all.indexOf(path) === index && !attached.some((a) => a.path === path))
  return added.map((path) => ({ name: fileName(path), path, mime: '', sha256: '' }))
}

/** The link, and beside it, where the draft has no strip of pictures (`withImages`), the way to add an image. */
export function DraftLinkRow({ form, set, disabled, withImages }: FormProps & { withImages: boolean }) {
  const addAttachments = (paths: string[]): void => {
    const added = newAttachments(paths, form.attachments)
    if (added.length > 0) set({ attachments: [...form.attachments, ...added] })
  }
  return (
    <div className="form-row">
      <Field label="Link (optional)" hint="Links are checked against the product's own website.">
        <input className="input" value={form.link} disabled={disabled} onChange={(e) => set({ link: e.target.value })} placeholder="https://" data-testid="draft-link" />
      </Field>
      {!disabled && withImages && (
        <FileLoader purpose="pictures" label="Add an image" hint="PNG, JPEG, GIF or WebP, up to 10 MB. The file is checked when you save, and re-checked before sending." onChoose={addAttachments} testId="attachment" />
      )}
    </div>
  )
}

function DraftAttachment({ attachment: a, disabled, onRemove }: { attachment: Attachment; disabled: boolean; onRemove: () => void }) {
  return (
    <div className="draft-attachment">
      <Badge>{a.mime || 'image'}</Badge>
      <code>{a.name}</code>
      <span className="draft-attachment-path">{a.path}</span>
      {!disabled && (
        <Button variant="quiet" className="danger" onClick={onRemove}>
          Remove
        </Button>
      )}
    </div>
  )
}

/** The images of a draft that is not written in the post editor. */
export function DraftAttachments({ form, set, disabled }: FormProps) {
  if (form.attachments.length === 0) return null
  return (
    <div className="rows draft-attachments" data-testid="draft-attachments">
      {form.attachments.map((a) => (
        <DraftAttachment key={a.path} attachment={a} disabled={disabled} onRemove={() => set({ attachments: form.attachments.filter((x) => x.path !== a.path) })} />
      ))}
    </div>
  )
}
