import { useEffect, useState } from 'react'
import type { FilePlaceGuideId } from '../../../../shared/file-place-guides'
import type { FilePlace, FilePlaceKind, FilePlaceState } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { EMPTY_S3, asS3Form, canSavePlace, isVercelPlace, placeStamp, type PlaceDraft, type S3Form } from './saved-place'

/** The guide shown first: the one of the kind of place that is saved. */
function openingGuide(saved: FilePlace | null): FilePlaceGuideId {
  return saved === null || isVercelPlace(saved) ? 'vercel_blob' : 'cloudflare_r2'
}

/** What is typed and chosen on the card, kept aligned with the saved settings whenever they change. */
function usePlaceFields(saved: FilePlace | null) {
  const [mode, setMode] = useState<FilePlaceKind>(saved === null || isVercelPlace(saved) ? 'vercel_blob' : 's3')
  const [guideId, setGuideId] = useState<FilePlaceGuideId>(openingGuide(saved))
  const [s3, setS3] = useState<S3Form>(EMPTY_S3)
  const [s3Secret, setS3Secret] = useState('')
  const [vercelLabel, setVercelLabel] = useState('')
  const [vercelToken, setVercelToken] = useState('')

  useEffect(() => {
    if (!saved) {
      setS3(EMPTY_S3)
      setVercelLabel('')
      return
    }
    if (isVercelPlace(saved)) {
      setMode('vercel_blob')
      setGuideId('vercel_blob')
      setVercelLabel(saved.label ?? '')
      setS3(EMPTY_S3)
    } else {
      setMode('s3')
      setS3(asS3Form(saved))
      setVercelLabel('')
    }
  }, [placeStamp(saved)])

  const draft: PlaceDraft = { mode, s3, s3Secret, vercelLabel, vercelToken }
  return { draft, guideId, setMode, setGuideId, setS3, setS3Secret, setVercelLabel, setVercelToken }
}

/** Saves what is typed for the chosen kind of place. An empty secret is not sent: the saved one stays. */
async function savePlace({ mode, s3, s3Secret, vercelLabel, vercelToken }: PlaceDraft): Promise<void> {
  if (mode === 'vercel_blob') {
    await call('filePlace.save', {
      kind: 'vercel_blob',
      ...(vercelLabel.trim() !== '' ? { label: vercelLabel.trim() } : {}),
      ...(vercelToken.trim() !== '' ? { secret: vercelToken } : {})
    })
    return
  }
  await call('filePlace.save', {
    kind: 's3',
    ...s3,
    ...(s3Secret.trim() !== '' ? { secret: s3Secret } : {})
  })
}

export type FilePlaceControl = ReturnType<typeof useFilePlace>

/** The place for files on the card: what is saved, what is being typed, and saving, checking and removing it. */
export function useFilePlace(state: FilePlaceState | undefined) {
  const saved = state?.place ?? null
  const fields = usePlaceFields(saved)
  const { draft, setS3Secret, setVercelToken } = fields
  const [checked, setChecked] = useState<{ ok: boolean; detail: string } | null>(null)
  const canSave = canSavePlace(draft, state)

  async function saveCurrent(): Promise<void> {
    await savePlace(draft)
    if (draft.mode === 'vercel_blob') setVercelToken('')
    else setS3Secret('')
  }
  const [save, saving] = useAction(async () => {
    await saveCurrent()
    setChecked(null)
  })
  const [check, checking] = useAction(async () => {
    if (canSave) await saveCurrent()
    setChecked(await call('filePlace.check', undefined))
  })
  const [remove, removing] = useAction(async () => {
    await call('filePlace.remove', undefined)
    setS3Secret('')
    setVercelToken('')
    setChecked(null)
  })

  const busy = saving.busy || checking.busy || removing.busy
  return { ...fields, saved, hasSecret: state?.hasSecret === true, checked, setChecked, canSave, save, saving, check, checking, remove, busy, error: saving.error ?? checking.error ?? removing.error }
}
