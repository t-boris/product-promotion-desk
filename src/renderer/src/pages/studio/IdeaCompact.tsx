import type { StudioIdea } from '../../../../shared/studio'
import { postHref } from '../../route'
import { IconButton } from '../../ui'
import { IdeaPosts } from './IdeaPosts'
import { metersOf } from './studio-view'

/**
 * An idea in the narrow list beside the workbench: its title (which opens its workbench), the four scores as small numbers, and the star. The
 * rest of the card (the detail, the reasons, "Make a post", edit, reject) is one press away: "Show the whole idea" opens it in place.
 */
export function IdeaCompact({
  idea,
  open,
  href,
  busy = false,
  onStar,
  onExpand
}: {
  idea: StudioIdea
  /** Its workbench is the one shown. */ open: boolean
  /** Where its workbench is. */ href: string
  busy?: boolean
  onStar: () => void
  onExpand: () => void
}) {
  const meters = metersOf(idea.scores)
  const starred = idea.status === 'starred'
  const rejected = idea.status === 'rejected'
  return (
    <article className={`studio-compact${open ? ' open' : ''}${rejected ? ' rejected' : ''}`} data-testid={`idea-compact-${idea.id}`} data-status={idea.status}>
      <a className="studio-compact-title" href={href} aria-current={open ? 'true' : undefined} data-no-i18n data-testid={`idea-open-${idea.id}`}>
        {idea.title}
      </a>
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
      <IconButton icon="chevronDown" label="Show the whole idea" onClick={onExpand} data-testid={`idea-expand-${idea.id}`} />
      {meters.length > 0 && (
        <ul className="studio-compact-scores" aria-label="Scores">
          {meters.map((meter) => (
            <li key={meter.key} className={`tone-${meter.tone}`} title={meter.label}>
              <span className="studio-compact-score-name">{meter.label}</span> <span className="studio-compact-score-value">{meter.value}</span>
            </li>
          ))}
        </ul>
      )}
      <IdeaPosts idea={idea} postHrefOf={postHref} />
    </article>
  )
}
