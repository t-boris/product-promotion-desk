// The preview of a post for several channels names, on each platform, the account of that platform's own ticked channel and carries that channel's
// own link. The owner's report of 2026-12-03: the form opened on "Facebook Boris" named "Boris Marenko" in every sketch while the Vivaa channels were
// ticked, and every version carried Facebook's link, so the post looked as if it went out under the wrong account.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { PostContent } from '../shared/post-format'
import type { GroupChannelOption } from '../shared/types'
import type * as Hooks from '../renderer/src/hooks'
import type { PostPreview as PostPreviewComponent } from '../renderer/src/pages/review/PostPreview'
import { previewVoices } from '../renderer/src/pages/review/quick/preview-model'

vi.mock('../renderer/src/hooks', async (importOriginal) => {
  const real = await importOriginal<typeof Hooks>()
  return { ...real, useQuery: () => ({ data: undefined, error: null, loading: false, reload: () => undefined }) }
})

let PostPreview: typeof PostPreviewComponent
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PostPreview } = await import('../renderer/src/pages/review/PostPreview'))
})

const FACEBOOK_LINK = 'https://vivaa.ai/?utm_source=facebook&utm_medium=social&utm_campaign=facebook.com-1463573286846963'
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
const ROWS = [row('boris', 'facebook', 'Boris Marenko', 'https://vivaa.ai/?utm_source=facebook&utm_medium=social&utm_campaign=boris'), row('fb', 'facebook', 'VIVAA', FACEBOOK_LINK), row('th', 'threads', 'vivaallc', THREADS_LINK), row('ig', 'instagram', 'vivaallc', 'https://vivaa.ai/')]
const CONTENT: PostContent = { title: null, text: 'We are open!\n\nhttps://vivaa.ai/', link: null, attachments: [], markup: 'legacy', postType: 'quick' }

/** The sketch of `platform` as the form shows it, opened on the "Facebook Boris" channel with the Vivaa channels ticked. */
const sketch = (platform: string, chosen = ['fb', 'th', 'ig']) =>
  renderToStaticMarkup(
    createElement(PostPreview, {
      content: CONTENT,
      channelPlatform: platform,
      platforms: [platform],
      ticked: ['facebook', 'threads', 'instagram'],
      author: { name: 'Boris Marenko', target: 'Facebook Boris' },
      voices: previewVoices(ROWS, chosen)
    })
  )

describe('the preview of a post for several channels', () => {
  it('names the account of the ticked channel of the platform shown, not the one the form was opened on', () => {
    expect(sketch('facebook')).toContain('VIVAA')
    expect(sketch('facebook')).not.toContain('Boris Marenko')
    expect(sketch('threads')).toContain('vivaallc')
    expect(sketch('threads')).not.toContain('Boris Marenko')
  })

  it('carries the link of that channel, once: the address in the words gets its tags', () => {
    const threads = sketch('threads')
    expect(threads).toContain(THREADS_LINK.replace(/&/g, '&amp;'))
    expect(threads).not.toContain('utm_source=facebook')
    expect(threads.split('https://vivaa.ai/').length - 1).toBe(1)
    expect(sketch('facebook')).toContain(FACEBOOK_LINK.replace(/&/g, '&amp;'))
    // Instagram prints no address: the caption ends with "Link in bio" and the sketch says the address typed in it will not open.
    const instagram = sketch('instagram')
    expect(instagram).toContain('Link in bio')
    expect(instagram).toContain('Instagram does not make an address in a caption clickable: put the link in the profile.')
  })

  it('with the channel the form was opened on still ticked, names that one; before the channels are known, the form\'s own author', () => {
    // The channel's own row (its account and its tags), not the form's author, who here has another name.
    const own = renderToStaticMarkup(
      createElement(PostPreview, { content: CONTENT, channelPlatform: 'facebook', platforms: ['facebook'], author: { name: 'The form', target: 'x' }, voices: previewVoices(ROWS, ['boris', 'th']) })
    )
    expect(own).toContain('Boris Marenko')
    expect(own).toContain('utm_campaign=boris')
    expect(previewVoices(undefined, ['fb'])).toEqual({})
    const html = renderToStaticMarkup(createElement(PostPreview, { content: CONTENT, channelPlatform: 'threads', platforms: ['threads'], author: { name: 'The form', target: 'x' } }))
    expect(html).toContain('The form')
  })

  it('never names another channel\'s account for the form\'s own channel that cannot post now (it is not among the rows)', () => {
    const voices = previewVoices(ROWS, ['gone', 'th'], { channelId: 'gone', platform: 'facebook' })
    expect(voices.facebook).toBeUndefined()
    // The owner's case: the form's own channel unticked, another of its platform ticked: that one is named.
    expect(previewVoices(ROWS, ['fb', 'th'], { channelId: 'gone', platform: 'facebook' }).facebook?.author.name).toBe('VIVAA')
    expect(voices.threads?.author.name).toBe('vivaallc')
    const html = renderToStaticMarkup(createElement(PostPreview, { content: CONTENT, channelPlatform: 'facebook', platforms: ['facebook'], author: { name: 'The form', target: 'x' }, voices }))
    expect(html).toContain('The form')
    expect(html).not.toContain('VIVAA')
  })
})

describe('who speaks on each platform (previewVoices)', () => {
  it('is the first ticked channel of the platform, in the order ticked, else the product\'s first channel of it (a look only)', () => {
    expect(previewVoices(ROWS, ['fb', 'boris']).facebook?.author.name).toBe('VIVAA')
    expect(previewVoices(ROWS, ['boris', 'fb']).facebook?.author.name).toBe('Boris Marenko')
    const look = previewVoices(ROWS, ['th'])
    expect(look.threads).toEqual({ author: { name: 'vivaallc', target: 'threads target' }, link: THREADS_LINK })
    expect(look.facebook?.author.name).toBe('Boris Marenko')
    expect(look.instagram?.link).toBe('https://vivaa.ai/')
  })
})
