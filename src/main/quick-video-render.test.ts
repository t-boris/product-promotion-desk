// The picture slot of the quick-post composer with a video (Reels, Facebook video), rendered to markup (the renderer has no test runner of its own; this file
// is compiled with the renderer, like channel-render.test.ts). What is asserted is what the owner sees: the third choice "Video" beside the card and the own
// picture, the empty slot that says how a video gets in, the chosen video, and what each ticked platform does with it. The application's transport is stubbed
// before the components are loaded; its answers never arrive, so the slot is shown as it is before the file dialog is known to exist.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { Attachment } from '../shared/types'
import type { PictureSlot as PictureSlotComponent } from '../renderer/src/pages/review/quick/PictureSlot'
import { chooseVideo, emptyQuickForm, type QuickForm } from '../renderer/src/pages/review/quick/quick-form'

let PictureSlot: typeof PictureSlotComponent

beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PictureSlot } = await import('../renderer/src/pages/review/quick/PictureSlot'))
})

const clip: Attachment = { name: 'launch-reel.mp4', path: '/data/media/v1.mp4', mime: 'video/mp4', sha256: 'cc', mediaId: 'v1' }

const slot = (form: QuickForm, platforms: string[], reelOffered = false): string =>
  renderToStaticMarkup(createElement(PictureSlot, { productId: 'p1', form, onChange: () => undefined, platforms, live: null, disabled: false, reelOffered }))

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
