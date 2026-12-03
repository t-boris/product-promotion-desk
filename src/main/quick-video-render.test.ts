// The picture slot of the quick-post composer with a video (Reels, Facebook video), rendered to markup (the renderer has no test runner of its own; this file
// is compiled with the renderer, like channel-render.test.ts). What is asserted is what the owner sees: the third choice "Video" beside the card and the own
// picture, the empty slot that says how a video gets in, the chosen video, and what each ticked platform does with it. The application's transport is stubbed
// before the components are loaded; its answers never arrive, so the slot is shown as it is before the file dialog is known to exist.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Attachment, MediaItem } from '../shared/types'
import { renderForPlatform, type PostContent } from '../shared/post-format'
import { FACEBOOK_REEL_NOT_NINE_SIXTEEN, FACEBOOK_TALL_IN_FEED, videoFrame, videoShapeOf } from '../shared/video-shape'
import type * as Preview from '../renderer/src/pages/review/PostPreview'
import type { ChosenVideo as ChosenVideoComponent } from '../renderer/src/pages/review/quick/OwnVideo'
import type { PictureSlot as PictureSlotComponent } from '../renderer/src/pages/review/quick/PictureSlot'
import { choosePicture, chooseVideo, emptyQuickForm, type QuickForm } from '../renderer/src/pages/review/quick/quick-form'
import type * as VideoSource from '../renderer/src/pictures/video-source'

let PictureSlot: typeof PictureSlotComponent
let PostPreview: typeof Preview.PostPreview
let SketchVideoFrame: typeof Preview.SketchVideoFrame
let sketchVideoOf: typeof Preview.sketchVideoOf
let ChosenVideo: typeof ChosenVideoComponent
let source: typeof VideoSource

beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PictureSlot } = await import('../renderer/src/pages/review/quick/PictureSlot'))
  ;({ PostPreview, SketchVideoFrame, sketchVideoOf } = await import('../renderer/src/pages/review/PostPreview'))
  ;({ ChosenVideo } = await import('../renderer/src/pages/review/quick/OwnVideo'))
  source = await import('../renderer/src/pictures/video-source')
})

/** The library's row of the clip, with the size its header said. */
const rowOf = (width: number | null, height: number | null, bytes = 2_000_000): MediaItem => ({
  id: 'v1',
  productId: 'p1',
  name: 'launch-reel.mp4',
  path: '/data/media/v1.mp4',
  mime: 'video/mp4',
  sha256: 'cc',
  bytes,
  width,
  height,
  origin: 'dropped',
  description: '',
  createdAt: '2026-12-03T08:00:00.000Z'
})

const clip: Attachment = { name: 'launch-reel.mp4', path: '/data/media/v1.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }

const slot = (form: QuickForm, platforms: string[], reelOffered = false, disabled = false): string =>
  renderToStaticMarkup(createElement(PictureSlot, { productId: 'p1', form, onChange: () => undefined, platforms, live: null, disabled, reelOffered }))

describe('the picture slot offers a video', () => {
  it('names the slot "Picture or video" and offers Card, Own picture and Video', () => {
    const markup = slot(emptyQuickForm(), ['instagram'])
    expect(markup).toContain('Picture or video')
    expect(markup).toContain('data-testid="quick-source-card"')
    expect(markup).toContain('data-testid="quick-source-picture"')
    expect(markup).toContain('data-testid="quick-source-video"')
    expect(markup).toContain('>Video<')
    expect(markup).toContain('data-source="card"')
  })

  it('shows an empty video slot that says how a video gets in, and what each ticked platform does with it', () => {
    const markup = slot(chooseVideo(emptyQuickForm()), ['instagram', 'facebook'])
    expect(markup).toContain('data-source="video"')
    expect(markup).toContain('data-testid="quick-own-video"')
    expect(markup).toContain('No video chosen yet.')
    expect(markup).toContain('Drop a video here from the Finder.')
    expect(markup).toContain('Instagram publishes the video as a Reel, shown in the feed as well.')
    expect(markup).toContain('Facebook publishes it as a video post. A Reel can be chosen when the post goes to one Facebook Page connected through its API.')
    expect(markup).toContain('A vertical video (9:16) fills the screen in Reels and Stories.')
    // The picture's own parts are not shown for a video: no card controls, no own-picture area.
    expect(markup).not.toContain('data-testid="quick-own-picture"')
    expect(markup).not.toContain('data-testid="quick-card-frame"')
  })

  it('shows the chosen video as a tile with its name', () => {
    const markup = slot(chooseVideo(emptyQuickForm(), clip), ['threads'])
    expect(markup).toContain('data-testid="quick-chosen-video"')
    expect(markup).toContain('aria-label="Video: launch-reel.mp4"')
    expect(markup).toContain('launch-reel.mp4')
    expect(markup).not.toContain('No video chosen yet.')
    expect(markup).toContain('Threads publishes it as a video post.')
  })

  it('says a Facebook Reel can be chosen below only when the composer offers the choice', () => {
    expect(slot(chooseVideo(emptyQuickForm(), clip), ['facebook'], true)).toContain('Facebook publishes it as a video post, or as a Reel if you choose it below.')
    expect(slot(chooseVideo(emptyQuickForm(), clip), ['facebook'], false)).not.toContain('if you choose it below')
  })
})

describe('the chosen video plays where it is, and can be taken out of the post', () => {
  it('makes the frame of the chosen video the button that plays it', () => {
    const markup = slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])
    expect(markup).toContain('data-testid="quick-video-frame"')
    expect(markup).toContain('data-testid="video-play"')
    // Each play button says which video it plays (the slot and the preview show the same one).
    expect(markup).toContain('aria-label="Play the video: launch-reel.mp4"')
    // Its shape is not known before the library answers: the frame is 9:16 meanwhile (284 tall), and the general line about the shape is said.
    expect(markup).toContain('style="aspect-ratio:0.5625;width:160px;max-width:100%"')
    expect(markup).toContain('A vertical video (9:16) fills the screen in Reels and Stories.')
  })

  it('frames a video of known size in its own shape and says it in words: the owner\'s 1080 × 1920 video is vertical 9:16', () => {
    const tall = renderToStaticMarkup(createElement(ChosenVideo, { video: clip, item: rowOf(1080, 1920), shape: videoShapeOf(1080, 1920) }))
    expect(tall).toContain('style="aspect-ratio:0.5625;width:160px;max-width:100%"')
    expect(tall).toContain('Vertical video, 9:16 · 1080 × 1920')
    const wide = renderToStaticMarkup(createElement(ChosenVideo, { video: clip, item: rowOf(1920, 1080), shape: videoShapeOf(1920, 1080) }))
    expect(wide).toContain(`style="aspect-ratio:${1920 / 1080};width:505px;max-width:100%"`)
    expect(wide).toContain('Wide video, 16:9 · 1920 × 1080')
  })

  it('says a video too large to load is not played here, and offers no play button for it', () => {
    const markup = renderToStaticMarkup(createElement(ChosenVideo, { video: clip, item: rowOf(1080, 1920, source.MAX_PLAY_BYTES + 1), shape: videoShapeOf(1080, 1920) }))
    expect(markup).not.toContain('data-testid="video-play"')
    expect(markup).toContain(source.TOO_LARGE_TO_PLAY)
    expect(markup).toContain('data-testid="video-tile"')
  })

  it('offers "Remove from the post" under a chosen video, and not for an empty slot or one that cannot be changed', () => {
    expect(slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])).toContain('data-testid="quick-video-remove"')
    expect(slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])).toContain('Remove from the post')
    expect(slot(chooseVideo(emptyQuickForm()), ['instagram'])).not.toContain('data-testid="quick-video-remove"')
    expect(slot(chooseVideo(emptyQuickForm(), clip), ['instagram'], false, true)).not.toContain('data-testid="quick-video-remove"')
  })

  it('offers "Remove from the post" under the own picture too', () => {
    const picture: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'dd', mediaId: 'p1' }
    expect(slot(choosePicture(emptyQuickForm(), picture), ['instagram'])).toContain('data-testid="quick-picture-remove"')
    expect(slot(choosePicture(emptyQuickForm(), null), ['instagram'])).not.toContain('data-testid="quick-picture-remove"')
  })
})

describe('the preview frames the video as each platform shows it, and plays it there', () => {
  const content = (extra: Partial<PostContent> = {}): PostContent => ({ title: null, text: 'Launch day', link: null, attachments: [clip], markup: 'legacy', postType: 'quick', videoAs: null, postForm: null, ...extra })
  const preview = (platform: string, extra: Partial<PostContent> = {}): string =>
    renderToStaticMarkup(createElement(PostPreview, { content: content(extra), channelPlatform: platform, platforms: [platform], ticked: [platform], author: { name: 'vivaa', target: '' } }))

  it('shows Instagram, and a Facebook Reel, as a 9:16 screen 360 tall', () => {
    for (const markup of [preview('instagram'), preview('facebook', { videoAs: 'reel' }), preview('instagram', { postForm: 'story' })]) {
      expect(markup).toContain('data-testid="preview-video"')
      expect(markup).toContain('data-screen="yes"')
      expect(markup).toContain('style="aspect-ratio:0.5625;width:203px;max-width:100%"')
      expect(markup).toContain('data-testid="video-play"')
    }
  })

  it('shows a Facebook video post and a Threads post in the feed, in the video\'s own shape (square until it is known)', () => {
    for (const markup of [preview('facebook'), preview('threads'), preview('telegram')]) {
      expect(markup).toContain('data-testid="preview-video"')
      expect(markup).toContain('data-screen="no"')
      // The width is set, not "as wide as there is room": the Threads sketch is as wide as its text, and the frame would shrink to the caption.
      expect(markup).toContain('style="aspect-ratio:1;width:360px;max-width:100%"')
    }
  })

  it('draws a video of known size in its own shape in a feed, and as the 9:16 screen of a Reel', () => {
    const frame = (platform: string, reel: boolean, width: number, height: number): string =>
      renderToStaticMarkup(createElement(SketchVideoFrame, { video: { frame: videoFrame(platform, reel, videoShapeOf(width, height)) }, mediaId: 'v1', mime: 'video/mp4', name: 'launch-reel.mp4', poster: undefined }))
    expect(frame('threads', false, 1080, 1920)).toContain('style="aspect-ratio:0.5625;width:203px;max-width:100%"')
    expect(frame('threads', false, 1920, 1080)).toContain(`style="aspect-ratio:${1920 / 1080};width:640px;max-width:100%"`)
    expect(frame('facebook', true, 1920, 1080)).toContain('data-screen="yes"')
    // Every frame shows the video whole, on black where its shape leaves room.
    expect(frame('threads', false, 1920, 1080)).toContain('class="playable-video whole"')
  })

  it('offers no play in the preview for a video larger than the window loads, and says so', () => {
    const markup = renderToStaticMarkup(
      createElement(SketchVideoFrame, { video: { frame: videoFrame('instagram', false, null), bytes: source.MAX_PLAY_BYTES + 1 }, mediaId: 'v1', mime: 'video/mp4', name: 'launch-reel.mp4', poster: undefined })
    )
    expect(markup).not.toContain('data-testid="video-play"')
    expect(markup).toContain(source.TOO_LARGE_TO_PLAY)
  })

  it('says with the post\'s notes what Facebook does with the video\'s shape, once the library knows it', () => {
    const rendered = (platform: string, extra: Partial<PostContent> = {}) => renderForPlatform(content(extra), platform)
    expect(sketchVideoOf(rendered('facebook'), 'facebook', false, rowOf(1080, 1920)).note).toBe(FACEBOOK_TALL_IN_FEED)
    expect(sketchVideoOf(rendered('facebook', { videoAs: 'reel' }), 'facebook', true, rowOf(1080, 1350)).note).toBe(FACEBOOK_REEL_NOT_NINE_SIXTEEN)
    expect(sketchVideoOf(rendered('facebook'), 'facebook', false, null)).toEqual({ video: { frame: { ratio: 1, screen: false }, bytes: undefined }, note: null })
    expect(sketchVideoOf(rendered('instagram'), 'instagram', false, rowOf(1080, 1920)).video).toEqual({ frame: { ratio: 9 / 16, screen: true }, bytes: 2_000_000 })
    // A post that is not one video has no video frame.
    expect(sketchVideoOf(renderForPlatform({ ...content(), attachments: [] }, 'facebook'), 'facebook', false, rowOf(1080, 1920))).toEqual({ video: undefined, note: null })
  })
})
