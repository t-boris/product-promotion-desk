// The cover of a post's video on the screen: the row under the video (what it says, which buttons it shows, what their presses do), the same row in
// the quick-post slot and in the article editor, the preview, where the cover stands for the video before it plays and where a platform that
// cannot be given it says so, and what the article editor's form sends. The library and the small pictures are stand-ins (`useQuery`, `useThumb`,
// `useThumbs`), and each button's press is kept (`Button`), so the screens run as they are, with no window.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n/translate'
import type { PostContent, SendWays } from '../shared/post-format'
import type { Attachment, MediaItem, VideoCover } from '../shared/types'
import { COVER_FIRST_FRAME, COVER_HINT, COVER_TOO_LARGE } from '../shared/video-cover'
import type * as Hooks from '../renderer/src/hooks'
import type * as Ui from '../renderer/src/ui'
import type * as UseMedia from '../renderer/src/pages/review/useMedia'
import type * as DraftEditorModule from '../renderer/src/pages/review/DraftEditor'
import type { PostPreview as PostPreviewComponent } from '../renderer/src/pages/review/PostPreview'
import type { PostVideoCover as PostVideoCoverComponent, PostVideoCoverOf as PostVideoCoverOfComponent } from '../renderer/src/pages/review/PostVideoCover'
import type { PictureSlot as PictureSlotComponent } from '../renderer/src/pages/review/quick/PictureSlot'
import { chooseVideo, emptyQuickForm, withVideoCover, type QuickForm } from '../renderer/src/pages/review/quick/quick-form'

/** What the library answers: its rows (`media.list`) and the row of one item (`media.item`); and what the screens asked it. */
const library: { list: MediaItem[]; item: MediaItem | null } = { list: [], item: null }
const asked: { method: string; args: unknown; skip: boolean }[] = []
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  const answer = (method: string): unknown => (method === 'media.list' ? library.list : method === 'media.item' ? library.item : method === 'media.status' ? { canPick: false, canReveal: false } : undefined)
  const useQuery = (method: string, args: unknown, _scopes: unknown = [], options: { skip?: boolean } = {}) => {
    asked.push({ method, args, skip: options.skip ?? false })
    // A skipped question has no answer, as in the window.
    return { data: options.skip ? undefined : answer(method), error: null, loading: false, reload: () => undefined }
  }
  return { ...real, useQuery }
})
/** The small copy of a library picture, as the main process would give it: here an address that names the picture. */
const thumbOf = (id: string): string => `thumb://${id}`
vi.mock('../renderer/src/pages/review/useMedia', async (importOriginal) => {
  const real = await importOriginal<typeof UseMedia>()
  return {
    ...real,
    useThumb: (id: string | null | undefined) => (id ? thumbOf(id) : null),
    useThumbs: (ids: string[]) => Object.fromEntries(ids.map((id) => [id, thumbOf(id)]))
  }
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

let PostVideoCover: typeof PostVideoCoverComponent
let PostVideoCoverOf: typeof PostVideoCoverOfComponent
let PictureSlot: typeof PictureSlotComponent
let PostPreview: typeof PostPreviewComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PostVideoCover, PostVideoCoverOf } = await import('../renderer/src/pages/review/PostVideoCover'))
  ;({ PictureSlot } = await import('../renderer/src/pages/review/quick/PictureSlot'))
  ;({ PostPreview } = await import('../renderer/src/pages/review/PostPreview'))
})
beforeEach(() => {
  library.list = []
  library.item = null
  presses.clear()
  asked.length = 0
})

const MB_300 = 300 * 1024 * 1024
const clip: Attachment = { name: 'clip.mp4', path: '/data/media/v1.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }
const otherClip: Attachment = { name: 'tour.mov', path: '/data/media/v2.mov', mime: 'video/quicktime', sha256: 'dd', mediaId: 'v2' }
const shot: Attachment = { name: 'shot.png', path: '/data/media/p1.png', mime: 'image/png', sha256: 'ee', mediaId: 'p1' }
const frame: Attachment = { name: 'cover-clip-0-03.jpg', path: '/data/media/f1.jpg', mime: 'image/jpeg', sha256: 'f1', mediaId: 'f1' }
const cover: VideoCover = { atMs: 3000, picture: frame }
const rowOf = (id: string, width: number, height: number, bytes = 2_000_000): MediaItem => ({ id, productId: 'p1', name: 'clip.mp4', path: `/data/media/${id}.mp4`, mime: 'video/mp4', sha256: 'cc', bytes, width, height, origin: 'dropped', description: '', createdAt: '2026-12-03T08:00:00.000Z' })

const CHOOSE = 'data-testid="video-cover-choose"'
const CLEAR = 'data-testid="video-cover-clear"'

// ───────────────────────────── the row under the video ─────────────────────────────

describe('the cover row under a video', () => {
  type RowProps = Partial<Parameters<typeof PostVideoCoverComponent>[0]>
  /** The row drawn, and what its presses gave back. */
  function row(props: RowProps = {}): { markup: string; changes: (VideoCover | null)[] } {
    const changes: (VideoCover | null)[] = []
    const markup = renderToStaticMarkup(createElement(PostVideoCover, { productId: 'p1', video: clip, ratio: 9 / 16, cover: null, onChange: (next: VideoCover | null) => changes.push(next), disabled: false, ...props }))
    return { markup, changes }
  }

  it('with no cover says each site picks the frame itself, and offers only "Choose the cover…"', () => {
    const { markup } = row()
    expect(markup).toContain(COVER_FIRST_FRAME)
    expect(markup).toContain('Choose the cover…')
    expect(markup).toContain(CHOOSE)
    expect(markup).not.toContain('Back to the first frame')
    expect(markup).not.toContain(CLEAR)
    expect(markup).not.toContain('data-testid="video-cover-thumb"')
    expect(markup).toContain(COVER_HINT)
    expect(markup).toContain('>Cover<')
    // The window where a frame is chosen is not open until the button is pressed.
    expect(markup).not.toContain('data-testid="video-cover-chooser"')
  })

  it('with a cover says its moment, shows the frame small, and offers both buttons', () => {
    const { markup } = row({ cover })
    expect(markup).toContain('>The frame at 0:03<')
    expect(markup).not.toContain(COVER_FIRST_FRAME)
    expect(markup).toContain('Choose the cover…')
    expect(markup).toContain('Back to the first frame')
    expect(markup).toContain(`<img src="${thumbOf('f1')}" alt="The cover: the frame at 0:03"/>`)
  })

  it('says a moment past a minute as minutes and seconds', () => {
    expect(row({ cover: { atMs: 65_000, picture: frame } }).markup).toContain('>The frame at 1:05<')
  })

  it('takes the cover off with "Back to the first frame"', () => {
    const { changes } = row({ cover })
    expect(changes).toEqual([])
    presses.get('video-cover-clear')?.()
    expect(changes).toEqual([null])
  })

  it('shows no buttons when the post cannot be changed, and still says what the cover is', () => {
    const { markup } = row({ cover, disabled: true })
    expect(markup).not.toContain(CHOOSE)
    expect(markup).not.toContain(CLEAR)
    expect(presses.size).toBe(0)
    expect(markup).toContain('>The frame at 0:03<')
    // Nothing can be chosen, so nothing is said about why it could not be.
    expect(row({ disabled: true, bytes: MB_300 + 1 }).markup).not.toContain(COVER_TOO_LARGE)
  })

  it('says a video over 300 MB is too large to choose a cover here, and offers no button', () => {
    const { markup } = row({ bytes: MB_300 + 1 })
    expect(markup).toContain(COVER_TOO_LARGE)
    expect(markup).not.toContain(CHOOSE)
    expect(markup).not.toContain(CLEAR)
    expect(markup).toContain(COVER_FIRST_FRAME)
  })

  it('offers the choice for a video of exactly 300 MB, and for one whose size is not known', () => {
    expect(row({ bytes: MB_300 }).markup).toContain(CHOOSE)
    expect(row({ bytes: MB_300 }).markup).not.toContain(COVER_TOO_LARGE)
    expect(row().markup).not.toContain(COVER_TOO_LARGE)
  })

  it('offers no choice for a video that is not in the library', () => {
    const { mediaId: _mediaId, ...loose } = clip
    const { markup } = row({ video: loose, cover })
    expect(markup).not.toContain(CHOOSE)
    expect(markup).not.toContain(CLEAR)
    expect(markup).not.toContain(COVER_TOO_LARGE)
  })
})

// ───────────────────────────── the row in the article editor ─────────────────────────────

describe('the cover row of a post written in the editor', () => {
  const of = (attachments: Attachment[], current: VideoCover | null = null): { markup: string; changes: (VideoCover | null)[] } => {
    const changes: (VideoCover | null)[] = []
    const markup = renderToStaticMarkup(createElement(PostVideoCoverOf, { productId: 'p1', attachments, cover: current, onChange: (next: VideoCover | null) => changes.push(next), disabled: false }))
    return { markup, changes }
  }

  it('is not shown for a post with no video, with two videos, or with a video that is not in the library', () => {
    expect(of([]).markup).toBe('')
    expect(of([shot]).markup).toBe('')
    expect(of([clip, otherClip], cover).markup).toBe('')
    const { mediaId: _mediaId, ...loose } = clip
    expect(of([loose]).markup).toBe('')
    // Nothing is asked of the library for a post that has no cover row.
    expect(asked.filter((q) => q.method === 'media.item').every((q) => q.skip)).toBe(true)
  })

  it('is shown for a post that is one video, with the size its row of the library says, and not with a picture beside it', () => {
    library.item = rowOf('v1', 1080, 1920)
    expect(of([shot, clip], cover).markup).toBe('')
    const { markup, changes } = of([clip], cover)
    expect(markup).toContain('data-testid="video-cover"')
    expect(markup).toContain('>The frame at 0:03<')
    expect(asked).toContainEqual({ method: 'media.item', args: { id: 'v1' }, skip: false })
    presses.get('video-cover-clear')?.()
    expect(changes).toEqual([null])
  })

  it('says the video is too large from the size its row of the library says, and not from another video\'s row', () => {
    library.item = rowOf('v1', 1080, 1920, MB_300 + 1)
    expect(of([clip]).markup).toContain(COVER_TOO_LARGE)
    library.item = rowOf('other', 1080, 1920, MB_300 + 1)
    const other = of([clip]).markup
    expect(other).not.toContain(COVER_TOO_LARGE)
    expect(other).toContain(CHOOSE)
  })
})

// ───────────────────────────── the row in the quick-post slot ─────────────────────────────

describe('the cover in the video slot of a quick post', () => {
  function slot(form: QuickForm, disabled = false): { markup: string; changes: ((form: QuickForm) => QuickForm)[] } {
    const changes: ((form: QuickForm) => QuickForm)[] = []
    const markup = renderToStaticMarkup(createElement(PictureSlot, { productId: 'p1', form, onChange: (change: (form: QuickForm) => QuickForm) => changes.push(change), platforms: ['instagram'], live: null, disabled, reelOffered: false }))
    return { markup, changes }
  }

  it('shows the row under a chosen video, with the form\'s cover, and none before a video is chosen', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const form = withVideoCover(chooseVideo(emptyQuickForm(), clip), cover)
    expect(slot(form).markup).toContain('>The frame at 0:03<')
    expect(slot(chooseVideo(emptyQuickForm(), clip)).markup).toContain(COVER_FIRST_FRAME)
    expect(slot(chooseVideo(emptyQuickForm(), null)).markup).not.toContain('data-testid="video-cover"')
  })

  it('shows the cover on the chosen video before it plays', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const chosen = (markup: string): string => markup.slice(markup.indexOf('data-testid="quick-chosen-video"'), markup.indexOf('data-testid="video-cover"'))
    expect(chosen(slot(withVideoCover(chooseVideo(emptyQuickForm(), clip), cover)).markup)).toContain(`<img src="${thumbOf('f1')}" alt=""/>`)
    const plain = chosen(slot(chooseVideo(emptyQuickForm(), clip)).markup)
    expect(plain).toContain(`<img src="${thumbOf('v1')}" alt=""/>`)
    expect(plain).not.toContain(thumbOf('f1'))
  })

  it('takes the cover off the form with "Back to the first frame", and leaves the video', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const form = withVideoCover(chooseVideo(emptyQuickForm(), clip), cover)
    const { changes } = slot(form)
    presses.get('video-cover-clear')?.()
    expect(changes).toHaveLength(1)
    expect(changes[0](form)).toMatchObject({ source: 'video', video: clip, videoCover: null })
  })

  it('takes the cover with the video on "Remove from the post"', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const form = withVideoCover(chooseVideo(emptyQuickForm(), clip), cover)
    const { changes } = slot(form)
    presses.get('quick-video-remove')?.()
    expect(changes).toHaveLength(1)
    expect(changes[0](form)).toMatchObject({ video: null, videoCover: null })
  })

  it('says a video over 300 MB is too large from the size the library read', () => {
    library.list = [rowOf('v1', 1080, 1920, MB_300 + 1)]
    const { markup } = slot(chooseVideo(emptyQuickForm(), clip))
    expect(markup).toContain(COVER_TOO_LARGE)
    expect(markup).not.toContain(CHOOSE)
  })

  it('shows the cover and no buttons in a post that cannot be changed', () => {
    library.list = [rowOf('v1', 1080, 1920)]
    const { markup } = slot(withVideoCover(chooseVideo(emptyQuickForm(), clip), cover), true)
    expect(markup).toContain('>The frame at 0:03<')
    expect(markup).not.toContain(CHOOSE)
    expect(markup).not.toContain(CLEAR)
  })
})

// ───────────────────────────── the preview ─────────────────────────────

describe('the cover in the preview of a post', () => {
  const NOTE = (label: string): string => `${label} chooses the cover of the video itself: the application cannot set your frame there.`
  const API: SendWays = { aiBrowser: false, api: true, videoCover: true }
  const BROWSER: SendWays = { aiBrowser: true, api: false }
  const content = (extra: Partial<PostContent> = {}): PostContent => ({ title: null, text: 'Launch day', link: null, attachments: [clip], markup: 'legacy', postType: 'quick', videoAs: null, videoCover: cover, postForm: null, ...extra })
  /** The sketch of `platform`, the platform of the channel the post is written for; `ways`: what that channel's send ways say, when they are known. */
  const preview = (platform: string, extra: Partial<PostContent> = {}, ways?: SendWays): string =>
    renderToStaticMarkup(createElement(PostPreview, { content: content(extra), channelPlatform: platform, platforms: [platform], ticked: [platform], author: { name: 'vivaa', target: '' }, ways }))
  /** The notes of the sketch, as they are listed. */
  const notesOf = (markup: string): string => {
    const start = markup.indexOf('data-testid="post-notes"')
    return start < 0 ? '' : markup.slice(start, markup.indexOf('</ul>', start))
  }
  const posterOf = (markup: string): string | null => /data-testid="video-tile"[^>]*><img src="([^"]*)"/.exec(markup)?.[1] ?? null

  it('shows the cover as the picture of the post\'s one video before it plays', () => {
    const markup = preview('instagram', {}, API)
    expect(markup).toContain('data-testid="preview-video"')
    expect(posterOf(markup)).toBe(thumbOf('f1'))
    expect(markup).not.toContain(thumbOf('v1'))
  })

  it('shows the video\'s own frame when no cover was chosen', () => {
    const markup = preview('instagram', { videoCover: null }, API)
    expect(posterOf(markup)).toBe(thumbOf('v1'))
  })

  it('shows the cover on every platform the post is looked at as', () => {
    for (const platform of ['threads', 'facebook', 'telegram', 'x']) expect(posterOf(preview(platform)), platform).toBe(thumbOf('f1'))
  })

  it('does not put the cover on a video that stands among pictures: a cover is of a post of one video', () => {
    const markup = preview('telegram', { attachments: [clip, shot] })
    expect(markup).not.toContain(thumbOf('f1'))
    expect(markup).toContain(thumbOf('v1'))
    expect(notesOf(preview('threads', { attachments: [clip, shot] }))).not.toContain(NOTE('Threads'))
  })

  it('says Threads chooses the cover itself', () => {
    expect(notesOf(preview('threads'))).toContain(NOTE('Threads'))
    expect(notesOf(preview('threads', {}, { aiBrowser: false, api: true }))).toContain(NOTE('Threads'))
  })

  it('says nothing for an Instagram channel whose API is given the cover', () => {
    const markup = preview('instagram', {}, API)
    expect(markup).not.toContain('chooses the cover of the video itself')
  })

  it('says Instagram chooses the cover itself for a channel that works through the browser', () => {
    expect(notesOf(preview('instagram', {}, BROWSER))).toContain(NOTE('Instagram'))
    expect(notesOf(preview('instagram', {}, { aiBrowser: false, api: true }))).toContain(NOTE('Instagram'))
  })

  it('says Instagram chooses the cover itself for a Story', () => {
    expect(notesOf(preview('instagram', { postForm: 'story' }, { ...API, instagramMedia: true }))).toContain(NOTE('Instagram'))
  })

  it('says nothing for a platform whose API takes a cover while the channel\'s ways are not known yet', () => {
    for (const platform of ['instagram', 'facebook', 'pinterest', 'telegram']) expect(preview(platform), platform).not.toContain('chooses the cover of the video itself')
  })

  it('says nothing anywhere when no cover was chosen', () => {
    for (const platform of ['threads', 'instagram', 'facebook', 'x', 'linkedin']) {
      expect(preview(platform, { videoCover: null }), platform).not.toContain('chooses the cover of the video itself')
      expect(preview(platform, { videoCover: null }, BROWSER), platform).not.toContain('chooses the cover of the video itself')
    }
    expect(preview('instagram', { videoCover: null, postForm: 'story' }, { ...API, instagramMedia: true })).not.toContain('chooses the cover of the video itself')
  })
})

// ───────────────────────────── the article editor's form ─────────────────────────────

describe('the cover in the article editor\'s form', () => {
  let toInput: typeof DraftEditorModule.toInput
  let emptyForm: typeof DraftEditorModule.emptyForm
  beforeAll(async () => {
    ;({ toInput, emptyForm } = await import('../renderer/src/pages/review/DraftEditor'))
  })

  const form = (attachments: Attachment[], over: Partial<DraftEditorModule.DraftForm> = {}): DraftEditorModule.DraftForm => ({ ...emptyForm(true), title: 'Launch', text: 'Words', attachments, videoCover: cover, videoCoverFor: 'v1', ...over })

  it('starts with no cover, and sends none', () => {
    expect(emptyForm(true)).toMatchObject({ videoCover: null, videoCoverFor: null })
    expect(toInput({ ...emptyForm(true), attachments: [clip] }, true).videoCover).toBeNull()
  })

  it('is sent while the post is the one video it is a frame of, and not with a picture beside it', () => {
    expect(toInput(form([clip]), true).videoCover).toEqual(cover)
    expect(toInput(form([shot, clip]), true).videoCover).toBeNull()
    expect(toInput(form([clip]), false).videoCover).toEqual(cover)
  })

  it('is not sent with another video in its place', () => {
    expect(toInput(form([otherClip]), true).videoCover).toBeNull()
  })

  it('is not sent with a second video beside it', () => {
    expect(toInput(form([clip, otherClip]), true).videoCover).toBeNull()
  })

  it('is not sent with no video', () => {
    expect(toInput(form([]), true).videoCover).toBeNull()
    expect(toInput(form([shot]), true).videoCover).toBeNull()
  })

  it('is not sent when the form does not say which video it is of', () => {
    expect(toInput(form([clip], { videoCoverFor: null }), true).videoCover).toBeNull()
  })

  it('tells a video that is not in the library by its path', () => {
    const { mediaId: _mediaId, ...loose } = clip
    expect(toInput(form([loose], { videoCoverFor: loose.path }), true).videoCover).toEqual(cover)
    expect(toInput(form([loose], { videoCoverFor: 'v1' }), true).videoCover).toBeNull()
  })

  it('comes back when the video it is of is put back', () => {
    const away = form([otherClip])
    expect(toInput(away, true).videoCover).toBeNull()
    expect(toInput({ ...away, attachments: [clip] }, true).videoCover).toEqual(cover)
  })
})

// ───────────────────────────── the words of the frame taker ─────────────────────────────

describe('the refusal of a frame that could not be taken', () => {
  it('has Russian', async () => {
    const { CANNOT_TAKE_FRAME } = await import('../renderer/src/pictures/cover-frame')
    const russian = translateText(CANNOT_TAKE_FRAME, 'ru')
    expect(russian).not.toBe(CANNOT_TAKE_FRAME)
    expect(russian).toMatch(/[А-Яа-яЁё]/)
  })
})
