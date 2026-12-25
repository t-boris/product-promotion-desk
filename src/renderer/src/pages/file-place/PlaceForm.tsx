import type { FormEvent } from 'react'
import { Button, ConfirmAction, Field, Hint } from '../../ui'
import { isS3Filled, isVercelPlace, type S3Form } from './saved-place'
import type { FilePlaceControl } from './useFilePlace'

function VercelFields({ place, busy }: { place: FilePlaceControl; busy: boolean }) {
  const hasSavedToken = savedSecretFor(place)
  return (
    <>
      <Field
        label="BLOB_READ_WRITE_TOKEN"
        hint={
          hasSavedToken
            ? 'Saved encrypted in the macOS keychain vault and never shown. Leave empty to keep it; paste a new token to replace it.'
            : 'Starts with vercel_blob_rw_... from Vercel Dashboard → Storage → your Public Blob store → .env.local. Stored encrypted in the macOS keychain only.'
        }
      >
        <input
          className="input"
          type="password"
          value={place.draft.vercelToken}
          onChange={(e) => place.setVercelToken(e.target.value)}
          placeholder={hasSavedToken ? 'Leave blank to keep saved token' : 'vercel_blob_rw_...'}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          data-testid="file-place-vercel-token"
        />
      </Field>
      <Field label="Store name (optional)" hint="A short reminder label for your own reference, for example ppd-media.">
        <input
          className="input"
          value={place.draft.vercelLabel}
          onChange={(e) => place.setVercelLabel(e.target.value)}
          placeholder="ppd-media"
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          data-testid="file-place-vercel-label"
        />
      </Field>
    </>
  )
}

function S3Fields({ place, busy }: { place: FilePlaceControl; busy: boolean }) {
  const { s3 } = place.draft
  const hasSavedSecret = savedSecretFor(place)
  const field = (name: keyof S3Form) => ({
    className: 'input',
    value: s3[name],
    onChange: (e: { target: { value: string } }) => place.setS3({ ...s3, [name]: e.target.value }),
    autoComplete: 'off',
    spellCheck: false,
    disabled: busy,
    'data-testid': `file-place-${name}`
  })
  return (
    <>
      <Field label="Address of the store" hint="The S3 address (endpoint) with nothing after its name — e.g. https://<account-id>.r2.cloudflarestorage.com or https://s3.us-east-1.amazonaws.com.">
        <input {...field('endpoint')} placeholder="https://s3.eu-central-1.amazonaws.com" />
      </Field>
      <Field label="Region" hint="For Cloudflare R2 it is auto; for AWS S3 it matches your bucket region (e.g. us-east-1 or eu-central-1).">
        <input {...field('region')} placeholder="auto" />
      </Field>
      <Field label="Bucket">
        <input {...field('bucket')} placeholder="my-post-files" />
      </Field>
      <Field label="Access key id">
        <input {...field('accessKeyId')} />
      </Field>
      <Field
        label="Secret access key"
        hint={
          hasSavedSecret
            ? 'Saved in the keychain vault and never shown. Leave empty to keep it; type a new one to replace it.'
            : 'Stored encrypted by the macOS keychain, only on this Mac, and never shown again.'
        }
      >
        <input
          className="input"
          type="password"
          value={place.draft.s3Secret}
          onChange={(e) => place.setS3Secret(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          data-testid="file-place-secret"
        />
      </Field>
    </>
  )
}

/** The place that is saved is of the kind being filled in, and its secret is in the vault: the secret may be left empty. */
function savedSecretFor({ saved, hasSecret, draft }: FilePlaceControl): boolean {
  return hasSecret && saved !== null && isVercelPlace(saved) === (draft.mode === 'vercel_blob')
}

/** What is still to be filled in before the place can be saved; null when that is not what stops it. */
function missingWords(place: FilePlaceControl): string | null {
  const { draft } = place
  if (draft.mode === 's3') return isS3Filled(draft.s3) ? null : 'Fill in the four fields and the secret access key.'
  return !savedSecretFor(place) && draft.vercelToken.trim() === '' ? 'Paste your BLOB_READ_WRITE_TOKEN from Vercel Storage.' : null
}

function PlaceButtons({ place, busy }: { place: FilePlaceControl; busy: boolean }) {
  const missing = missingWords(place)
  const canCheck = (place.saved !== null && place.hasSecret) || place.canSave
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      <Button type="submit" disabled={busy || !place.canSave} data-testid="file-place-save">
        {place.saving.busy ? 'Saving…' : 'Save the place'}
      </Button>
      {canCheck && (
        <Button variant="secondary" onClick={() => void place.check()} disabled={busy} data-testid="file-place-check">
          {place.checking.busy ? 'Checking…' : 'Check the place'}
        </Button>
      )}
      {place.saved !== null && (
        <ConfirmAction
          label="Remove"
          question="Removes the place and its saved key/token from this Mac. Your Vercel Blob store or S3 bucket is not touched."
          confirmLabel="Remove the place"
          onConfirm={() => place.remove()}
          testId="file-place-remove"
          confirmTestId="file-place-remove-confirm"
        />
      )}
      {missing && <Hint data-testid="file-place-save-reason">{missing}</Hint>}
    </div>
  )
}

/** What the chosen kind of place needs, with saving, checking and removing it. */
export function PlaceForm({ place, busy }: { place: FilePlaceControl; busy: boolean }) {
  function submit(event: FormEvent): void {
    event.preventDefault()
    if (place.canSave) void place.save()
  }
  return (
    <form onSubmit={submit} className="add-form" data-testid="file-place-form">
      {place.draft.mode === 'vercel_blob' ? <VercelFields place={place} busy={busy} /> : <S3Fields place={place} busy={busy} />}

      <PlaceButtons place={place} busy={busy} />
    </form>
  )
}
