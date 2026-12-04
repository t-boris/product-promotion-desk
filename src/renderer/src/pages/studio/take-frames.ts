// The frames of a video for the AI to look at, taken in the window (the core has no decoder): the video is loaded as when it is played, an unseen
// player is moved to each moment, and each frame becomes a JPEG no larger than the AI needs.

import { FRAME_SIDE } from '../../../../shared/studio'
import { frameJpeg, loadSilentVideo, seekTo } from '../../pictures/cover-frame'
import { MAX_PLAY_BYTES, holdVideo } from '../../pictures/video-source'
import { frameMoments } from './material-view'

export const TOO_LARGE_FOR_FRAMES = 'This video is too large to look at here (over 300 MB), so the AI is not shown its frames. What is said in it is still transcribed.'
export const NO_FRAMES = 'The window cannot play this video, so the AI is not shown its frames. What is said in it is still transcribed.'

export async function takeFrames(media: { id: string; mime: string; bytes: number }): Promise<{ atMs: number; base64: string }[]> {
  if (media.bytes > MAX_PLAY_BYTES) throw new Error(TOO_LARGE_FOR_FRAMES)
  const hold = holdVideo(media.id, media.mime)
  try {
    const video = await loadSilentVideo(await hold.url)
    const frames: { atMs: number; base64: string }[] = []
    for (const atMs of frameMoments(video.duration)) {
      await seekTo(video, atMs / 1000)
      frames.push({ atMs, base64: (await frameJpeg(video, 'frame.jpg', FRAME_SIDE, 0.8)).base64 })
    }
    video.removeAttribute('src')
    video.load()
    return frames
  } catch (error) {
    throw new Error(error instanceof Error && error.message === TOO_LARGE_FOR_FRAMES ? TOO_LARGE_FOR_FRAMES : NO_FRAMES, { cause: error })
  } finally {
    hold.release()
  }
}
