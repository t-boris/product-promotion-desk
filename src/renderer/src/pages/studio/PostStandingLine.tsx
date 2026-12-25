import type { PostStanding } from '../../../../shared/studio-series'
import { formatTime } from '../../ui'
import { standingOf } from './series-view'

/** Where a post stands, in the words of the Posts screen, and the time those words are about. */
export function PostStandingLine({ standing, className, testId }: { standing: PostStanding; className?: string; testId: string }) {
  const { label, at } = standingOf(standing)
  return (
    <span className={className} data-testid={testId}>
      <span>{label}</span>
      {at && (
        <>
          {' '}
          <span data-no-i18n>{formatTime(at)}</span>
        </>
      )}
    </span>
  )
}
