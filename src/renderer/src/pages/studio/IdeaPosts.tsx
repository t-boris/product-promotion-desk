import type { StudioIdea } from '../../../../shared/studio'
import { formatTime } from '../../ui'
import { numberParts, resultParts, standingOf } from './series-view'
import { postsMadeLine } from './studio-view'

/**
 * The posts made from an idea: "N posts made" opens the list. Each line is one post on one channel: where it stands (draft, approved, scheduled,
 * sent), what its site shows under it once it was sent, and the way to it in Posts. Beside the count, one line of what the sent posts brought
 * together. Nothing here changes a post: the owner approves and sends in Posts.
 */
export function IdeaPosts({ idea, postHrefOf, defaultOpen = false }: { idea: Pick<StudioIdea, 'id' | 'posts' | 'results'>; postHrefOf: (opportunityId: string) => string; defaultOpen?: boolean }) {
  if (idea.posts.length === 0) return null
  return (
    <details className="studio-idea-posts small" open={defaultOpen} data-testid={`idea-posts-${idea.id}`}>
      <summary>
        <span>{postsMadeLine(idea.posts.length)}</span>
        {idea.results && (
          <span className="studio-idea-results muted" data-testid={`idea-results-${idea.id}`}>
            {resultParts(idea.results).map((part) => (
              <span key={part}>{part}</span>
            ))}
          </span>
        )}
      </summary>
      <ul className="studio-idea-post-list">
        {idea.posts.flatMap((post) =>
          post.versions.map((version) => {
            const standing = standingOf(version)
            const numbers = version.numbers ? numberParts(version.numbers) : []
            return (
              <li key={version.opportunityId} data-testid={`idea-post-row-${version.opportunityId}`}>
                <a href={postHrefOf(version.opportunityId)} data-no-i18n={post.title ? true : undefined} data-testid={`idea-post-${version.opportunityId}`}>
                  {post.title || 'Untitled post'}
                </a>
                {version.channel && (
                  <span className="muted" data-no-i18n>
                    {version.channel}
                  </span>
                )}
                {version.angle && (
                  <span className="muted">
                    <span>Angle:</span> <span data-no-i18n>{version.angle}</span>
                  </span>
                )}
                <span data-testid={`idea-post-state-${version.opportunityId}`}>
                  <span>{standing.label}</span>
                  {standing.at && (
                    <>
                      {' '}
                      <span data-no-i18n>{formatTime(standing.at)}</span>
                    </>
                  )}
                </span>
                {version.state === 'confirmed' && (
                  <span className="studio-idea-results muted" data-testid={`idea-post-numbers-${version.opportunityId}`}>
                    {numbers.length > 0 ? numbers.map((part) => <span key={part}>{part}</span>) : <span>No numbers yet</span>}
                  </span>
                )}
              </li>
            )
          })
        )}
      </ul>
    </details>
  )
}
