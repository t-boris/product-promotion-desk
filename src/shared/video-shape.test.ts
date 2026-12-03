import { describe, expect, it } from 'vitest'
import {
  FACEBOOK_REEL_NOT_NINE_SIXTEEN,
  FACEBOOK_REEL_OUT_OF_RANGE,
  FACEBOOK_TALL_IN_FEED,
  FILLS_THE_SCREEN,
  NOT_NINE_SIXTEEN,
  VIDEO_SHAPE_HINT,
  facebookReelTooSmall,
  videoFrame,
  videoFrameNote,
  videoShapeHint,
  videoShapeLabel,
  videoShapeOf
} from './video-shape'

describe('the shape of a video', () => {
  it('names the shapes people use, within a little of each', () => {
    expect(videoShapeOf(1080, 1920)).toMatchObject({ orientation: 'vertical', name: '9:16', fillsScreen: true })
    expect(videoShapeOf(1078, 1920)).toMatchObject({ name: '9:16', fillsScreen: true })
    expect(videoShapeOf(1080, 1350)).toMatchObject({ orientation: 'vertical', name: '4:5', fillsScreen: false })
    expect(videoShapeOf(1080, 1080)).toMatchObject({ orientation: 'square', name: '1:1' })
    expect(videoShapeOf(1920, 1080)).toMatchObject({ orientation: 'wide', name: '16:9' })
    expect(videoShapeOf(1000, 1700)).toMatchObject({ orientation: 'vertical', name: null, fillsScreen: false })
    // The edges of "a little" (2%): within it a shape is named, and a square stays square; beyond it, no name.
    expect(videoShapeOf(1080, 1100)).toMatchObject({ orientation: 'square', name: '1:1' })
    expect(videoShapeOf(1060, 1920)).toMatchObject({ name: '9:16', fillsScreen: true })
    expect(videoShapeOf(1040, 1920)).toMatchObject({ name: null, fillsScreen: false })
  })

  it('knows no shape without a size', () => {
    expect(videoShapeOf(null, null)).toBeNull()
    expect(videoShapeOf(1080, 0)).toBeNull()
    expect(videoShapeOf(undefined, 1920)).toBeNull()
    expect(videoShapeOf(Number.NaN, 1920)).toBeNull()
  })

  it('says the shape and the size in one line', () => {
    expect(videoShapeLabel(videoShapeOf(1080, 1920)!)).toBe('Vertical video, 9:16 · 1080 × 1920')
    expect(videoShapeLabel(videoShapeOf(1080, 1080)!)).toBe('Square video, 1:1 · 1080 × 1080')
    expect(videoShapeLabel(videoShapeOf(1000, 1700)!)).toBe('Vertical video · 1000 × 1700')
  })
})

describe('what is said of the shape where Reels and Stories are', () => {
  it('says a 9:16 video fills their screen and another shape shows bars there', () => {
    expect(videoShapeHint(videoShapeOf(1080, 1920), ['instagram'])).toBe(FILLS_THE_SCREEN)
    expect(videoShapeHint(videoShapeOf(1920, 1080), ['threads', 'facebook'])).toBe(NOT_NINE_SIXTEEN)
  })

  it('says which shape fills the screen while the shape is not known, and nothing of Reels when no ticked platform has them', () => {
    expect(videoShapeHint(null, ['instagram'])).toBe(VIDEO_SHAPE_HINT)
    expect(videoShapeHint(null, ['threads', 'facebook'])).toBe(VIDEO_SHAPE_HINT)
    expect(videoShapeHint(null, ['threads'])).toBeNull()
    expect(videoShapeHint(videoShapeOf(1920, 1080), ['threads'])).toBeNull()
  })
})

describe('how a sketch frames the video', () => {
  const tall = videoShapeOf(1080, 1920)
  const wide = videoShapeOf(1920, 1080)

  it('draws an Instagram video and a Facebook Reel as a 9:16 screen, whatever the video', () => {
    expect(videoFrame('instagram', false, wide)).toEqual({ ratio: 9 / 16, screen: true })
    expect(videoFrame('instagram', false, null)).toEqual({ ratio: 9 / 16, screen: true })
    expect(videoFrame('facebook', true, wide)).toEqual({ ratio: 9 / 16, screen: true })
    // A Reel is Facebook's and Instagram's: another platform draws its feed.
    expect(videoFrame('threads', true, wide)).toEqual({ ratio: 1920 / 1080, screen: false })
  })

  it('draws a feed video in its own shape, square while the shape is not known', () => {
    expect(videoFrame('facebook', false, tall)).toEqual({ ratio: 1080 / 1920, screen: false })
    expect(videoFrame('threads', false, wide)).toEqual({ ratio: 1920 / 1080, screen: false })
    expect(videoFrame('threads', false, null)).toEqual({ ratio: 1, screen: false })
    // A stranger video is drawn whole inside the narrowest and widest frame.
    expect(videoFrame('facebook', false, videoShapeOf(500, 2000))!.ratio).toBe(9 / 16)
    expect(videoFrame('facebook', false, videoShapeOf(4000, 1000))!.ratio).toBe(21 / 9)
  })

  it('says that the Facebook feed may crop a video taller than 4:5, and nothing for a 4:5 video, an unknown shape or another platform', () => {
    expect(videoFrameNote('facebook', false, tall)).toBe(FACEBOOK_TALL_IN_FEED)
    expect(videoFrameNote('facebook', false, videoShapeOf(1080, 1350))).toBeNull()
    // Within a little of 4:5 is 4:5 (0.794); a little more is taller (0.783).
    expect(videoFrameNote('facebook', false, videoShapeOf(1080, 1360))).toBeNull()
    expect(videoFrameNote('facebook', false, videoShapeOf(1080, 1380))).toBe(FACEBOOK_TALL_IN_FEED)
    expect(videoFrameNote('facebook', false, null)).toBeNull()
    expect(videoFrameNote('threads', false, tall)).toBeNull()
    expect(videoFrameNote('instagram', false, wide)).toBeNull()
  })

  it('says what Facebook asks of a Reel: 9:16, at least 540 × 960, nothing narrower than 9:16 or wider than 16:9', () => {
    expect(videoFrameNote('facebook', true, tall)).toBeNull()
    expect(videoFrameNote('facebook', true, videoShapeOf(1080, 1350))).toBe(FACEBOOK_REEL_NOT_NINE_SIXTEEN)
    expect(videoFrameNote('facebook', true, wide)).toBe(FACEBOOK_REEL_NOT_NINE_SIXTEEN)
    expect(videoFrameNote('facebook', true, videoShapeOf(720, 1280))).toBeNull()
    expect(videoFrameNote('facebook', true, videoShapeOf(450, 800))).toBe(facebookReelTooSmall(videoShapeOf(450, 800)!))
    // Within 2% of 9:16 is 9:16 (1060 × 1920); a wide video just past 16:9 is still one Facebook takes, with bars.
    expect(videoFrameNote('facebook', true, videoShapeOf(1060, 1920))).toBeNull()
    expect(videoFrameNote('facebook', true, videoShapeOf(1950, 1080))).toBe(FACEBOOK_REEL_NOT_NINE_SIXTEEN)
    // Wide enough is not enough: the long side is under 960 too.
    expect(videoFrameNote('facebook', true, videoShapeOf(540, 900))).toBe(facebookReelTooSmall(videoShapeOf(540, 900)!))
    expect(facebookReelTooSmall(videoShapeOf(450, 800)!)).toBe('Facebook refuses a Reel smaller than 540 × 960; this video is 450 × 800.')
    expect(videoFrameNote('facebook', true, videoShapeOf(1000, 2000))).toBe(FACEBOOK_REEL_OUT_OF_RANGE)
    expect(videoFrameNote('facebook', true, videoShapeOf(2560, 1080))).toBe(FACEBOOK_REEL_OUT_OF_RANGE)
    expect(videoFrameNote('facebook', true, null)).toBeNull()
  })
})
