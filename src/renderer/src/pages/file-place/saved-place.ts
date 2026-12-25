// The place for files as it is saved and as it is being filled in: what differs, and whether there is enough to save. Pure.

import type { FilePlace, FilePlaceKind, FilePlaceState, S3FilePlace, VercelBlobFilePlace } from '../../../../shared/types'

export type S3Form = Record<'endpoint' | 'region' | 'bucket' | 'accessKeyId', string>

export const EMPTY_S3: S3Form = { endpoint: '', region: '', bucket: '', accessKeyId: '' }

const S3_FIELDS = ['endpoint', 'region', 'bucket', 'accessKeyId'] as const

/** What the owner has typed for each kind of place; the secrets are only ever typed here, never read back. */
export interface PlaceDraft {
  mode: FilePlaceKind
  s3: S3Form
  s3Secret: string
  vercelLabel: string
  vercelToken: string
}

export function isVercelPlace(place: FilePlace | null): place is VercelBlobFilePlace {
  return place !== null && place.kind === 'vercel_blob'
}

export function asS3Form(place: S3FilePlace): S3Form {
  return { endpoint: place.endpoint, region: place.region, bucket: place.bucket, accessKeyId: place.accessKeyId }
}

/** Changes whenever the saved settings do. */
export function placeStamp(saved: FilePlace | null): string {
  if (!saved) return 'none'
  if (isVercelPlace(saved)) return `vb|${saved.storeId}|${saved.label ?? ''}`
  return `s3|${saved.endpoint}|${saved.region}|${saved.bucket}|${saved.accessKeyId}`
}

const typed = (text: string): boolean => text.trim() !== ''

export const isS3Filled = (form: S3Form): boolean => S3_FIELDS.every((field) => typed(form[field]))

function canSaveS3(draft: PlaceDraft, saved: FilePlace | null, hasSavedSecret: boolean): boolean {
  if (!isS3Filled(draft.s3)) return false
  if (typed(draft.s3Secret)) return true
  return hasSavedSecret && saved !== null && !isVercelPlace(saved) && S3_FIELDS.some((field) => draft.s3[field].trim() !== saved[field])
}

function canSaveVercel(draft: PlaceDraft, saved: FilePlace | null, hasSavedSecret: boolean): boolean {
  if (typed(draft.vercelToken)) return true
  return hasSavedSecret && isVercelPlace(saved) && draft.vercelLabel.trim() !== (saved.label ?? '')
}

/** Something changed, every needed field is filled, and there is a secret: a new one, or the one saved for the same kind of place. */
export function canSavePlace(draft: PlaceDraft, state: FilePlaceState | undefined): boolean {
  const saved = state?.place ?? null
  const hasSavedSecret = state?.hasSecret === true
  return draft.mode === 'vercel_blob' ? canSaveVercel(draft, saved, hasSavedSecret) : canSaveS3(draft, saved, hasSavedSecret)
}
