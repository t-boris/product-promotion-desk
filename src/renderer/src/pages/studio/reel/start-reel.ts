import type { ReelOrigin } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { reelHref } from '../../../route'

/**
 * Opens the page of a video for an idea, a session or a post: the one that was begun and not finished, so that nothing made is lost, or a new one.
 */
export async function openReel(productId: string, origin: { kind: ReelOrigin['kind']; originId: string; title: string }): Promise<void> {
  const begun = origin.kind === 'none' ? null : await call('reels.of', { kind: origin.kind, originId: origin.originId })
  const reel = begun && begun.video === null ? begun : await call('reels.create', { productId, origin })
  window.location.hash = reelHref(reel.id)
}
