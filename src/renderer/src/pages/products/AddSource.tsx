import type { FilePurpose, Id, ProductSource, SourceKind } from '../../../../shared/types'
import { FileLoader } from '../../FileLoader'
import { Badge, Button, Card, ErrorNote, Field, Hint, SegmentedControl, useOpenForm } from '../../ui'
import { SOURCE_LABELS, SOURCE_PLACEHOLDERS } from './labels'
import { useTabMainVariant } from './LaunchPath'
import { SourcePreviewPanel } from './SourcePreviewPanel'
import { useSourceForm, type SourceFormState } from './use-source-form'

const KINDS: SourceKind[] = ['url', 'text', 'document', 'image', 'code_folder']

const KIND_HINTS: Record<SourceKind, string> = {
  url: 'The page and related pricing, about and terms pages of the same site are read.',
  text: 'Pasted notes, a price list or a description. Kept exactly as you type it.',
  document: 'A file on this computer. Text files are read; other files are kept as materials.',
  image: 'An image. Images are kept as materials and are not analyzed.',
  code_folder: 'The project folder. Files are only read, never run. Secrets, environment files and dependencies are always held back.'
}

/** What the file loader opens for a kind of source that is a file or a folder; a website or a text has no file. */
const FILE_LOADERS: Partial<Record<SourceKind, { purpose: FilePurpose; label: string }>> = {
  document: { purpose: 'source_document', label: 'File' },
  image: { purpose: 'source_image', label: 'Image' },
  code_folder: { purpose: 'source_folder', label: 'Folder' }
}

/** What "Edit" says once a source is saved: the passport was drafted from the old text, so it needs a new analysis (BUG-034). */
export const SOURCE_SAVED_TEXT = 'Saved. Run the analysis again to update the passport.'

interface SourceFormProps {
  productId: Id
  /** The source to correct; without one the form adds a new source. */
  source?: ProductSource
  /** Called after an edit is saved. */
  onSaved?: () => void
  /** Closes an edit without saving. */
  onCancel?: () => void
}

/** Names a control of the form for the tests. */
type TestIdOf = (name: string) => string

function SourceKindChoice({ form, editing }: { form: SourceFormState; editing: boolean }) {
  const { kind } = form.fields
  if (editing) {
    // The kind of a saved source stays what it is; only what it points at and its name change.
    return (
      <div className="row">
        <Badge tone="info">{SOURCE_LABELS[kind]}</Badge>
      </div>
    )
  }
  return (
    <SegmentedControl
      label="Kind of source"
      name="source-kind"
      value={kind}
      // What was typed or chosen for one kind means nothing for another: a file is not a folder, a folder is not an address.
      onChange={(next) => form.changeContent({ kind: next, ref: '' })}
      options={KINDS.map((k) => ({ value: k, label: SOURCE_LABELS[k] }))}
      testIdPrefix="source-kind-"
    />
  )
}

/** What the source points at: a file or a folder to choose, a text to paste, or an address to type. */
function SourceRefField({ form, tid }: { form: SourceFormState; tid: TestIdOf }) {
  const { kind, ref } = form.fields
  const loader = FILE_LOADERS[kind]
  if (loader) return <FileLoader purpose={loader.purpose} label={loader.label} value={ref} onChoose={([path]) => form.changeContent({ ref: path })} testId={tid('ref')} />
  return (
    <Field label={kind === 'text' ? 'Text' : 'Address'}>
      {kind === 'text' ? (
        <textarea className="input" value={ref} onChange={(e) => form.changeContent({ ref: e.target.value })} placeholder={SOURCE_PLACEHOLDERS.text} data-testid={tid('ref')} />
      ) : (
        <input className="input" value={ref} onChange={(e) => form.changeContent({ ref: e.target.value })} placeholder={SOURCE_PLACEHOLDERS.url} data-testid={tid('ref')} />
      )}
    </Field>
  )
}

/** Which parts of a project folder are read. */
function FolderScopeFields({ form, tid }: { form: SourceFormState; tid: TestIdOf }) {
  return (
    <div className="scope-grid">
      <Field label="Read only these paths" hint="One folder or file per line, relative to the project. Empty means the whole project.">
        <textarea className="input short" value={form.fields.include} onChange={(e) => form.changeContent({ include: e.target.value })} placeholder="src&#10;docs" data-testid={tid('scope-include')} />
      </Field>
      <Field label="Also hold back" hint="One path per line, on top of the built-in exclusions.">
        <textarea className="input short" value={form.fields.exclude} onChange={(e) => form.changeContent({ exclude: e.target.value })} placeholder="src/generated" data-testid={tid('scope-exclude')} />
      </Field>
    </div>
  )
}

type SubmitVariant = ReturnType<typeof useOpenForm>

function SaveEdit({ form, variant, onCancel }: { form: SourceFormState; variant: SubmitVariant; onCancel?: () => void }) {
  const { ready, save, saving } = form
  return (
    <>
      <Button variant={variant} onClick={() => void save()} disabled={!ready || saving.busy} data-testid="source-save">
        {saving.busy ? 'Saving…' : 'Save'}
      </Button>
      <Button variant="quiet" onClick={onCancel} disabled={saving.busy} data-testid="source-edit-cancel">
        Cancel
      </Button>
    </>
  )
}

function AddNew({ form, variant }: { form: SourceFormState; variant: SubmitVariant }) {
  const { ready, save, saving } = form
  return (
    <Button variant={variant} onClick={() => void save()} disabled={!ready || saving.busy} data-testid="source-add">
      {saving.busy ? 'Adding…' : 'Add source'}
    </Button>
  )
}

/**
 * The fields of a source, a preview of what the AI will see, and the action row. "Add a source" shows it empty; "Edit" on a
 * source row shows it filled with that source, in place (BUG-034). An edited source keeps its kind, its id and the date it was
 * added, so the statements that cite it keep their source.
 */
export function SourceForm({ productId, source, onSaved, onCancel }: SourceFormProps) {
  const editing = source !== undefined
  // An edit in place is an on-demand form: its Save is filled while it is the form opened last; the resting "Add source" steps back while one is open,
  // and once the product has a source it is a bezel for good: the path's next stage owns the filled button then (BUG-065).
  const saveVariant = useOpenForm(editing)
  const addVariant = useTabMainVariant('sources')
  // The add form and an open edit form are on the page together: their test ids differ, so a query finds the one it means.
  const tid: TestIdOf = (name) => (editing ? `source-edit-${name}` : `source-${name}`)
  const form = useSourceForm({ productId, source, onSaved })
  const { fields, preview, previewing } = form

  return (
    <div className="stack" data-testid={editing ? `source-edit-form-${source.id}` : undefined}>
      <SourceKindChoice form={form} editing={editing} />
      <Hint>{KIND_HINTS[fields.kind]}</Hint>
      <div className={fields.kind === 'text' ? 'stack' : 'source-fields'}>
        <SourceRefField form={form} tid={tid} />
        <Field label="Name (optional)">
          <input className="input" value={fields.label} onChange={(e) => form.setLabel(e.target.value)} data-testid={tid('label')} />
        </Field>
      </div>
      {fields.kind === 'code_folder' && <FolderScopeFields form={form} tid={tid} />}
      <ErrorNote error={form.saving.error ?? previewing.error} />
      {preview && <SourcePreviewPanel preview={preview} />}
      <div className="row source-add-actions">
        <Button onClick={() => void form.showPreview()} disabled={!form.ready || previewing.busy} data-testid={tid('preview-button')}>
          {previewing.busy ? 'Checking…' : 'Preview what the AI will see'}
        </Button>
        {editing ? <SaveEdit form={form} variant={saveVariant} onCancel={onCancel} /> : <AddNew form={form} variant={addVariant} />}
      </div>
    </div>
  )
}

export function AddSource({ productId }: { productId: Id }) {
  return (
    <Card title="Add a source">
      <SourceForm productId={productId} />
    </Card>
  )
}
