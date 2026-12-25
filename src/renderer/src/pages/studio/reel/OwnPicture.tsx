import { useState } from 'react'
import type { ReelVisual } from '../../../../../shared/reel'
import { isVideoMime, type MediaItem } from '../../../../../shared/types'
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

type VisualPatch = Omit<Parameters<typeof call<'reels.visuals.update'>>[1], 'id' | 'visualId'>

/** The way to change one visual of the video. */
function useVisualUpdate(visual: ReelVisual) {
  const { reel } = useDesk()
  return (patch: VisualPatch) => call('reels.visuals.update', { id: reel.id, visualId: visual.id, ...patch })
}

function LibraryButton({ item, chosen, disabled, onChoose }: { item: MediaItem; chosen: boolean; disabled: boolean; onChoose: () => void }) {
  return (
    <button type="button" className={chosen ? 'on' : ''} aria-pressed={chosen} aria-label={item.name} translate="no" disabled={disabled} onClick={onChoose}>
      <LibraryPicture mediaId={item.id} name={item.name} side={72} />
    </button>
  )
}

/** Which picture of the owner it is, with the way to another one. */
function ChosenPicture({ visual, choosing, onAnother }: { visual: ReelVisual; choosing: boolean; onAnother: () => void }) {
  return (
    <div className="reel-origin">
      <LibraryPicture mediaId={visual.mediaId} name={visual.mediaName} side={72} />
      <div className="reel-grow">
        <b translate="no">{visual.mediaName}</b>
        <div className="muted">From the product's library. The original file does not change.</div>
      </div>
      <Button onClick={onAnother} aria-expanded={choosing}>
        Another picture…
      </Button>
    </div>
  )
}

/** Whether a real person is in the picture, their consent, and what the AI changes in it. */
function PictureTerms({ visual }: { visual: ReelVisual }) {
  const { act, save, busy } = useDesk()
  const update = useVisualUpdate(visual)
  const needsConsent = visual.person === 'yes' && !visual.consentAt
  return (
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
  )
}

/** The pictures of the product's library and the two ways to take one: from the library, or a file. `onChosen` closes the choice. */
function usePictureChoice(visual: ReelVisual, onChosen: () => void) {
  const { reel, act, busy } = useDesk()
  const library = useQuery('media.list', { productId: reel.productId }, ['media'])
  const status = useQuery('media.status', {}, [])
  const update = useVisualUpdate(visual)
  const [pick, picking] = useAction(async () => {
    const added = (await call('media.pick', { productId: reel.productId })).filter((item) => !isVideoMime(item.mime))
    if (added.length === 0) return
    await act(() => update({ mediaId: added[0].id }))
    onChosen()
  })
  const choose = (item: MediaItem): void => {
    onChosen()
    void act(() => update({ mediaId: item.id }))
  }
  return {
    pictures: (library.data ?? []).filter((item) => !isVideoMime(item.mime)),
    loaded: library.data !== undefined,
    canPick: status.data?.canPick !== false,
    busy,
    picking: picking.busy,
    error: picking.error ?? library.error,
    choose,
    pick
  }
}

function PictureChoice({ choice, chosenId }: { choice: ReturnType<typeof usePictureChoice>; chosenId: string | null }) {
  const { pictures, busy } = choice
  return (
    <div className="stack">
      {pictures.length > 0 && (
        <div className="reel-pick" data-testid="reel-library">
          {pictures.map((item) => (
            <LibraryButton key={item.id} item={item} chosen={item.id === chosenId} disabled={busy} onChoose={() => choice.choose(item)} />
          ))}
        </div>
      )}
      {choice.loaded && pictures.length === 0 && <p className="muted">There are no pictures in the product's library yet.</p>}
      {choice.canPick && (
        <div className="row">
          <Button disabled={busy || choice.picking} onClick={() => void choice.pick()} data-testid="reel-pick">
            Choose a file…
          </Button>
        </div>
      )}
      <ErrorNote error={choice.error} />
    </div>
  )
}

/** A visual made from the owner's picture: which one, whether a real person is in it (then their consent), and what the AI changes. */
export function OwnPicture({ visual }: { visual: ReelVisual }) {
  const [open, setOpen] = useState(false)
  // Held here, not in the choice: a file that is being picked and its error outlive the closed choice.
  const choice = usePictureChoice(visual, () => setOpen(false))
  const choosing = open || visual.mediaId === null
  return (
    <>
      {visual.mediaId && <ChosenPicture visual={visual} choosing={choosing} onAnother={() => setOpen((was) => !was)} />}
      {choosing && <PictureChoice choice={choice} chosenId={visual.mediaId} />}
      {visual.mediaId && <PictureTerms visual={visual} />}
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
