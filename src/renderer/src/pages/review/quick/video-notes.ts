// What each platform of a quick post does with its one video, said beside the video slot. Pure, so the lines are tested without the screen. The
// connectors are where it happens: Instagram's API publishes one video as a reel kept in the feed too (DEC-082), and its web form shares a video as a
// reel; a Facebook Page publishes a video post, or a Reel when the owner chooses it (DEC-088, DEC-092); Threads publishes a video post.

import { platformLabel } from '../../../../../shared/post-format'

const NOTES: Record<string, string> = {
  threads: 'Threads publishes it as a video post.'
}

/** Instagram's line follows the form chosen under the video (one Instagram channel through its API): a Reel, or a 24-hour Story. */
const instagramNote = (story: boolean): string => (story ? 'Instagram publishes the video as a 24-hour Story.' : 'Instagram publishes the video as a Reel, shown in the feed as well.')

/** Facebook's line says a Reel only as it is: offered below (`reelOffered`), or how to get the choice (one Page connected through its API). */
const facebookNote = (reelOffered: boolean): string =>
  reelOffered ? 'Facebook publishes it as a video post, or as a Reel if you choose it below.' : 'Facebook publishes it as a video post. A Reel can be chosen when the post goes to one Facebook Page connected through its API.'

/**
 * One line for each ticked platform, each once, in the order of the ticks. `reelOffered`: the choice of a Reel is shown for the one Facebook Page;
 * `story`: the one Instagram channel publishes the post as a Story.
 */
export function videoNotes(platforms: readonly string[], { reelOffered = false, story = false }: { reelOffered?: boolean; story?: boolean } = {}): string[] {
  return [...new Set(platforms)].map((platform) =>
    platform === 'facebook' ? facebookNote(reelOffered) : platform === 'instagram' ? instagramNote(story) : (NOTES[platform] ?? `${platformLabel(platform)} publishes it as a video post.`)
  )
}

/** Said once under the lines: the shape that fills the screen where short videos are watched. */
export const VIDEO_SHAPE_HINT = 'A vertical video (9:16) fills the screen in Reels and Stories.'
