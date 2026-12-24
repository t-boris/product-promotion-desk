import { useState } from 'react'
import type { ReelVisual } from '../../../../../shared/reel'
import { isVideoMime } from '../../../../../shared/types'
import { call, useAction, useQuery } from '../../../hooks'
import { Button, ErrorNote, SegmentedControl } from '../../../ui'
import { useThumb } from '../../review/useMedia'
import { useDesk } from './desk'
import { DraftField, Own } from './parts'

export function LibraryPicture({ mediaId, name, side }: { mediaId: string | null; name: string; side: number }) {
  const url = useThumb(mediaId, 160)
  return (
    <span className="reel-own" style={{ width: side, height: side }}>
      {url && <img src={url} alt={name} translate="no" />}
    </span>
  )
}

/** A visual made from the owner's picture: which one, whether a real person is in it (then their consent), and what the AI changes. */
export function OwnPicture({ visual }: { visual: ReelVisual }) {
  const { reel, act, save, busy } = useDesk()
  const library = useQuery('media.list', { productId: reel.productId }, ['media'])
  const status = useQuery('media.status', {}, [])
  const [open, setOpen] = useState(false)
  const pictures = (library.data ?? []).filter((item) => !isVideoMime(item.mime))
  const update = (patch: Omit<Parameters<typeof call<'reels.visuals.update'>>[1], 'id' | 'visualId'>) => call('reels.visuals.update', { id: reel.id, visualId: visual.id, ...patch })
  const [pick, picking] = useAction(async () => {
    const added = (await call('media.pick', { productId: reel.productId })).filter((item) => !isVideoMime(item.mime))
    if (added.length === 0) return
    await act(() => update({ mediaId: added[0].id }))
    setOpen(false)
  })
  const choosing = open || visual.mediaId === null
  const needsConsent = visual.person === 'yes' && !visual.consentAt
  return (
    <>
      {visual.mediaId && (
        <div className="reel-origin">
          <LibraryPicture mediaId={visual.mediaId} name={visual.mediaName} side={72} />
          <div className="reel-grow">
            <b translate="no">{visual.mediaName}</b>
            <div className="muted">From the product's library. The original file does not change.</div>
          </div>
          <Button onClick={() => setOpen((was) => !was)} aria-expanded={choosing}>
            Another picture…
          </Button>
        </div>
      )}
      {choosing && (
        <div className="stack">
          {pictures.length > 0 ? (
            <div className="reel-pick" data-testid="reel-library">
              {pictures.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === visual.mediaId ? 'on' : ''}
                  aria-pressed={item.id === visual.mediaId}
                  aria-label={item.name}
                  translate="no"
                  disabled={busy}
                  onClick={() => {
                    setOpen(false)
                    void act(() => update({ mediaId: item.id }))
                  }}
                >
                  <LibraryPicture mediaId={item.id} name={item.name} side={72} />
                </button>
              ))}
            </div>
          ) : (
            library.data && <p className="muted">There are no pictures in the product's library yet.</p>
          )}
          {status.data?.canPick !== false && (
            <div className="row">
              <Button disabled={busy || picking.busy} onClick={() => void pick()} data-testid="reel-pick">
                Choose a file…
              </Button>
            </div>
          )}
          <ErrorNote error={picking.error ?? library.error} />
        </div>
      )}
      {visual.mediaId && (
        <>
          <div className="field">
            <span className="field-label">Is there a real person in the picture?</span>
            <SegmentedControl
              label="Is there a real person in the picture?"
              name={`reel-person-${visual.id}`}
              options={[
                { value: 'no', label: 'No' },
                { value: 'yes', label: 'Yes' }
              ]}
              value={visual.person as 'no' | 'yes'}
              onChange={(person) => void act(() => update({ person }))}
              disabled={busy}
              testIdPrefix={`reel-person-`}
            />
            {visual.person === 'unknown' && <span className="hint bad">Without your answer the picture is not sent to any AI service.</span>}
          </div>
          {visual.person === 'yes' && (
            <div className="reel-tight">
              <label className="check reel-check">
                <input type="checkbox" checked={!needsConsent} disabled={busy} onChange={(event) => void act(() => update({ consent: event.target.checked }))} data-testid="reel-consent-person" />
                <span>It is me, or the person agreed to this video</span>
              </label>
              <span className={`hint${needsConsent ? ' bad' : ''}`}>{needsConsent ? 'Without the confirmation the photo is not sent to any AI service.' : 'The confirmation is kept with the photo for this video.'}</span>
            </div>
          )}
          <DraftField label="What to change" value={visual.change} hint="Left empty, the picture is used as it is." onSave={(change) => save(() => update({ change }))} />
        </>
      )}
    </>
  )
}

/** The owner's picture a visual was made from, beside what the AI made of it. */
export function MadeFrom({ visual }: { visual: ReelVisual }) {
  return (
    <div className="reel-origin">
      <LibraryPicture mediaId={visual.mediaId} name={visual.mediaName} side={48} />
      <span className="muted">
        <span>Made from</span> <Own>{visual.mediaName}</Own>. <span>The original did not change.</span> {visual.person === 'yes' && visual.consentAt && <span>The consent is confirmed.</span>}
      </span>
    </div>
  )
}
