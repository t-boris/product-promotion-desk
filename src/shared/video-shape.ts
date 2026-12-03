// The shape of a video, said in words beside it and drawn in each platform's sketch. The size comes from the library, which read it from the
// video's header when it was added (`core/media/video-size.ts`). Pure, so every rule is tested without the screen.

/** Within this much of a named shape a video has that shape (1080 × 1920 and 1078 × 1920 are both 9:16). */
const SLACK = 0.02

/** The shapes people name, narrowest first. */
const NAMED: readonly (readonly [string, number])[] = [
  ['9:16', 9 / 16],
  ['2:3', 2 / 3],
  ['3:4', 3 / 4],
  ['4:5', 4 / 5],
  ['1:1', 1],
  ['5:4', 5 / 4],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['16:9', 16 / 9],
  ['1.91:1', 1.91],
  ['21:9', 21 / 9]
]

export type VideoOrientation = 'vertical' | 'square' | 'wide'

export interface VideoShape {
  width: number
  height: number
  /** Width over height. */
  ratio: number
  orientation: VideoOrientation
  /** The shape's name ("9:16"), or null for a shape nobody names. */
  name: string | null
  /** 9:16: it fills the whole screen where Reels and Stories are watched. */
  fillsScreen: boolean
}

/** The shape of a video of `width` × `height` pixels as it is shown; null when the size is not known. */
export function videoShapeOf(width: number | null | undefined, height: number | null | undefined): VideoShape | null {
  if (typeof width !== 'number' || typeof height !== 'number' || !(width > 0) || !(height > 0)) return null
  const ratio = width / height
  const name = NAMED.find(([, r]) => Math.abs(ratio - r) <= r * SLACK)?.[0] ?? null
  const orientation: VideoOrientation = Math.abs(ratio - 1) <= SLACK ? 'square' : ratio < 1 ? 'vertical' : 'wide'
  return { width, height, ratio, orientation, name, fillsScreen: name === '9:16' }
}

const ORIENTATION_WORD: Record<VideoOrientation, string> = { vertical: 'Vertical', square: 'Square', wide: 'Wide' }

/** The line under the video: "Vertical video, 9:16 · 1080 × 1920". */
export const videoShapeLabel = (shape: VideoShape): string => `${ORIENTATION_WORD[shape.orientation]} video${shape.name ? `, ${shape.name}` : ''} · ${shape.width} × ${shape.height}`

/** Said when the shape of the video is not known: the shape that fills the screen where short videos are watched. */
export const VIDEO_SHAPE_HINT = 'A vertical video (9:16) fills the screen in Reels and Stories.'
export const FILLS_THE_SCREEN = 'It is 9:16: it fills the whole screen in Reels and Stories.'
export const NOT_NINE_SIXTEEN = 'It is not 9:16: Reels and Stories show it with bars around it. A vertical 9:16 video fills the screen.'

/** The platforms whose short videos are watched full screen (Reels, Stories). */
const SCREEN_PLATFORMS = new Set(['instagram', 'facebook'])

/**
 * Said once under the lines of the platforms when a ticked platform has Reels or Stories (Instagram, Facebook): whether this video fills their screen,
 * or, while its shape is not known, what shape does. Nothing for the other platforms (the shape line under the video says its shape).
 */
export function videoShapeHint(shape: VideoShape | null, platforms: readonly string[]): string | null {
  if (!platforms.some((platform) => SCREEN_PLATFORMS.has(platform))) return null
  if (!shape) return VIDEO_SHAPE_HINT
  return shape.fillsScreen ? FILLS_THE_SCREEN : NOT_NINE_SIXTEEN
}

/** How a platform's sketch frames the one video of a post. `screen`: a 9:16 screen with the video whole on black (a Reel). */
export interface VideoFrame {
  ratio: number
  screen: boolean
}

/** The narrowest and widest shape a feed sketch draws; a stranger video is drawn whole inside it. */
const FEED_RATIO = { min: 9 / 16, max: 21 / 9 }

/**
 * Instagram publishes a video as a Reel (or a Story, Instagram's only), and a Facebook Page as a Reel when the owner chose one (`reel`): those are
 * watched full screen, so the sketch is a 9:16 screen with the video whole in it (a video of another shape shows its bars, as there). A feed shows the
 * video in its own shape (square while its shape is not known).
 */
export function videoFrame(platform: string, reel: boolean, shape: VideoShape | null): VideoFrame {
  if (platform === 'instagram' || (reel && platform === 'facebook')) return { ratio: 9 / 16, screen: true }
  return { ratio: shape ? Math.min(Math.max(shape.ratio, FEED_RATIO.min), FEED_RATIO.max) : 1, screen: false }
}

/**
 * Facebook's feed is said to show a video taller than 4:5 cropped to 4:5 until it is opened; the sources do not agree, so the sketch draws the video
 * whole and says it in words.
 */
export const FACEBOOK_TALL_IN_FEED = 'In the Facebook feed a video taller than 4:5 may be shown cropped to 4:5 until it is opened: keep what matters in the middle.'

/**
 * What Facebook's Reels Publishing API asks of a Reel (developers.facebook.com, video-api/guides/reels-publishing): 9:16, 1080 × 1920 at best and
 * 540 × 960 at least; a video narrower than 9:16 or wider than 16:9 is refused.
 */
export const FACEBOOK_REEL_NOT_NINE_SIXTEEN = 'Facebook asks for a Reel in 9:16 (1080 × 1920 is best): a video of another shape is shown with bars.'
export const FACEBOOK_REEL_OUT_OF_RANGE = 'Facebook refuses a Reel narrower than 9:16 or wider than 16:9: choose another video, or post it as a video post.'
export const facebookReelTooSmall = (shape: VideoShape): string => `Facebook refuses a Reel smaller than 540 × 960; this video is ${shape.width} × ${shape.height}.`

function facebookReelNote(shape: VideoShape): string | null {
  if (Math.min(shape.width, shape.height) < 540 || Math.max(shape.width, shape.height) < 960) return facebookReelTooSmall(shape)
  if (shape.ratio < (9 / 16) * (1 - SLACK) || shape.ratio > (16 / 9) * (1 + SLACK)) return FACEBOOK_REEL_OUT_OF_RANGE
  return shape.fillsScreen ? null : FACEBOOK_REEL_NOT_NINE_SIXTEEN
}

/** What the sketch says about the video's frame on this platform, or null: Facebook's feed may crop a tall video; a Facebook Reel has its own rules. */
export function videoFrameNote(platform: string, reel: boolean, shape: VideoShape | null): string | null {
  if (platform !== 'facebook' || !shape) return null
  if (reel) return facebookReelNote(shape)
  return shape.ratio < (4 / 5) * (1 - SLACK) ? FACEBOOK_TALL_IN_FEED : null
}
