import { useState } from 'react'
import type { SourcePreview } from '../../../../shared/api'
import type { Id, ProductSource, SourceKind } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { scopeFromText } from './model'

interface SourceFields {
  kind: SourceKind
  /** The address, the path or the text itself. */
  ref: string
  label: string
  /** One path per line. */
  include: string
  exclude: string
}

const EMPTY_FIELDS: SourceFields = { kind: 'url', ref: '', label: '', include: '', exclude: '' }

const fieldsOf = (source: ProductSource): SourceFields => ({
  kind: source.kind,
  ref: source.ref,
  label: source.label,
  include: source.scope?.include.join('\n') ?? '',
  exclude: source.scope?.exclude.join('\n') ?? ''
})

/** What is typed in the form of a source, the preview of what the AI will see, and the two actions: preview and save. */
export function useSourceForm({ productId, source, onSaved }: { productId: Id; source?: ProductSource; onSaved?: () => void }) {
  const [fields, setFields] = useState<SourceFields>(() => (source ? fieldsOf(source) : EMPTY_FIELDS))
  const [preview, setPreview] = useState<SourcePreview | null>(null)

  const set = (patch: Partial<SourceFields>): void => setFields((current) => ({ ...current, ...patch }))
  /** A change of what the AI would read: the preview on screen no longer shows it. The name does not matter to the preview. */
  const changeContent = (patch: Partial<Omit<SourceFields, 'label'>>): void => {
    setPreview(null)
    set(patch)
  }

  const { kind, label, include, exclude } = fields
  const ref = fields.ref.trim()
  const scope = kind === 'code_folder' ? scopeFromText(include, exclude) : null
  const [save, saving] = useAction(async () => {
    const input = { ref, label: label.trim() || undefined, scope }
    if (source) {
      await call('sources.update', { id: source.id, ...input })
      onSaved?.()
      return
    }
    await call('sources.add', { productId, kind, ...input })
    // Only the kind stays chosen for the next source.
    set({ ref: '', label: '', include: '', exclude: '' })
    setPreview(null)
  })
  const [showPreview, previewing] = useAction(async () => {
    setPreview(await call('sources.preview', { kind, ref, scope }))
  })

  return { fields, setLabel: (next: string) => set({ label: next }), changeContent, ready: ref !== '', preview, showPreview, previewing, save, saving }
}

export type SourceFormState = ReturnType<typeof useSourceForm>
