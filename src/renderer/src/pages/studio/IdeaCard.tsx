import { useId, useState } from 'react'
import { MAX_IDEA_DETAIL, MAX_IDEA_TITLE, type StudioIdea } from '../../../../shared/studio'
import { ideaTexts } from '../../../../shared/studio-translate'
import { Badge, Button, ConfirmAction, IconButton } from '../../ui'
import { IdeaPosts } from './IdeaPosts'
import { PlatformName } from './PlatformName'
import { ScoreMeters } from './ScoreMeters'
import { StudioTranslate } from './StudioTranslate'
import { originOf } from './studio-view'

interface IdeaCardProps {
  idea: StudioIdea
  /** It came with the AI's last answer: marked "New" until the next one. */
  fresh?: boolean
  selected: boolean
  /** Its tick box can be pressed (five ideas at most go into one mix). */
  selectable: boolean
  /** Something is being saved for this idea: its buttons wait. */
  busy?: boolean
  knownPlatforms: readonly { platform: string; label: string }[]
  /** Where "Make a post" goes. */
  makeHref: string
  /** Opens the page of an AI video about the idea; without it the card offers none. */
  onMakeVideo?: () => void
  /** Where the idea's workbench is; without it the card offers none. */
  developHref?: string
  postHrefOf: (opportunityId: string) => string
  startEditing?: boolean
  onSelect: () => void
  onStar: () => void
  onReject: () => void
  onRestore: () => void
  onRemove: () => void
  /** Resolves true when the new words were kept, so the form closes. */
  onSave: (title: string, detail: string) => Promise<boolean>
}

/** The tick box, the title, "New" and the star. A rejected idea can be neither ticked nor starred. `titleId` names the card. */
function IdeaHead({ idea, titleId, fresh, selected, selectable, busy, onSelect, onStar }: Pick<IdeaCardProps, 'idea' | 'fresh' | 'selected' | 'selectable' | 'busy' | 'onSelect' | 'onStar'> & { titleId: string }) {
  const rejected = idea.status === 'rejected'
  const starred = idea.status === 'starred'
  return (
    <div className="studio-idea-head">
      {!rejected && <input type="checkbox" checked={selected} disabled={!selectable || busy} onChange={onSelect} aria-label="Select for mixing" aria-describedby={titleId} data-testid={`idea-select-${idea.id}`} />}
      <h3 id={titleId} className="studio-idea-title" data-no-i18n>
        {idea.title}
      </h3>
      {fresh && <Badge tone="info">New</Badge>}
      {!rejected && (
        <IconButton
          icon={starred ? 'starFilled' : 'star'}
          label={starred ? 'Remove the star' : 'Star'}
          aria-pressed={starred}
          className={starred ? 'studio-star on' : 'studio-star'}
          onClick={onStar}
          disabled={busy}
          data-testid={`idea-star-${idea.id}`}
        />
      )}
    </div>
  )
}

/** The words of the idea in correction. It opens with the words the idea has at that moment and closes once the new ones were kept. */
function IdeaEditForm({ idea, busy, onSave, onClose }: Pick<IdeaCardProps, 'idea' | 'busy' | 'onSave'> & { onClose: () => void }) {
  const [title, setTitle] = useState(idea.title)
  const [detail, setDetail] = useState(idea.detail)
  return (
    <form
      className="studio-idea-edit"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave(title, detail).then((kept) => kept && onClose())
      }}
    >
      <label className="field">
        <span className="field-label">Title</span>
        <input className="input" value={title} maxLength={MAX_IDEA_TITLE} onChange={(e) => setTitle(e.target.value)} disabled={busy} autoFocus data-testid={`idea-edit-title-${idea.id}`} />
      </label>
      <label className="field">
        <span className="field-label">What the post would say</span>
        <textarea className="input" value={detail} maxLength={MAX_IDEA_DETAIL} rows={4} onChange={(e) => setDetail(e.target.value)} disabled={busy} data-testid={`idea-edit-detail-${idea.id}`} />
      </label>
      <div className="studio-idea-actions">
        <Button type="submit" variant="secondary" disabled={busy || title.trim() === ''} data-testid={`idea-edit-save-${idea.id}`}>
          Save
        </Button>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

/** Where the idea came from: the ideas it was mixed from, or the note about its source. */
function IdeaOrigin({ idea }: { idea: StudioIdea }) {
  const origin = originOf(idea)
  return (
    <p className="studio-idea-origin muted small" data-testid={`idea-origin-${idea.id}`}>
      <span>{origin.label}</span>
      {origin.parents ? (
        <>
          {' · '}
          <span>from:</span>{' '}
          <span className="studio-idea-note" data-no-i18n>
            {origin.parents}
          </span>
        </>
      ) : (
        origin.note && (
          <>
            {' · '}
            <span className="studio-idea-note" data-no-i18n>
              {origin.note}
            </span>
          </>
        )
      )}
    </p>
  )
}

function IdeaPlatforms({ platforms, knownPlatforms }: { platforms: StudioIdea['platforms']; knownPlatforms: IdeaCardProps['knownPlatforms'] }) {
  if (platforms.length === 0) return null
  return (
    <div className="studio-idea-platforms" aria-label="Suits">
      {platforms.map((platform) => (
        <Badge key={platform}>
          <PlatformName platform={platform} knownPlatforms={knownPlatforms} />
        </Badge>
      ))}
    </div>
  )
}

/** What can be done with a rejected idea. */
function RejectedActions({ idea, busy, onRestore, onRemove }: Pick<IdeaCardProps, 'idea' | 'busy' | 'onRestore' | 'onRemove'>) {
  return (
    <>
      <Button onClick={onRestore} disabled={busy} data-testid={`idea-restore-${idea.id}`}>
        Bring back
      </Button>
      <ConfirmAction label="Delete" variant="quiet" question="Delete this idea for good?" confirmLabel="Delete" onConfirm={onRemove} disabled={busy} testId={`idea-remove-${idea.id}`} />
    </>
  )
}

/** What can be done with an idea that is not rejected. */
function LiveActions({ idea, busy, makeHref, onMakeVideo, developHref, onEdit, onReject }: Pick<IdeaCardProps, 'idea' | 'busy' | 'makeHref' | 'onMakeVideo' | 'developHref' | 'onReject'> & { onEdit: () => void }) {
  return (
    <>
      <a className="btn" href={makeHref} data-testid={`idea-make-${idea.id}`}>
        Make a post
      </a>
      {onMakeVideo && (
        <Button icon="video" onClick={onMakeVideo} disabled={busy} data-testid={`idea-video-${idea.id}`}>
          Make a video
        </Button>
      )}
      {developHref && (
        <a className="btn" href={developHref} data-testid={`idea-develop-${idea.id}`}>
          Develop
        </a>
      )}
      <Button variant="quiet" onClick={onEdit} disabled={busy} data-testid={`idea-edit-${idea.id}`}>
        Edit
      </Button>
      <Button variant="quiet" onClick={onReject} disabled={busy} data-testid={`idea-reject-${idea.id}`}>
        Not for me
      </Button>
    </>
  )
}

/**
 * One idea: what the post could be about, where the idea came from, how the AI scored it, and what the owner can do with it. The scores are small
 * meters; the one line of why behind each is shown when the meter is pointed at or focused. Clickbait is a warning when it is high and is never
 * drawn as good. "Translate" shows its words in another language under the original. Nothing on the card posts anything: "Make a post" opens the
 * post form for the idea, and "Develop" its workbench.
 */
export function IdeaCard({ idea, fresh, selected, selectable, busy = false, knownPlatforms, makeHref, onMakeVideo, developHref, postHrefOf, startEditing = false, onSelect, onStar, onReject, onRestore, onRemove, onSave }: IdeaCardProps) {
  const id = useId()
  const [editing, setEditing] = useState(startEditing)
  const rejected = idea.status === 'rejected'

  return (
    <article className={`card studio-idea${rejected ? ' rejected' : ''}${selected ? ' selected' : ''}`} aria-labelledby={`${id}-title`} data-testid={`idea-${idea.id}`} data-status={idea.status}>
      <IdeaHead idea={idea} titleId={`${id}-title`} fresh={fresh} selected={selected} selectable={selectable} busy={busy} onSelect={onSelect} onStar={onStar} />

      {editing ? (
        <IdeaEditForm idea={idea} busy={busy} onSave={onSave} onClose={() => setEditing(false)} />
      ) : (
        idea.detail && (
          <p className="studio-idea-detail" data-no-i18n>
            {idea.detail}
          </p>
        )
      )}

      <IdeaOrigin idea={idea} />

      <ScoreMeters scores={idea.scores} name={`idea-score`} id={idea.id} listTestId={`idea-scores-${idea.id}`} />

      <IdeaPlatforms platforms={idea.platforms} knownPlatforms={knownPlatforms} />

      <IdeaPosts idea={idea} postHrefOf={postHrefOf} />

      {!editing && <StudioTranslate kind="idea" id={idea.id} fields={ideaTexts(idea)} />}

      {!editing && (
        <div className="studio-idea-actions">
          {rejected ? (
            <RejectedActions idea={idea} busy={busy} onRestore={onRestore} onRemove={onRemove} />
          ) : (
            <LiveActions idea={idea} busy={busy} makeHref={makeHref} onMakeVideo={onMakeVideo} developHref={developHref} onEdit={() => setEditing(true)} onReject={onReject} />
          )}
        </div>
      )}
    </article>
  )
}
