// The looks at a page after the press that publishes: what counts as "the site is still sending", and when the wait ends.

import { describe, expect, it } from 'vitest'
import type { BrowserPage } from '../ports'
import { SENDING_POLL_MS, SENDING_QUIET_GAP_MS, hasVideo, lookAtSending, markComposerScript, parseSendingLook, sendingNeedle, sendingProbeScript, waitForSending, type SendingLook } from './post-sending'

const QUIET: SendingLook = { busy: [], done: null, textShown: false }
const BUSY: SendingLook = { busy: ['progressbar'], done: null, textShown: false }

/** A wait over scripted looks (the last one repeats); a look given as an error is a page that cannot be read. */
async function wait(looks: (SendingLook | null | Error)[], boundMs = 60_000, signal = new AbortController().signal) {
  let at = 0
  const told: number[] = []
  const result = await waitForSending({
    look: async () => {
      const look = looks[Math.min(at, looks.length - 1)]
      at += 1
      if (look instanceof Error) throw look
      return look
    },
    sleep: async () => undefined,
    signal,
    boundMs,
    waiting: (ms) => void told.push(ms)
  })
  return { result, looks: at, told }
}

describe('when the wait ends', () => {
  it('after two looks in a row that show nothing that sends, the second one a short moment after the first', async () => {
    const { result, looks, told } = await wait([QUIET])
    expect(result).toMatchObject({ state: 'finished', waitedMs: SENDING_QUIET_GAP_MS })
    expect(looks).toBe(2)
    // Nobody is told of a wait that is only the confirming look.
    expect(told).toEqual([])
  })

  it('a quiet look between two busy ones does not end it: the two must follow each other', async () => {
    const { result, looks } = await wait([BUSY, QUIET, BUSY, QUIET, QUIET])
    expect(result).toMatchObject({ state: 'finished', waitedMs: 2 * SENDING_POLL_MS + 2 * SENDING_QUIET_GAP_MS })
    expect(looks).toBe(5)
  })

  it('at once on a done sign, whatever else the page shows', async () => {
    expect((await wait([{ busy: ['composer-open'], done: 'words', textShown: false }])).result).toMatchObject({ state: 'finished', waitedMs: 0, signs: ['done'] })
  })

  it('at once when the approved text is shown outside every form and nothing sends; not while something does', async () => {
    expect((await wait([{ busy: [], done: null, textShown: true }])).result).toMatchObject({ state: 'finished', waitedMs: 0 })
    const { result, looks } = await wait([{ busy: ['text-in-field'], done: null, textShown: true }, QUIET, QUIET])
    expect(looks).toBe(3)
    expect(result.state).toBe('finished')
  })

  it('as still sending when the bound passes and the page still shows it, with the signs for the log', async () => {
    const { result, told } = await wait([{ busy: ['words', 'percent'], done: null, textShown: false }], 9000)
    expect(result).toEqual({ state: 'still_sending', waitedMs: 9000, boundMs: 9000, signs: ['words', 'percent'] })
    expect(told).toEqual([0, 3000, 6000])
  })

  it('as stopped when the owner stops the mission, before another look', async () => {
    const abort = new AbortController()
    abort.abort()
    expect((await wait([BUSY], 60_000, abort.signal)).looks).toBe(0)
  })

  it('a page that cannot be read once is looked at again; three times in a row ends the wait as unreadable', async () => {
    const once = await wait([BUSY, new Error('between two documents'), null, QUIET, QUIET])
    expect(once.result.state).toBe('finished')
    expect(once.looks).toBe(5)
    expect((await wait([new Error('the page is gone')])).result).toMatchObject({ state: 'unreadable' })
  })
})

describe('what one look reads', () => {
  it('takes only the signs it knows from the page, and nothing that is not an answer', () => {
    expect(parseSendingLook({ busy: ['words', 'made up', 7], done: 'words', textShown: true })).toEqual({ busy: ['words'], done: 'words', textShown: true })
    expect(parseSendingLook({ busy: [], done: 'anything' })).toEqual({ busy: [], done: null, textShown: false })
    expect(parseSendingLook(undefined)).toBeNull()
    expect(parseSendingLook({ done: null })).toBeNull()
  })

  it('counts the approved text still sitting in a field on the screen, and not in a hidden input a site mirrors it into', async () => {
    const page = (held: unknown): BrowserPage => ({ read: async (script: string) => (script.includes('ppd-sending') ? { busy: [], done: null, textShown: false } : held) }) as unknown as BrowserPage
    const needle = sendingNeedle({ text: 'Glad it helps. I work on Natal Mystic.', title: null })
    expect((await lookAtSending(page([{ ref: 'e1', text: 'Glad  it helps. I work on Natal Mystic.', field: 'textarea comment' }]), needle))?.busy).toEqual(['text-in-field'])
    expect((await lookAtSending(page([{ ref: null, text: 'Glad it helps. I work on Natal Mystic.', field: 'input hidden body' }]), needle))?.busy).toEqual([])
    expect((await lookAtSending(page([{ ref: 'e1', text: 'Somebody else is typing here', field: 'textarea comment' }]), needle))?.busy).toEqual([])
    expect((await lookAtSending(page([]), needle))?.busy).toEqual([])
  })

  it('looks for the first line of the approved text that can be told from any other, else the title, else nothing', () => {
    expect(sendingNeedle({ text: 'Hi!\nA short film about the  chart of the week.\nMore.', title: null })).toBe('a short film about the chart of the week.')
    expect(sendingNeedle({ text: '', title: 'Which natal chart app is best?' })).toBe('which natal chart app is best?')
    expect(sendingNeedle({ text: 'Hi', title: null })).toBeNull()
    expect(sendingNeedle({ text: 'x'.repeat(200), title: null })).toHaveLength(60)
  })

  it('knows a post with a video by the names the application gave the files', () => {
    expect(hasVideo({ attachments: [{ name: 'picture-1.png', path: '', sha256: '' }, { name: 'video-1.mp4', path: '', sha256: '' }] })).toBe(true)
    expect(hasVideo({ attachments: [{ name: 'picture-1.png', path: '', sha256: '' }] })).toBe(false)
    expect(hasVideo({})).toBe(false)
  })
})

describe('the words of a page, as the look reads them', () => {
  // The patterns live in the page script; they are taken out of it here so that the vocabulary is tested as it is sent.
  const script = sendingProbeScript('needle')
  const pattern = (name: string): RegExp => {
    const source = new RegExp(`const ${name} = /(.+)/i;`).exec(script)?.[1]
    if (!source) throw new Error(`no ${name} in the script`)
    return new RegExp(source.replace(/\\\\/g, '\\'), 'i')
  }
  const BUSY_WORDS = pattern('BUSY')
  const PERCENT = pattern('PERCENT')
  const DONE = pattern('DONE')

  it.each(['Posting', 'Posting…', 'Sharing', 'Uploading 40%', 'Processing...', 'Publishing', 'Uploading video', 'Your reel is being processed', 'Your video is still uploading…', 'Публикуется…', 'Загрузка 12%'])('"%s" says the site is still sending', (line) => {
    expect(BUSY_WORDS.test(line)).toBe(true)
  })

  it.each(['40%', '7 %', 'Uploaded 40%', '40% uploaded'])('"%s" is a progress in percent', (line) => {
    expect(PERCENT.test(line)).toBe(true)
  })

  it.each(['Your post has been shared.', 'Reel shared', 'Posted', 'Your reel was published', 'Your comment was posted.', 'Опубликовано'])('"%s" says the site has finished', (line) => {
    expect(DONE.test(line)).toBe(true)
  })

  it.each(['Sharing options', 'Posting rules', 'Processing times for visas', 'Share', 'Post', 'Posts', 'Published', 'Shared with Public', '50% off everything today', 'Posted by u/someone'])('"%s" says neither', (line) => {
    expect(BUSY_WORDS.test(line) || PERCENT.test(line) || DONE.test(line)).toBe(false)
  })

  it('is one script for every site: it reads, and names no platform', () => {
    expect(script).toContain('ppd-sending')
    expect(script).not.toMatch(/facebook|instagram|reddit|threads/i)
    expect(script).not.toMatch(/\.click\(|\.submit\(|location\s*=|\.remove\(/)
  })

  it('marks only a modal dialog as the composer, by the label of the pressed control', () => {
    const mark = markComposerScript('e12"]; alert(1); //')
    expect(mark).toContain('[data-ppd-ref="e12alert1"]')
    expect(mark).toContain("closest('[role=dialog],[aria-modal=true],dialog')")
  })
})
