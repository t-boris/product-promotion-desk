// Validation and preview of product sources. The preview shows exactly what the AI would be allowed to see and what is
// left out with the reason (REQ-001), before anything is analyzed.

import { basename } from 'node:path'
import { ApiError } from '../../shared/api'
import type { SourcePreview } from '../../shared/api'
import type { SourceKind, SourceScope } from '../../shared/types'
import { normalizeScope, readScannedFile, resolveCodeFolder, scanCodeFolder, type ScanResult } from './code-scan'
import { assertReadableFile, classifyDocument, isImagePath, readDocumentText } from './documents'
import { normalizeHttpUrl } from './url-reader'

export const SOURCE_KINDS: SourceKind[] = ['url', 'text', 'document', 'image', 'code_folder']
export const MAX_TEXT_SOURCE_CHARS = 60_000

export interface ValidSource {
  kind: SourceKind
  ref: string
  label: string
  scope: SourceScope | null
}

export function isSourceKind(value: unknown): value is SourceKind {
  return typeof value === 'string' && (SOURCE_KINDS as string[]).includes(value)
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return url
  }
}

/** The name a source gets when the owner gives none: the host of an address, the file or folder name, "Description" for a text. */
export function defaultSourceLabel(kind: SourceKind, ref: string): string {
  if (kind === 'url') return hostLabel(ref)
  if (kind === 'text') return 'Description'
  return basename(ref)
}

/** Checks what the user gave for a source of this kind and returns it in the form it is stored in. */
function checkedRef(kind: SourceKind, raw: string): string {
  switch (kind) {
    case 'url':
      return normalizeHttpUrl(raw)
    case 'text':
      if (raw.length > MAX_TEXT_SOURCE_CHARS) throw new ApiError('invalid_input', `The text is too long (limit ${MAX_TEXT_SOURCE_CHARS} characters).`)
      return raw
    case 'document':
      assertReadableFile(raw)
      return raw
    case 'image':
      assertReadableFile(raw)
      if (!isImagePath(raw)) throw new ApiError('invalid_input', 'This file is not a recognized image type. Add it as a document instead.')
      return raw
    case 'code_folder':
      // An unreadable, missing or overly broad folder is refused here.
      resolveCodeFolder(raw)
      return raw
  }
}

/** Validates user input for a new source and returns its normalized form. Throws ApiError('invalid_input'). */
export function validateSource(input: { kind: unknown; ref: unknown; label?: unknown; scope?: SourceScope | null }): ValidSource {
  const { kind } = input
  if (!isSourceKind(kind)) throw new ApiError('invalid_input', `Unknown source type: ${String(kind)}`)
  if (typeof input.ref !== 'string' || !input.ref.trim()) throw new ApiError('invalid_input', 'The source is empty.')
  const customLabel = typeof input.label === 'string' ? input.label.trim().slice(0, 120) : ''
  const ref = checkedRef(kind, input.ref.trim())
  return { kind, ref, label: customLabel || defaultSourceLabel(kind, ref), scope: kind === 'code_folder' ? normalizeScope(input.scope) : null }
}

/** A file that is attached to the product and that the AI does not read. */
const materialPreview = (path: string, reason: string, summary: string): SourcePreview => ({ included: [], excluded: [{ path, reason }], summary })

function previewDocument(path: string): SourcePreview {
  if (classifyDocument(path) !== 'text') {
    return materialPreview(
      path,
      'attached as a material only; this file type is not analyzed',
      'This file will be attached to the product as a material. The AI will not read it.'
    )
  }
  const doc = readDocumentText(path)
  const note = doc?.redactions ? ` ${doc.redactions} secret-looking strings will be masked.` : ''
  return { included: [path], excluded: [], summary: `The AI will read this document.${note}` }
}

/** How many secret-looking strings will be masked in the files of a scan, and in how many of them. */
function countMasked(scan: ScanResult): { redactions: number; files: number } {
  let redactions = 0
  let files = 0
  for (const file of scan.included) {
    const text = readScannedFile(scan.root, file)
    if (text && text.redactions > 0) {
      redactions += text.redactions
      files++
    }
  }
  return { redactions, files }
}

function previewCodeFolder(folder: string, scope: SourceScope | null): SourcePreview {
  const scan = scanCodeFolder(folder, scope)
  const { redactions, files } = countMasked(scan)
  const parts = [
    `The AI will read ${scan.included.length} file${scan.included.length === 1 ? '' : 's'}; ${scan.excludedCount} item${scan.excludedCount === 1 ? ' is' : 's are'} left out.`,
    'Project code is only read, never run.'
  ]
  if (redactions > 0) parts.push(`${redactions} secret-looking string${redactions === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'} will be masked.`)
  if (scan.truncated) parts.push('The folder is very large, so only part of it was examined.')
  return { included: scan.included.map((f) => f.path), excluded: scan.excluded, summary: parts.join(' ') }
}

/** What the AI would see for this source. Reads files but never executes anything and never calls the network. */
export function previewSource(input: { kind: unknown; ref: unknown; scope?: SourceScope | null }): SourcePreview {
  const source = validateSource(input)
  switch (source.kind) {
    case 'url':
      return {
        included: [source.ref],
        excluded: [],
        summary: 'The AI will read this page and up to 4 related pages on the same site (pricing, about, features, FAQ). Nothing is sent to the site except ordinary page requests.'
      }
    case 'text':
      return { included: [`Text (${source.ref.length} characters)`], excluded: [], summary: 'The AI will read this text as part of the product description.' }
    case 'document':
      return previewDocument(source.ref)
    case 'image':
      return materialPreview(
        source.ref,
        'attached as a material only; images are not analyzed',
        'This image will be attached to the product as a material. The AI will not look at it.'
      )
    case 'code_folder':
      return previewCodeFolder(source.ref, source.scope)
  }
}
