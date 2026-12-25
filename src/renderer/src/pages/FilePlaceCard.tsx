import { FILE_PLACE_GUIDES, type FilePlaceGuideId } from '../../../shared/file-place-guides'
import type { FilePlace, FilePlaceKind, FilePlaceState } from '../../../shared/types'
import { call, useAction } from '../hooks'
import { Card, ErrorNote, SegmentedControl } from '../ui'
import { LegalPages } from './file-place/LegalPages'
import { PlaceForm } from './file-place/PlaceForm'
import { PlaceGuides } from './file-place/PlaceGuides'
import { isVercelPlace } from './file-place/saved-place'
import { useFilePlace, type FilePlaceControl } from './file-place/useFilePlace'
import { useLegalPages } from './file-place/useLegalPages'

/** Which place is saved; `place` is null until it has its secret too. */
function SavedPlaceLine({ place }: { place: FilePlace | null }) {
  return (
    <p data-testid="file-place-state" className={place ? undefined : 'muted'}>
      {savedPlaceWords(place)}
    </p>
  )
}

function savedPlaceWords(place: FilePlace | null) {
  if (!place) return 'Not set up. A post with a picture or a video for an Instagram or Threads API account cannot be sent until it is.'
  if (isVercelPlace(place)) {
    return (
      <>
        Saved: <strong>Vercel Blob</strong> store <strong>{place.label ? `${place.label} (${place.storeId})` : place.storeId}</strong>. The read-write token is in the keychain vault.
      </>
    )
  }
  return (
    <>
      Saved: bucket <strong>{place.bucket}</strong> at {place.endpoint.replace(/^https:\/\//, '')}. The secret access key is in the keychain vault.
    </>
  )
}

/** The kind of place to fill in; the guide above follows it. */
function StorageTypeChoice({ place }: { place: FilePlaceControl }) {
  const choose = (next: FilePlaceKind): void => {
    place.setMode(next)
    place.setChecked(null)
    if (next === 'vercel_blob') place.setGuideId('vercel_blob')
    else if (place.guideId === 'vercel_blob') place.setGuideId('cloudflare_r2')
  }
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
      <SegmentedControl<FilePlaceKind>
        label="Storage type"
        name="file-place-mode"
        testIdPrefix="file-place-mode-"
        value={place.draft.mode}
        onChange={choose}
        options={[
          { value: 'vercel_blob', label: 'Vercel Blob (1 token)' },
          { value: 's3', label: 'S3 bucket (R2 / AWS / B2)' }
        ]}
      />
    </div>
  )
}

function CheckResult({ checked }: { checked: { ok: boolean; detail: string } }) {
  return (
    <div className={checked.ok ? 'note good' : 'error-note'} role={checked.ok ? undefined : 'alert'} data-testid="file-place-checked">
      {checked.ok ? `It works. ${checked.detail}` : checked.detail}
    </div>
  )
}

/**
 * A place for files on a public address (DEC-081): Vercel Blob (one read-write token) OR any S3-compatible
 * bucket (Cloudflare R2, Amazon S3, Backblaze B2, etc.), for platforms whose API takes pictures and videos
 * only from a public HTTPS address (Instagram, Threads). Includes interactive step-by-step setup guides.
 */
export function FilePlaceCard({ state }: { state: FilePlaceState | undefined }) {
  const legal = useLegalPages(state?.legal ?? null)
  const place = useFilePlace(state)
  const [openGuideUrl, openingGuide] = useAction((url: string) => call('filePlace.openGuide', { url }))
  const openPage = (url: string): void => void openGuideUrl(url)
  const busy = place.busy || openingGuide.busy || legal.busy
  const ready = place.hasSecret ? place.saved : null

  const chooseGuide = (next: FilePlaceGuideId): void => {
    place.setGuideId(next)
    const guide = FILE_PLACE_GUIDES.find((item) => item.id === next)
    if (guide && !ready) place.setMode(guide.mode)
  }

  return (
    <Card title="A place for files">
      <p className="muted">
        Instagram and Threads take a picture or a video through their API only from an address on the internet. Connect a small storage store of your own (<strong>Vercel Blob</strong>, <strong>Cloudflare R2</strong>, <strong>Amazon S3</strong>, or any S3-compatible bucket): each file is uploaded for the minutes of a send and deleted right afterwards. Posts sent through a browser do not need this.
      </p>

      <PlaceGuides guideId={place.guideId} onChoose={chooseGuide} bucket={place.draft.s3.bucket} busy={busy} onOpen={openPage} />

      <SavedPlaceLine place={ready} />

      <StorageTypeChoice place={place} />

      <PlaceForm place={place} busy={busy} />

      {place.checked && <CheckResult checked={place.checked} />}
      <ErrorNote error={place.error ?? openingGuide.error} />

      <LegalPages legal={legal} vercelReady={isVercelPlace(ready)} busy={busy} onOpen={openPage} />
    </Card>
  )
}
