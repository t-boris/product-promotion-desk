import type { ReelListItem } from '../../../../../shared/reel'
import { call, useAction, useQuery } from '../../../hooks'
import { reelHref } from '../../../route'
import { Badge, ConfirmAction, ErrorNote } from '../../../ui'
import { useThumb } from '../../review/useMedia'
import { Icon } from '../../../icons'
import { Own } from './parts'
import { STAGE_NAME } from './reel-view'
import './reel.css'

function VideoThumb({ mediaId }: { mediaId: string | null }) {
  const url = useThumb(mediaId, 160)
  return <span className="reel-row-thumb">{url ? <img src={url} alt="" /> : <Icon name="video" />}</span>
}

function VideoRow({ item, busy, onRemove }: { item: ReelListItem; busy: boolean; onRemove: () => void }) {
  const made = item.video !== null
  const about = made
    ? `${Math.round((item.video?.seconds ?? 0) * 10) / 10} s · in the product's library`
    : item.visuals > 0
      ? `Stage: ${STAGE_NAME[item.stage]} · approved ${item.approved} of ${item.visuals}`
      : `Stage: ${STAGE_NAME[item.stage]}`
  return (
    <div className="reel-row" data-testid="reel-row">
      <VideoThumb mediaId={item.video?.mediaId ?? null} />
      <div className="reel-grow">
        <b translate="no">{item.title}</b>
        <div className="muted">
          <span>{about}</span>
          {!made && item.siteHost && (
            <>
              {' '}
              <span>· from the site</span> <Own>{item.siteHost}</Own>
            </>
          )}
        </div>
      </div>
      {item.busy ? <Badge tone="info">In progress</Badge> : made ? <Badge tone="good">Ready</Badge> : <Badge tone="warn">Unfinished</Badge>}
      <a className="btn" href={reelHref(item.id)} data-testid="reel-open">
        {made ? 'Open' : 'Continue'}
      </a>
      <ConfirmAction
        label="Delete"
        variant="quiet"
        question={made ? 'Delete the work on this video? The script, the visuals and the material of the site are deleted from this Mac. The finished video stays in the library.' : 'Delete this video? The script, the visuals and the material of the site are deleted from this Mac.'}
        confirmLabel="Delete the video"
        onConfirm={onRemove}
        disabled={busy}
        testId="reel-delete"
      />
    </div>
  )
}

export function VideosListView({ items, busy = false, error = null, onRemove }: { items: readonly ReelListItem[]; busy?: boolean; error?: string | null; onRemove: (id: string) => void }) {
  if (items.length === 0) return <ErrorNote error={error} />
  return (
    <section className="card" data-testid="reel-list">
      <div className="card-head">
        <h2>Videos</h2>
        <span className="muted">{items.length}</span>
      </div>
      <ErrorNote error={error} />
      <div className="rows">
        {items.map((item) => (
          <VideoRow key={item.id} item={item} busy={busy} onRemove={() => onRemove(item.id)} />
        ))}
      </div>
    </section>
  )
}

/** The videos of the product on the Studio's board: the unfinished ones go on from the stage they reached. */
export function VideosList({ productId }: { productId: string }) {
  const list = useQuery('reels.list', { productId }, ['reels'])
  const [remove, removing] = useAction((id: string) => call('reels.remove', { id }))
  return <VideosListView items={list.data ?? []} busy={removing.busy} error={removing.error ?? list.error} onRemove={(id) => void remove(id)} />
}
