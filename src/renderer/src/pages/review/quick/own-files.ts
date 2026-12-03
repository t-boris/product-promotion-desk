// What the two own-file slots of a quick post take: "Own picture" takes a picture, "Video" one video. The lists of the library, what a drop on the
// video slot takes and the words said about the rest are decided here, pure, so they are tested without the screen.

import { isVideoMime, type MediaItem } from '../../../../../shared/types'

/** The videos of the library the owner can use instead of the one chosen (that one is not offered again). */
export const libraryVideos = (items: readonly MediaItem[], chosenId: string | undefined): MediaItem[] => items.filter((item) => isVideoMime(item.mime) && item.id !== chosenId)

/** The pictures of the library the owner can use instead of the one chosen: the videos are offered under "Video", not under "Own picture". */
export const libraryPictures = (items: readonly MediaItem[], chosenId: string | undefined): MediaItem[] => items.filter((item) => !isVideoMime(item.mime) && item.id !== chosenId)

/** Why a file cannot be the video of a post (it is not one), or null when it can. Every way in (the dialog, a drop, the library) asks this. */
export const notAVideo = (item: Pick<MediaItem, 'name' | 'mime'>): string | null => (isVideoMime(item.mime) ? null : `${item.name} is not a video: only MP4, MOV, M4V and WebM videos can be chosen here.`)

/** Said when a drop held several videos and the first was added. */
export const ONLY_FIRST_VIDEO = 'A post has one video: only the first was added.'

/**
 * What a drop of `dropped` files, of which `videos` are videos, gives the video slot: the first video only (a post has one, and every video taken
 * is copied into the library, so the others are not), and one line for each thing left out. The lines are separate so each is said, and
 * translated, whole.
 */
export function videoDrop<T>(dropped: number, videos: readonly T[]): { take: T | null; notices: string[] } {
  if (videos.length === 0) return { take: null, notices: dropped > 0 ? ['Only MP4, MOV, M4V and WebM videos can be added here.'] : [] }
  const notices: string[] = []
  if (videos.length > 1) notices.push(ONLY_FIRST_VIDEO)
  const others = dropped - videos.length
  if (others > 0) notices.push(`${others} file${others === 1 ? ' that is' : 's that are'} not a video ${others === 1 ? 'was' : 'were'} left out.`)
  return { take: videos[0], notices }
}

/** What is said once the video of a drop was added (`added`) or refused (`refused`, the reasons): "only the first was added" only when it was. */
export const afterAdding = (added: boolean, refused: readonly string[], told: readonly string[]): string[] => [...refused, ...(added ? told : told.filter((line) => line !== ONLY_FIRST_VIDEO))]
