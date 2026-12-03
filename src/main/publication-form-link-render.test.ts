// The post form never fills in a link of its own, and each sketch names the account and shows the link of its own platform's channel. Before 0.129.1
// the form put the site's address, tagged for the channel it was opened on, into the post, so every channel's version carried that one channel's
// tags, and every sketch named that channel's account (the owner's report of 2026-12-03). The core now gives each version its own channel's address,
// and the preview shows each platform's own from the core's answer about the channels (`postGroups.channels`).

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GroupChannelOption, Product } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { PublicationForm as PublicationFormComponent } from '../renderer/src/pages/review/PublicationForm'
import type { DraftEditor as DraftEditorComponent } from '../renderer/src/pages/review/DraftEditor'

/** A product whose site address the application adds to posts, tagged for each channel (DEC-044). */
const PRODUCT = { id: 'p1', name: 'Vivaa', websiteUrl: 'https://vivaa.ai/', addSiteLink: true, tagSiteLink: true } as Product
/** What the core answers about the channels: none until a test says. */
const answers: { channels: GroupChannelOption[] | undefined } = { channels: undefined }
vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  const answer = (method: string): unknown =>
    method === 'products.list' ? [PRODUCT] : method === 'products.get' ? PRODUCT : method === 'postGroups.channels' ? answers.channels : undefined
  return { ...real, useQuery: (method: string) => ({ data: answer(method), error: null, loading: false, reload: () => undefined }) }
})

let PublicationForm: typeof PublicationFormComponent
let DraftEditor: typeof DraftEditorComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PublicationForm } = await import('../renderer/src/pages/review/PublicationForm'))
  ;({ DraftEditor } = await import('../renderer/src/pages/review/DraftEditor'))
})
beforeEach(() => {
  answers.channels = undefined
})

const THREADS_LINK = 'https://vivaa.ai/?utm_source=threads&utm_medium=social&utm_campaign=vivaallc'
const row = (channelId: string, platform: string, accountName: string, link: string | null): GroupChannelOption => ({
  channelId,
  platform,
  target: `${platform} target`,
  accountLabel: `Vivaa · ${platform}`,
  accountName,
  link,
  fits: true,
  reason: '',
  suggested: false
})

/** The form opened on channel `c1` of `platform`, whose author the screen names "The form". */
const form = (platform: string) =>
  renderToStaticMarkup(
    createElement(PublicationForm, { productId: 'p1', channelId: 'c1', platform, author: { name: 'The form', target: 'facebook.com-1463573286846963' }, onCreated: () => undefined, onCancel: () => undefined })
  )

describe('the post form and the site link', () => {
  it('opens with no link of its own: no channel\'s tags are written into the post or shown in the sketch', () => {
    for (const platform of ['threads', 'facebook', 'instagram']) {
      const markup = form(platform)
      expect(markup, platform).not.toContain('utm_source=')
      expect(markup, platform).not.toContain('vivaa.ai')
    }
    // The picture post's sketch is drawn (so the absence above is not an empty screen): before the core answers, it names the form's account.
    expect(form('threads')).toContain('The form')
  })

  it('names in the sketch the account of the channel and shows its own link, from the core\'s answer', () => {
    answers.channels = [row('c1', 'threads', 'vivaallc', THREADS_LINK), row('c2', 'facebook', 'VIVAA', 'https://vivaa.ai/?utm_source=facebook&utm_campaign=x')]
    const markup = form('threads')
    expect(markup).toContain('vivaallc')
    expect(markup).toContain('utm_campaign=vivaallc')
    expect(markup).not.toContain('The form')
    expect(markup).not.toContain('utm_source=facebook')
  })

  it('names the channel\'s account in the article form\'s sketch too', () => {
    const voices = { x: { author: { name: 'vivaa_on_x', target: 'x.com/vivaa' }, link: 'https://vivaa.ai/?utm_source=x&utm_campaign=vivaa' } }
    const draft = { title: 'Launch', text: 'We are open today.', link: '', attachments: [], markup: 'markdown' as const, flair: null, topicTag: '' }
    const markup = renderToStaticMarkup(
      createElement(DraftEditor, {
        form: draft,
        onChange: () => undefined,
        withTitle: true,
        disabled: false,
        draft: null,
        post: { productId: 'p1', platform: 'x', author: { name: 'The form', target: 'x' }, voices, waysOf: 'c1', platforms: ['x'] }
      } as never)
    )
    expect(markup).toContain('vivaa_on_x')
    expect(markup).toContain('utm_source=x')
    expect(markup).not.toContain('The form')
  })
})
