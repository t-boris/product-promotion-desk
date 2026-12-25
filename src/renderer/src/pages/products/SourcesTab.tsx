import { useState } from 'react'
import type { PassportView, Product, ProductSource } from '../../../../shared/types'
import type { SourcePreview } from '../../../../shared/api'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, ConfirmAction, EmptyState, ErrorNote, formatTime, Hint, More } from '../../ui'
import { AddSource, SOURCE_SAVED_TEXT, SourceForm } from './AddSource'
import { SOURCE_LABELS } from './labels'
import { describeScope } from './model'
import { isMirroredSource, isProse } from './source-view'
import { SourcePreviewPanel } from './SourcePreviewPanel'
import { ClampedText } from './ClampedText'

/** The kinds whose content is read from this computer: "What the AI sees" shows what is taken from them. */
const PREVIEWED_KINDS: readonly ProductSource['kind'][] = ['code_folder', 'document', 'image']

/** What the source is: its kind, its name, the text or the address, and when it was added. */
function SourceSummary({ source, mirrored }: { source: ProductSource; mirrored: boolean }) {
  const scope = describeScope(source.scope)
  return (
    <div className="source-main">
      <div className="row">
        <Badge tone="info">{SOURCE_LABELS[source.kind]}</Badge>
        {source.label && <strong>{source.label}</strong>}
        {mirrored && <Badge>From product details</Badge>}
      </div>
      {isProse(source) ? <ClampedText text={source.ref} lines={mirrored ? 2 : 3} /> : <div className="source-ref mono">{source.ref}</div>}
      <Hint>
        Added {formatTime(source.addedAt)}
        {scope ? ` · ${scope}` : ''}
        {mirrored ? ' · change it with Edit details above' : ''}
      </Hint>
    </div>
  )
}

/** The buttons of a source. One that mirrors the product details is changed there, so it has no "Edit" and no "Remove". */
function SourceActions({
  source,
  mirrored,
  looking,
  onLook,
  onEdit,
  onRemove
}: {
  source: ProductSource
  mirrored: boolean
  looking: boolean
  onLook: () => void
  onEdit: () => void
  onRemove: () => Promise<unknown>
}) {
  return (
    <div className="source-actions">
      {PREVIEWED_KINDS.includes(source.kind) && (
        <Button variant="ghost" onClick={onLook} disabled={looking} data-testid={`source-look-${source.id}`}>
          What the AI sees
        </Button>
      )}
      {!mirrored && (
        <Button variant="quiet" onClick={onEdit} data-testid={`source-edit-${source.id}`}>
          Edit
        </Button>
      )}
      {!mirrored && (
        <ConfirmAction
          label="Remove"
          variant="quiet"
          className="danger"
          question="Remove this source?"
          confirmLabel="Remove"
          busyLabel="Removing…"
          cancelLabel="Keep"
          onConfirm={onRemove}
          testId={`source-remove-${source.id}`}
          confirmTestId={`source-remove-confirm-${source.id}`}
        />
      )}
    </div>
  )
}

function SourceEditRow({ source, productId, onSaved, onCancel }: { source: ProductSource; productId: string; onSaved: () => void; onCancel: () => void }) {
  return (
    <div className="source-row editing" data-testid={`source-${source.id}`}>
      <div className="source-main">
        <SourceForm productId={productId} source={source} onSaved={onSaved} onCancel={onCancel} />
      </div>
    </div>
  )
}

interface SourceRowProps {
  source: ProductSource
  product: Product
  /** This row is the one open in "Edit": one at a time, so the edit form's test ids stay unique. */
  editing: boolean
  /** Opens this row in "Edit" (true) or closes it (false). */
  onEdit: (open: boolean) => void
}

function SourceRow({ source, product, editing, onEdit }: SourceRowProps) {
  const [preview, setPreview] = useState<SourcePreview | null>(null)
  // "Edit" opens the source in place, in the same form as "Add a source"; after a save the row says what it means (BUG-034).
  const [saved, setSaved] = useState(false)
  const [remove, removing] = useAction(() => call('sources.remove', { id: source.id }))
  const [look, looking] = useAction(async () => {
    setPreview(await call('sources.preview', { kind: source.kind, ref: source.ref, scope: source.scope }))
  })

  const openEdit = (): void => {
    setSaved(false)
    onEdit(true)
  }
  const closeSaved = (): void => {
    onEdit(false)
    setSaved(true)
  }

  if (editing) return <SourceEditRow source={source} productId={product.id} onSaved={closeSaved} onCancel={() => onEdit(false)} />

  const mirrored = isMirroredSource(source, product)
  return (
    <div className="stack" data-testid={`source-${source.id}`}>
      <div className="source-row">
        <SourceSummary source={source} mirrored={mirrored} />
        <SourceActions
          source={source}
          mirrored={mirrored}
          looking={looking.busy}
          onLook={() => void look()}
          onEdit={openEdit}
          onRemove={() => remove()}
        />
      </div>
      {saved && (
        <div className="note good" role="status" data-testid={`source-saved-${source.id}`}>
          {SOURCE_SAVED_TEXT}
        </div>
      )}
      <ErrorNote error={looking.error ?? removing.error} />
      {preview && <SourcePreviewPanel preview={preview} />}
    </div>
  )
}

/** Below this many sources the "Add a source" form comes first, so its action row is in view without scrolling (BUG-033). */
const FORM_FIRST_BELOW = 3

export function SourcesTab({ view }: { view: PassportView }) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const formFirst = view.sources.length < FORM_FIRST_BELOW
  // One keyed element in two places: React moves it when the order flips, so a half-typed source is not lost.
  const form = <AddSource key="add-source" productId={view.product.id} />
  return (
    <div className="stack" data-testid="sources-tab">
      {formFirst && form}
      <Card title="Sources">
        <Hint>The analysis reads only what is listed here.</Hint>
        <More label="What is read, and what never is">
          <Hint>Project code is read, never run. Secrets, environment files and dependencies are never sent to the AI engine.</Hint>
        </More>
        {view.sources.length === 0 ? (
          <EmptyState art="draft" title="No sources yet">Add a website, notes, a document or a project folder {formFirst ? 'above' : 'below'}.</EmptyState>
        ) : (
          <div className="rows source-list">
            {view.sources.map((source) => (
              <SourceRow
                key={source.id}
                source={source}
                product={view.product}
                editing={editingId === source.id}
                onEdit={(open) => setEditingId(open ? source.id : null)}
              />
            ))}
          </div>
        )}
      </Card>
      {!formFirst && form}
    </div>
  )
}
