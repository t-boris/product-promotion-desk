import { useEffect, useState, type FormEvent } from 'react'
import {
  awsS3PolicyJson,
  FILE_PLACE_GUIDES,
  NEON_STORAGE_NOTE,
  type FilePlaceGuideId
} from '../../../shared/file-place-guides'
import type { FilePlace, FilePlaceKind, FilePlaceState, S3FilePlace } from '../../../shared/types'
import { call, useAction } from '../hooks'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, Hint, More, SegmentedControl } from '../ui'
import { CopyButton } from './channels/CopyButton'

const EMPTY_S3 = { endpoint: '', region: '', bucket: '', accessKeyId: '' }

function isVercelPlace(place: FilePlace | null): place is Extract<FilePlace, { kind: 'vercel_blob' }> {
  return place !== null && place.kind === 'vercel_blob'
}

function asS3Form(place: FilePlace | null): typeof EMPTY_S3 {
  if (!place || isVercelPlace(place)) return EMPTY_S3
  const s3: S3FilePlace = place
  return { endpoint: s3.endpoint, region: s3.region, bucket: s3.bucket, accessKeyId: s3.accessKeyId }
}

/**
 * A place for files on a public address (DEC-081): Vercel Blob (one read-write token) OR any S3-compatible
 * bucket (Cloudflare R2, Amazon S3, Backblaze B2, etc.), for platforms whose API takes pictures and videos
 * only from a public HTTPS address (Instagram, Threads). Includes interactive step-by-step setup guides.
 */
export function FilePlaceCard({ state }: { state: FilePlaceState | undefined }) {
  const saved = state?.place ?? null
  const savedKind: FilePlaceKind = isVercelPlace(saved) ? 'vercel_blob' : 's3'
  const [mode, setMode] = useState<FilePlaceKind>(saved ? savedKind : 'vercel_blob')
  const [guideId, setGuideId] = useState<FilePlaceGuideId>(saved ? (savedKind === 'vercel_blob' ? 'vercel_blob' : 'cloudflare_r2') : 'vercel_blob')

  const [s3Form, setS3Form] = useState(EMPTY_S3)
  const [s3Secret, setS3Secret] = useState('')
  const [vercelLabel, setVercelLabel] = useState('')
  const [vercelToken, setVercelToken] = useState('')
  const [checked, setChecked] = useState<{ ok: boolean; detail: string } | null>(null)

  // Keep form aligned with saved settings whenever they change.
  const stamp = saved
    ? isVercelPlace(saved)
      ? `vb|${saved.storeId}|${saved.label ?? ''}`
      : `s3|${saved.endpoint}|${saved.region}|${saved.bucket}|${saved.accessKeyId}`
    : 'none'
  useEffect(() => {
    if (!saved) {
      setS3Form(EMPTY_S3)
      setVercelLabel('')
      return
    }
    if (isVercelPlace(saved)) {
      setMode('vercel_blob')
      setGuideId('vercel_blob')
      setVercelLabel(saved.label ?? '')
      setS3Form(EMPTY_S3)
    } else {
      setMode('s3')
      setS3Form(asS3Form(saved))
      setVercelLabel('')
    }
  }, [stamp])

  const [openGuideUrl, openingGuide] = useAction((url: string) => call('filePlace.openGuide', { url }))

  async function saveCurrent(): Promise<void> {
    if (mode === 'vercel_blob') {
      await call('filePlace.save', {
        kind: 'vercel_blob',
        ...(vercelLabel.trim() !== '' ? { label: vercelLabel.trim() } : {}),
        ...(vercelToken.trim() !== '' ? { secret: vercelToken } : {})
      })
      setVercelToken('')
    } else {
      await call('filePlace.save', {
        kind: 's3',
        ...s3Form,
        ...(s3Secret.trim() !== '' ? { secret: s3Secret } : {})
      })
      setS3Secret('')
    }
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

  const s3Filled =
    s3Form.endpoint.trim() !== '' &&
    s3Form.region.trim() !== '' &&
    s3Form.bucket.trim() !== '' &&
    s3Form.accessKeyId.trim() !== ''
  const s3HasSavedSecret = state?.hasSecret === true && saved !== null && !isVercelPlace(saved)
  const s3Changed =
    saved === null ||
    isVercelPlace(saved) ||
    (['endpoint', 'region', 'bucket', 'accessKeyId'] as const).some((k) => s3Form[k].trim() !== saved[k]) ||
    s3Secret.trim() !== ''
  const canSaveS3 = s3Filled && s3Changed && (s3HasSavedSecret || s3Secret.trim() !== '')

  const vercelHasSavedToken = state?.hasSecret === true && isVercelPlace(saved)
  const vercelChanged = !isVercelPlace(saved) || vercelLabel.trim() !== (saved.label ?? '') || vercelToken.trim() !== ''
  const canSaveVercel = vercelChanged && (vercelHasSavedToken || vercelToken.trim() !== '')

  const canSave = mode === 'vercel_blob' ? canSaveVercel : canSaveS3
  const ready = saved !== null && state?.hasSecret === true
  const canCheck = ready || canSave
  const busy = saving.busy || checking.busy || removing.busy || openingGuide.busy

  const s3Field = (name: keyof typeof EMPTY_S3) => ({
    className: 'input',
    value: s3Form[name],
    onChange: (e: { target: { value: string } }) => setS3Form({ ...s3Form, [name]: e.target.value }),
    autoComplete: 'off',
    spellCheck: false,
    disabled: busy,
    'data-testid': `file-place-${name}`
  })

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (canSave) void save()
  }

  const activeGuide = FILE_PLACE_GUIDES.find((g) => g.id === guideId) ?? FILE_PLACE_GUIDES[0]!
  const policyText = awsS3PolicyJson(s3Form.bucket)

  return (
    <Card title="A place for files">
      <p className="muted">
        Instagram and Threads take a picture or a video through their API only from an address on the internet. Connect a small storage store of your own (<strong>Vercel Blob</strong>, <strong>Cloudflare R2</strong>, <strong>Amazon S3</strong>, or any S3-compatible bucket): each file is uploaded for the minutes of a send and deleted right afterwards. Posts sent through a browser do not need this.
      </p>

      <More label="Step-by-step setup guides (Vercel Blob, Cloudflare R2, AWS S3, Backblaze)">
        <div className="stack" style={{ gap: 'var(--space-2)' }} data-testid="file-place-guides">
          <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
            <SegmentedControl<FilePlaceGuideId>
              label="Storage provider guide"
              name="file-place-guide"
              testIdPrefix="file-place-guide-"
              value={guideId}
              onChange={(next) => {
                setGuideId(next)
                const g = FILE_PLACE_GUIDES.find((item) => item.id === next)
                if (g && !ready) setMode(g.mode)
              }}
              options={[
                { value: 'vercel_blob', label: 'Vercel Blob' },
                { value: 'cloudflare_r2', label: 'Cloudflare R2' },
                { value: 'aws_s3', label: 'Amazon S3 (AWS)' },
                { value: 'backblaze_b2', label: 'Backblaze B2' }
              ]}
            />
          </div>

          <div
            className="stack"
            style={{
              gap: 'var(--space-2)',
              padding: 'var(--space-3)',
              background: 'var(--surface-2)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--line)'
            }}
            data-testid={`file-place-guide-panel-${activeGuide.id}`}
          >
            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
              <strong>{activeGuide.label}</strong>
              <Badge tone={activeGuide.id === 'vercel_blob' ? 'good' : 'neutral'}>{activeGuide.badge}</Badge>
            </div>
            <Hint>{activeGuide.summary}</Hint>
            <ol className="guide-steps" data-testid={`file-place-guide-steps-${activeGuide.id}`}>
              {activeGuide.steps.map((step, index) => (
                <li key={step.text}>
                  <span>{step.text}</span>
                  {step.url && (
                    <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                      <Button
                        variant="secondary"
                        onClick={() => void openGuideUrl(step.url!)}
                        disabled={busy}
                        data-testid={`file-place-guide-open-${activeGuide.id}-${index}`}
                      >
                        {step.link ?? 'Open page'}
                      </Button>
                      <CopyButton text={step.url} label="Copy link" testId={`file-place-guide-copy-${activeGuide.id}-${index}`} />
                    </div>
                  )}
                </li>
              ))}
            </ol>

            {activeGuide.showAwsPolicy && (
              <div className="stack" style={{ gap: 'var(--space-1)' }} data-testid="file-place-aws-policy">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                  <span className="small">
                    <strong>Minimal AWS IAM inline policy</strong> (put/get/delete inside <code>/ppd/*</code> only):
                  </span>
                  <CopyButton text={policyText} label="Copy IAM policy JSON" testId="file-place-aws-policy-copy" />
                </div>
                <pre
                  style={{
                    margin: 0,
                    padding: 'var(--space-2)',
                    background: 'var(--surface-1)',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--line)',
                    fontSize: 'var(--fs-small)',
                    overflowX: 'auto'
                  }}
                >
                  {policyText}
                </pre>
              </div>
            )}
          </div>

          <Hint data-testid="file-place-neon-note">{NEON_STORAGE_NOTE}</Hint>
        </div>
      </More>

      <p data-testid="file-place-state" className={ready ? undefined : 'muted'}>
        {ready ? (
          isVercelPlace(saved) ? (
            <>
              Saved: <strong>Vercel Blob</strong> store <strong>{saved.label ? `${saved.label} (${saved.storeId})` : saved.storeId}</strong>. The read-write token is in the keychain vault.
            </>
          ) : (
            <>
              Saved: bucket <strong>{saved.bucket}</strong> at {saved.endpoint.replace(/^https:\/\//, '')}. The secret access key is in the keychain vault.
            </>
          )
        ) : (
          'Not set up. A post with a picture or a video for an Instagram or Threads API account cannot be sent until it is.'
        )}
      </p>

      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
        <SegmentedControl<FilePlaceKind>
          label="Storage type"
          name="file-place-mode"
          testIdPrefix="file-place-mode-"
          value={mode}
          onChange={(next) => {
            setMode(next)
            setChecked(null)
            if (next === 'vercel_blob') setGuideId('vercel_blob')
            else if (guideId === 'vercel_blob') setGuideId('cloudflare_r2')
          }}
          options={[
            { value: 'vercel_blob', label: 'Vercel Blob (1 token)' },
            { value: 's3', label: 'S3 bucket (R2 / AWS / B2)' }
          ]}
        />
      </div>

      <form onSubmit={submit} className="add-form" data-testid="file-place-form">
        {mode === 'vercel_blob' ? (
          <>
            <Field
              label="BLOB_READ_WRITE_TOKEN"
              hint={
                vercelHasSavedToken
                  ? 'Saved encrypted in the macOS keychain vault and never shown. Leave empty to keep it; paste a new token to replace it.'
                  : 'Starts with vercel_blob_rw_... from Vercel Dashboard → Storage → your Public Blob store → .env.local. Stored encrypted in the macOS keychain only.'
              }
            >
              <input
                className="input"
                type="password"
                value={vercelToken}
                onChange={(e) => setVercelToken(e.target.value)}
                placeholder={vercelHasSavedToken ? 'Leave blank to keep saved token' : 'vercel_blob_rw_...'}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                data-testid="file-place-vercel-token"
              />
            </Field>
            <Field label="Store name (optional)" hint="A short reminder label for your own reference, for example ppd-media.">
              <input
                className="input"
                value={vercelLabel}
                onChange={(e) => setVercelLabel(e.target.value)}
                placeholder="ppd-media"
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                data-testid="file-place-vercel-label"
              />
            </Field>
          </>
        ) : (
          <>
            <Field label="Address of the store" hint="The S3 address (endpoint) with nothing after its name — e.g. https://<account-id>.r2.cloudflarestorage.com or https://s3.us-east-1.amazonaws.com.">
              <input {...s3Field('endpoint')} placeholder="https://s3.eu-central-1.amazonaws.com" />
            </Field>
            <Field label="Region" hint="For Cloudflare R2 it is auto; for AWS S3 it matches your bucket region (e.g. us-east-1 or eu-central-1).">
              <input {...s3Field('region')} placeholder="auto" />
            </Field>
            <Field label="Bucket">
              <input {...s3Field('bucket')} placeholder="my-post-files" />
            </Field>
            <Field label="Access key id">
              <input {...s3Field('accessKeyId')} />
            </Field>
            <Field
              label="Secret access key"
              hint={
                s3HasSavedSecret
                  ? 'Saved in the keychain vault and never shown. Leave empty to keep it; type a new one to replace it.'
                  : 'Stored encrypted by the macOS keychain, only on this Mac, and never shown again.'
              }
            >
              <input
                className="input"
                type="password"
                value={s3Secret}
                onChange={(e) => setS3Secret(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                data-testid="file-place-secret"
              />
            </Field>
          </>
        )}

        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <Button type="submit" disabled={busy || !canSave} data-testid="file-place-save">
            {saving.busy ? 'Saving…' : 'Save the place'}
          </Button>
          {canCheck && (
            <Button variant="secondary" onClick={() => void check()} disabled={busy} data-testid="file-place-check">
              {checking.busy ? 'Checking…' : 'Check the place'}
            </Button>
          )}
          {saved !== null && (
            <ConfirmAction
              label="Remove"
              question="Removes the place and its saved key/token from this Mac. Your Vercel Blob store or S3 bucket is not touched."
              confirmLabel="Remove the place"
              onConfirm={() => remove()}
              testId="file-place-remove"
              confirmTestId="file-place-remove-confirm"
            />
          )}
          {mode === 'vercel_blob' && !vercelHasSavedToken && vercelToken.trim() === '' && (
            <Hint data-testid="file-place-save-reason">Paste your BLOB_READ_WRITE_TOKEN from Vercel Storage.</Hint>
          )}
          {mode === 's3' && !s3Filled && (
            <Hint data-testid="file-place-save-reason">Fill in the four fields and the secret access key.</Hint>
          )}
        </div>
      </form>

      {checked && (
        <div
          className={checked.ok ? 'note good' : 'error-note'}
          role={checked.ok ? undefined : 'alert'}
          data-testid="file-place-checked"
        >
          {checked.ok ? `It works. ${checked.detail}` : checked.detail}
        </div>
      )}
      <ErrorNote error={saving.error ?? checking.error ?? removing.error ?? openingGuide.error} />
    </Card>
  )
}
