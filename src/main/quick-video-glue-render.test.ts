// The post form's video slot and the preview with the library's answer in hand: the shape it read from the video's header reaches the frame, the
// words and the notes, and "Remove from the post" reaches the form. The library is a stand-in (`useQuery`), and each button's press is kept
// (`Button`), so the screens run as they are, with no window.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PostContent } from '../shared/post-format'
import type { Attachment, MediaItem } from '../shared/types'
import { FACEBOOK_REEL_NOT_NINE_SIXTEEN, FACEBOOK_TALL_IN_FEED, FILLS_THE_SCREEN, NOT_NINE_SIXTEEN } from '../shared/video-shape'
import type * as Hooks from '../renderer/src/hooks'
import type * as Ui from '../renderer/src/ui'
import type { PostPreview as PostPreviewComponent } from '../renderer/src/pages/review/PostPreview'
import type { PictureSlot as PictureSlotComponent } from '../renderer/src/pages/review/quick/PictureSlot'
import { choosePicture, chooseVideo, emptyQuickForm, withVideoAs, type QuickForm } from '../renderer/src/pages/review/quick/quick-form'

/** What the library answers: its rows (`media.list`) and the row of one item (`media.item`); and what the screens asked it. */
const library: { list: MediaItem[]; item: MediaItem | null } = { list: [], item: null }
const asked: { method: string; args: unknown; scopes: unknown; skip: boolean }[] = []
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  const answer = (method: string): unknown => (method === 'media.list' ? library.list : method === 'media.item' ? library.item : method === 'media.status' ? { canPick: false, canReveal: false } : undefined)
  const useQuery = (method: string, args: unknown, scopes: unknown = [], options: { skip?: boolean } = {}) => {
    asked.push({ method, args, scopes, skip: options.skip ?? false })
    // A skipped question has no answer, as in the window.
    return { data: options.skip ? undefined : answer(method), error: null, loading: false, reload: () => undefined }
  }
  return { ...real, useQuery }
})
/** The press of each button, by its test id. */
const presses = new Map<string, () => void>()
vi.mock('../renderer/src/ui', async (importOriginal) => {
  const real = await importOriginal<typeof Ui>()
  const Button = (props: Parameters<typeof real.Button>[0]) => {
    const id = (props as Record<string, unknown>)['data-testid']
    if (typeof id === 'string' && props.onClick) presses.set(id, props.onClick as () => void)
    return real.Button(props)
  }
  return { ...real, Button }
})

let PictureSlot: typeof PictureSlotComponent
let PostPreview: typeof PostPreviewComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PictureSlot } = await import('../renderer/src/pages/review/quick/PictureSlot'))
  ;({ PostPreview } = await import('../renderer/src/pages/review/PostPreview'))
})
beforeEach(() => {
  library.list = []
  library.item = null
  presses.clear()
  asked.length = 0
})

const rowOf = (id: string, width: number, height: number, bytes = 2_000_000): MediaItem => ({
  id,
  productId: 'p1',
  name: 'launch-reel.mp4',
  path: `/data/media/${id}.mp4`,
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

/** The slot drawn, and the changes its presses make to the form. */
function slot(form: QuickForm, platforms: string[]): { markup: string; changes: ((form: QuickForm) => QuickForm)[] } {
  const changes: ((form: QuickForm) => QuickForm)[] = []
  const onChange = (change: (form: QuickForm) => QuickForm) => changes.push(change)
  const markup = renderToStaticMarkup(createElement(PictureSlot, { productId: 'p1', form, onChange, platforms, live: null, disabled: false, reelOffered: false }))
  return { markup, changes }
}

describe('the video slot with the size the library read', () => {
  it('frames the owner\'s 1080 × 1920 video as vertical 9:16, says it, and says it fills the screen of Reels', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const { markup } = slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])
    expect(markup).toContain('Vertical video, 9:16 · 1080 × 1920')
    expect(markup).toContain('style="aspect-ratio:0.5625;width:160px;max-width:100%"')
    expect(markup).toContain(FILLS_THE_SCREEN)
    expect(markup).toContain('class="playable-video whole"')
    // Asked of the product's library, and asked again when the library changes (a size read after the video was chosen).
    expect(asked).toContainEqual({ method: 'media.list', args: { productId: 'p1' }, scopes: ['media'], skip: false })
  })

  it('offers no play in the slot for a video larger than the window loads, and says so', () => {
    library.list = [rowOf('v1', 1080, 1920, 300 * 1024 * 1024 + 1)]
    const { markup } = slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])
    expect(markup).not.toContain('data-testid="video-play"')
    expect(markup).toContain('This video is too large to play here')
  })

  it('frames a wide video in its own shape and says Reels show it with bars', () => {
    library.list = [rowOf('v1', 1920, 1080)]
    const { markup } = slot(chooseVideo(emptyQuickForm(), clip), ['instagram', 'threads'])
    expect(markup).toContain('Wide video, 16:9 · 1920 × 1080')
    expect(markup).toContain(`style="aspect-ratio:${1920 / 1080};width:505px;max-width:100%"`)
    expect(markup).toContain(NOT_NINE_SIXTEEN)
  })

  it('takes the size of the chosen video only, not of another video of the library', () => {
    library.list = [rowOf('other', 1920, 1080)]
    const { markup } = slot(chooseVideo(emptyQuickForm(), clip), ['instagram'])
    expect(markup).not.toContain('data-testid="quick-video-shape"')
    expect(markup).toContain('style="aspect-ratio:0.5625;width:160px;max-width:100%"')
    expect(markup).toContain('This video is not in the library any more.')
  })

  it('takes the video and its Reel choice out of the post with "Remove from the post"', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const form = withVideoAs(chooseVideo(emptyQuickForm(), clip), 'reel')
    const { changes } = slot(form, ['facebook'])
    presses.get('quick-video-remove')?.()
    expect(changes).toHaveLength(1)
    expect(changes[0](form)).toMatchObject({ source: 'video', video: null, videoAs: null })
  })

  it('takes the own picture out with its "Remove from the post", and leaves the video', () => {
    const picture: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'dd', mediaId: 'p1' }
    const form = choosePicture(chooseVideo(emptyQuickForm(), clip), picture)
    const { changes } = slot(form, ['instagram'])
    presses.get('quick-picture-remove')?.()
    expect(changes).toHaveLength(1)
    expect(changes[0](form)).toMatchObject({ source: 'picture', picture: null, video: clip })
  })
})

describe('the preview with the size the library read', () => {
  const content = (extra: Partial<PostContent> = {}): PostContent => ({ title: null, text: 'Launch day', link: null, attachments: [clip], markup: 'legacy', postType: 'quick', videoAs: null, postForm: null, ...extra })
  const preview = (platform: string, extra: Partial<PostContent> = {}): string =>
    renderToStaticMarkup(createElement(PostPreview, { content: content(extra), channelPlatform: platform, platforms: [platform], ticked: [platform], author: { name: 'vivaa', target: '' } }))

  it('frames the 9:16 video in its own shape in the Facebook feed and says the feed may crop it to 4:5', () => {
    library.item = rowOf('v1', 1080, 1920)
    const markup = preview('facebook')
    expect(markup).toContain('style="aspect-ratio:0.5625;width:203px;max-width:100%"')
    expect(markup).toContain(FACEBOOK_TALL_IN_FEED)
    // The row of this video is asked for, and asked again when the library changes.
    expect(asked).toContainEqual({ method: 'media.item', args: { id: 'v1' }, scopes: ['media'], skip: false })
  })

  it('says what Facebook asks of a Reel that is not 9:16', () => {
    library.item = rowOf('v1', 1080, 1350)
    expect(preview('facebook', { videoAs: 'reel' })).toContain(FACEBOOK_REEL_NOT_NINE_SIXTEEN)
  })

  it('does not take the size of another video the library answered for', () => {
    library.item = rowOf('other', 1080, 1920)
    const markup = preview('facebook')
    expect(markup).not.toContain(FACEBOOK_TALL_IN_FEED)
    expect(markup).toContain('style="aspect-ratio:1;width:360px;max-width:100%"')
  })

  it('plays a video among pictures in its cell, with no single-video frame', () => {
    const picture: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'dd', mediaId: 'p1' }
    const unkept: Attachment = { name: 'not-kept.mp4', path: '/elsewhere/not-kept.mp4', mime: 'video/mp4', sha256: 'ee' }
    const markup = preview('telegram', { attachments: [clip, picture, unkept] })
    expect(markup).toContain('aria-label="Play the video: launch-reel.mp4"')
    expect(markup).not.toContain('data-testid="preview-video"')
    expect(markup).not.toContain('playable-video whole')
    // A video that is not in the library has no play button: there is nothing to read.
    expect(markup).not.toContain('Play the video: not-kept.mp4')
  })
})
