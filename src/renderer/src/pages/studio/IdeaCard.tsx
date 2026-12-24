import { useId, useState } from 'react'
import { MAX_IDEA_DETAIL, MAX_IDEA_TITLE, type StudioIdea } from '../../../../shared/studio'
import { ideaTexts } from '../../../../shared/studio-translate'
import { Badge, Button, ConfirmAction, IconButton } from '../../ui'
import { IdeaPosts } from './IdeaPosts'
import { ScoreMeters } from './ScoreMeters'
import { StudioTranslate } from './StudioTranslate'
import { originOf, platformName } from './studio-view'

/**
 * One idea: what the post could be about, where the idea came from, how the AI scored it, and what the owner can do with it. The scores are small
 * meters; the one line of why behind each is shown when the meter is pointed at or focused. Clickbait is a warning when it is high and is never
 * drawn as good. "Translate" shows its words in another language under the original. Nothing on the card posts anything: "Make a post" opens the
 * post form for the idea, and "Develop" its workbench.
 */
export function IdeaCard({
  idea,
  fresh = false,
  selected,
  selectable,
  busy = false,
  knownPlatforms,
  makeHref,
  onMakeVideo,
  developHref,
  postHrefOf,
  startEditing = false,
  onSelect,
  onStar,
  onReject,
  onRestore,
  onRemove,
  onSave
}: {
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
}) {
  const id = useId()
  const [editing, setEditing] = useState(startEditing)
  const [title, setTitle] = useState(idea.title)
  const [detail, setDetail] = useState(idea.detail)
  const origin = originOf(idea)
  const rejected = idea.status === 'rejected'
  const starred = idea.status === 'starred'

  const edit = (): void => {
    setTitle(idea.title)
    setDetail(idea.detail)
    setEditing(true)
  }

  return (
    <article className={`card studio-idea${rejected ? ' rejected' : ''}${selected ? ' selected' : ''}`} aria-labelledby={`${id}-title`} data-testid={`idea-${idea.id}`} data-status={idea.status}>
      <div className="studio-idea-head">
        {!rejected && <input type="checkbox" checked={selected} disabled={!selectable || busy} onChange={onSelect} aria-label="Select for mixing" aria-describedby={`${id}-title`} data-testid={`idea-select-${idea.id}`} />}
        <h3 id={`${id}-title`} className="studio-idea-title" data-no-i18n>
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

      {editing ? (
        <form
          className="studio-idea-edit"
          onSubmit={(event) => {
            event.preventDefault()
            void onSave(title, detail).then((kept) => kept && setEditing(false))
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
            <Button onClick={() => setEditing(false)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        idea.detail && (
          <p className="studio-idea-detail" data-no-i18n>
            {idea.detail}
          </p>
        )
      )}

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

      <ScoreMeters scores={idea.scores} name={`idea-score`} id={idea.id} listTestId={`idea-scores-${idea.id}`} />

      {idea.platforms.length > 0 && (
        <div className="studio-idea-platforms" aria-label="Suits">
          {idea.platforms.map((platform) => (
            <Badge key={platform}>
              {/* A platform the application has no name for is shown by its key: data, not a word to translate. */}
              <span data-no-i18n={knownPlatforms.some((known) => known.platform === platform) ? undefined : true}>{platformName(platform, knownPlatforms)}</span>
            </Badge>
          ))}
        </div>
      )}

      <IdeaPosts idea={idea} postHrefOf={postHrefOf} />

      {!editing && <StudioTranslate kind="idea" id={idea.id} fields={ideaTexts(idea)} />}

      {!editing && (
        <div className="studio-idea-actions">
          {rejected ? (
            <>
              <Button onClick={onRestore} disabled={busy} data-testid={`idea-restore-${idea.id}`}>
                Bring back
              </Button>
              <ConfirmAction label="Delete" variant="quiet" question="Delete this idea for good?" confirmLabel="Delete" onConfirm={onRemove} disabled={busy} testId={`idea-remove-${idea.id}`} />
            </>
          ) : (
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
              <Button variant="quiet" onClick={edit} disabled={busy} data-testid={`idea-edit-${idea.id}`}>
                Edit
              </Button>
              <Button variant="quiet" onClick={onReject} disabled={busy} data-testid={`idea-reject-${idea.id}`}>
                Not for me
              </Button>
            </>
          )}
        </div>
      )}
    </article>
  )
}
