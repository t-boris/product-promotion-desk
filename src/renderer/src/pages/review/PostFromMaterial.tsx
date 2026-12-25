import { useId, useState, type Dispatch, type SetStateAction } from 'react'
import type { Id, PostLength } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import type { Blocked } from '../../assist/block'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { FileLoader } from '../../FileLoader'
import { Button, ErrorNote, Hint, SegmentedControl } from '../../ui'
import type { DraftForm } from './DraftEditor'
import { FoundSources } from './FoundSources'
import { LENGTHS, lengthNote, MAX_BRIEF, writeReason } from './material-post'
import { MaterialList } from './MaterialList'
import { postUndoable, showPostHelper } from './post-draft'
import { useMaterial, type Material } from './use-material'
import { postOf, useMaterialWriter, type MaterialWriter } from './use-material-writer'
import '../../assist/assist.css'
import './material-post.css'

/**
 * "Make it from your material" for a new publication: the owner gives files or a folder (documents, pictures, videos), says in their own words what the post should be like and how
 * long, and the AI writes the title and the text from what the application read of the material, placing the pictures where they belong. The post goes into the form, never into
 * storage: the owner reads it, changes it and saves it like any other. "Undo" empties the form again while the owner has not typed over it. Like the other helper, it is offered while
 * the form is empty (or holds only what the AI wrote), so it never writes over the owner's own words. The AI control is never the filled button (V-10).
 */
export function PostFromMaterial({ productId, channelId, form, onChange }: { productId: Id; channelId: Id; form: DraftForm; onChange: Dispatch<SetStateAction<DraftForm>> }) {
  const [open, setOpen] = useState(false)
  const [brief, setBrief] = useState('')
  const [length, setLength] = useState<PostLength>('medium')
  const { blocked } = useAssistBlock({ productId, needsPassport: false })
  const material = useMaterial()
  const writer = useMaterialWriter({ channelId, form, onChange, wish: { material, brief, length } })

  // The owner has written something of their own: the helper steps aside (its button would write over it), but what it told them and what it found stay on the screen.
  if (!showPostHelper(postOf(form), writer.applied)) {
    return (
      <>
        <PostNotUsed why={writer.skipped} />
        <WriterNotes notes={writer.notes} />
        <FoundSources sources={writer.found} />
      </>
    )
  }
  if (!open) return <MaterialClosed onOpen={() => setOpen(true)} />

  // The post is on the screen: the panel steps back to the one line that says where it came from, "Undo", and what the owner should know. The files, the wish and the length stay
  // as they were for another try after "Undo".
  const written = postUndoable(postOf(form), writer.applied)
  return (
    <div className="field material" data-testid="post-material">
      <MaterialHead written={written} summary={material.preview?.summary} writer={writer} onClose={() => setOpen(false)} />
      {written ? (
        <>
          <WriterNotes notes={writer.notes} />
          <FoundSources sources={writer.found} />
        </>
      ) : (
        <>
          <MaterialChoice material={material} disabled={writer.busy} />
          <PostWish brief={brief} onBrief={setBrief} length={length} onLength={setLength} disabled={writer.busy} />
          <WriteThePost writer={writer} blocked={blocked} reason={writeReason({ files: material.files, brief, loading: material.loading, busy: false, blocked: blocked !== null })} channelId={channelId} />
        </>
      )}
    </div>
  )
}

/** The helper before it is opened: one button and what it does. */
function MaterialClosed({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="material-closed" data-testid="post-material-closed">
      <Button variant="secondary" icon="sparkles" onClick={onOpen} data-testid="post-material-open">
        Make it from my material
      </Button>
      <span className="hint">Give files or a folder: documents, pictures, videos. The AI writes the post from them the way you ask.</span>
    </div>
  )
}

/**
 * The first line of the panel: its name and "Close", or, once the post is written, where the post came from and "Undo". One component for both, so
 * the button that was pressed keeps the focus when "Undo" brings the form back.
 */
function MaterialHead({ written, summary, writer, onClose }: { written: boolean; summary: string | undefined; writer: MaterialWriter; onClose: () => void }) {
  if (written) {
    return (
      <div className="ai-undo" role="status" data-testid="post-material-undo-note">
        <span className="hint">
          The AI wrote this title and text from your material{summary === undefined ? '' : ` (${summary})`}. Check them before you save.
        </span>
        <Button variant="quiet" onClick={writer.undo} data-testid="post-material-undo">
          Undo
        </Button>
      </div>
    )
  }
  return (
    <div className="field-head">
      <span className="field-label">Make it from your material</span>
      <Button variant="quiet" onClick={onClose} disabled={writer.busy} data-testid="post-material-close">
        Close
      </Button>
    </div>
  )
}

/** The files and folders the post is made from. */
function MaterialChoice({ material, disabled }: { material: Material; disabled: boolean }) {
  return (
    <>
      <FileLoader
        purpose="material"
        label="Your files or folder"
        hint="Documents are read by the AI. Pictures can be placed in the post. Videos are only listed for now. Nothing is copied or changed until a picture goes into the post."
        onChoose={material.add}
        disabled={disabled}
        testId="post-material-loader"
      />
      {material.paths.length > 0 && <MaterialList material={material} disabled={disabled} />}
    </>
  )
}

/** What the owner wants the post to be: their own words, and how long. */
function PostWish({ brief, onBrief, length, onLength, disabled }: { brief: string; onBrief: (brief: string) => void; length: PostLength; onLength: (length: PostLength) => void; disabled: boolean }) {
  const id = useId()
  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-brief`}>
          What should the post be like?
        </label>
        <textarea
          id={`${id}-brief`}
          className="input"
          rows={4}
          value={brief}
          onChange={(e) => onBrief(e.target.value)}
          maxLength={MAX_BRIEF}
          disabled={disabled}
          placeholder="For example: a friendly story for people who are new to astrology, using the three best pictures, ending with a question."
          data-testid="post-material-brief"
        />
        <span className="hint">Say the angle, the readers, the tone, what to stress or leave out. The more you say, the closer the first try is.</span>
      </div>

      <div className="field">
        <span className="field-label">How long?</span>
        <SegmentedControl<PostLength> label="How long the post is" name={`${id}-length`} options={LENGTHS.map((l) => ({ value: l.value, label: l.label }))} value={length} onChange={onLength} disabled={disabled} testIdPrefix="post-material-length-" />
        <span className="hint">{lengthNote(length)}</span>
      </div>
    </>
  )
}

/** "Write the post", with why it is off, the AI at work, and what came of the last try. */
function WriteThePost({ writer, blocked, reason, channelId }: { writer: MaterialWriter; blocked: Blocked | null; reason: string | null; channelId: Id }) {
  return (
    <>
      <div className="material-actions">
        <Button variant="secondary" icon="sparkles" onClick={writer.write} disabled={blocked !== null || writer.busy || reason !== null} data-testid="post-material-write">
          {writer.busy ? 'Thinking…' : 'Write the post'}
        </Button>
        {reason && <span className="muted small">{reason}</span>}
      </div>
      {blocked && (
        <Hint tone="warn" data-testid="post-material-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      {writer.busy && <AiProgressPanel subject={channelId} />}
      <ErrorNote error={writer.error} />
      <PostNotUsed why={writer.skipped} />
    </>
  )
}

/** Why the post the AI wrote was not put into the form. */
function PostNotUsed({ why }: { why: MaterialWriter['skipped'] }) {
  if (!why) return null
  return (
    <p className="hint" role="status" data-testid="post-material-skipped">
      {why === 'channel' ? 'You changed the channel while the AI was working, so its post was not used. Ask again to get it.' : 'You typed while the AI was working, so its post was not used. Clear the title and the text, then ask again.'}
    </p>
  )
}

/** What the owner should know about the post the AI wrote. */
function WriterNotes({ notes }: { notes: readonly string[] }) {
  if (notes.length === 0) return null
  return (
    <ul className="material-notes" data-testid="post-material-notes">
      {notes.map((note) => (
        <li key={note} className="muted small">
          {note}
        </li>
      ))}
    </ul>
  )
}
