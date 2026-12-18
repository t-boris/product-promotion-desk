import type { SendAction } from '../../../../shared/types'
import { Badge } from '../../ui'

/**
 * The place of a published post (REQ-003, DEC-005): the place it went out with, or the mark "Not attached" and why. Nothing for a send no place applied to
 * (a reply, a platform that takes none), so those are never marked as missing one.
 */
export function LocationNote({ action }: { action: Pick<SendAction, 'location'> }) {
  const place = action.location
  if (!place) return null
  if (place.attached)
    return (
      <span data-testid="location-attached" translate="no">
        {place.place}
      </span>
    )
  // The place and the reason are elements of their own, so the reason is translated by itself and the place's name is never touched.
  return (
    <span data-testid="location-not-attached">
      <Badge tone="warn">Not attached</Badge> <span translate="no">{place.place}</span>
      {place.reason && (
        <>
          : <span>{place.reason}</span>
        </>
      )}
    </span>
  )
}
