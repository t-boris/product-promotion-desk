// A video played in the window: it comes through the API in pieces and becomes a Blob, loaded once for every screen showing it and let go a minute
// after the last one stops (`renderer/src/pictures/video-source.ts`). The reader is a stand-in for `media.read`; the timers are Vitest's.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import type * as VideoSource from '../renderer/src/pictures/video-source'

let source: typeof VideoSource

beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  source = await import('../renderer/src/pictures/video-source')
})

afterEach(() => {
  // Each test starts with no video loaded: the module keeps them, as the window does.
  source.forgetVideos()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

// The window's code has no Node `Buffer`: bytes are plain arrays here.
const text = (words: string): Uint8Array => new TextEncoder().encode(words)
const base64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes))

/** A video of `bytes` read `piece` bytes at a time; `claims` is the size it says it has (a file that became shorter claims more). */
function library(bytes: Uint8Array, piece: number, claims = bytes.length) {
  const asked: number[] = []
  const read = async (_id: string, offset: number) => {
    asked.push(offset)
    return { base64: base64(bytes.subarray(offset, offset + piece)), total: claims }
  }
  return { read, asked }
}

describe('reading a video in pieces', () => {
  it('reads from where the last piece ended to the end, and the Blob is the video, of its type', async () => {
    const { read, asked } = library(text('0123456789'), 4)
    const shares: number[] = []
    const video = await source.readVideo('v', 'video/mp4', read, { wanted: () => true, progress: (share) => shares.push(share) })
    expect(asked).toEqual([0, 4, 8])
    expect(await video.text()).toBe('0123456789')
    expect(video.type).toBe('video/mp4')
    // How much has come is told after each piece.
    expect(shares).toEqual([0.4, 0.8, 1])
  })

  it('stops at an empty piece instead of asking forever (the file became shorter)', async () => {
    const { read, asked } = library(text('0123456789'), 4, 20)
    expect(await (await source.readVideo('v', 'video/mp4', read)).text()).toBe('0123456789')
    expect(asked).toEqual([0, 4, 8, 10])
  })

  it('refuses a video larger than the window plays after its first piece, and reads one exactly as large', async () => {
    const { read, asked } = library(text('0123'), 4, source.MAX_PLAY_BYTES + 1)
    await expect(source.readVideo('v', 'video/mp4', read)).rejects.toThrow(source.TOO_LARGE_TO_PLAY)
    expect(asked).toEqual([0])
    // The stand-in has 4 bytes: the read ends at its empty piece instead of reading 300 MB.
    expect((await source.readVideo('v', 'video/mp4', library(text('0123'), 4, source.MAX_PLAY_BYTES).read)).size).toBe(4)
  })

  it('says how much has come while it loads, once anything has and until all has', () => {
    expect(source.loadedPercent(0)).toBeNull()
    expect(source.loadedPercent(0.42)).toBe(42)
    expect(source.loadedPercent(1)).toBeNull()
  })

  it('has its words in Russian too', () => {
    for (const words of [source.TOO_LARGE_TO_PLAY, source.CANNOT_PLAY, source.LOADING_THE_VIDEO, source.PLAY_THE_VIDEO, `${source.PLAY_THE_VIDEO}: reel.mp4`]) {
      expect(translateText(words, 'ru'), words).not.toBe(words)
    }
  })

  it('says the window cannot play a video whose picture it cannot show (only its sound, as a ProRes MOV with sound)', () => {
    expect(source.pictureProblem(0)).toBe(source.CANNOT_PLAY)
    expect(source.pictureProblem(1080)).toBeNull()
  })

  it('turns base64 back into the bytes it was made from', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128])
    expect(Array.from(source.bytesOf(base64(bytes)))).toEqual(Array.from(bytes))
  })
})

describe('a video loaded for the screens that show it', () => {
  // Every test uses its own video ids: the loaded videos are kept by the module, as in the window.
  it('is loaded once for every screen showing it, and let go a minute after the last one stops', async () => {
    vi.useFakeTimers()
    const made = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-a')
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const { read, asked } = library(text('reel bytes'), 4)
    const slot = source.holdVideo('a', 'video/mp4', read)
    const preview = source.holdVideo('a', 'video/mp4', read)
    expect(await slot.url).toBe('blob:video-a')
    expect(await preview.url).toBe('blob:video-a')
    expect(asked).toEqual([0, 4, 8])
    expect(made).toHaveBeenCalledTimes(1)
    expect((made.mock.calls[0][0] as Blob).type).toBe('video/mp4')
    expect((made.mock.calls[0][0] as Blob).size).toBe(10)
    slot.release()
    // A second release of the same hold does not let the other screen's hold go.
    slot.release()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(revoked).not.toHaveBeenCalled()
    preview.release()
    await vi.advanceTimersByTimeAsync(59_000)
    expect(revoked).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(revoked).toHaveBeenCalledWith('blob:video-a')
    // Shown again after it was let go, it is read again.
    await source.holdVideo('a', 'video/mp4', read).url
    expect(asked).toEqual([0, 4, 8, 0, 4, 8])
  })

  it('stays loaded when it is shown again within the minute (the preview switched platform)', async () => {
    vi.useFakeTimers()
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-b')
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const { read, asked } = library(text('bb'), 4)
    const first = source.holdVideo('b', 'video/mp4', read)
    await first.url
    first.release()
    await vi.advanceTimersByTimeAsync(30_000)
    await source.holdVideo('b', 'video/mp4', read).url
    await vi.advanceTimersByTimeAsync(120_000)
    expect(revoked).not.toHaveBeenCalled()
    expect(asked).toEqual([0])
  })

  it('gives back the memory of a video nobody shows before another one is loaded', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => `blob:${(blob as Blob).size}`)
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const old = source.holdVideo('old', 'video/mp4', library(text('old'), 8).read)
    expect(await old.url).toBe('blob:3')
    old.release()
    const shown = source.holdVideo('shown', 'video/mp4', library(text('shown'), 8).read)
    await shown.url
    const next = source.holdVideo('next', 'video/mp4', library(text('next video'), 8).read)
    await next.url
    await Promise.resolve()
    // The video nobody shows is let go at once; the one still shown is kept.
    expect(revoked).toHaveBeenCalledWith('blob:3')
    expect(revoked).not.toHaveBeenCalledWith('blob:5')
    shown.release()
    next.release()
  })

  it('tells each screen how much has come, from where the load is, and stops telling a screen that let it go', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-p')
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const read = async (_id: string, offset: number) => {
      if (offset > 0) await gate
      return { base64: base64(text('0123456789').subarray(offset, offset + 5)), total: 10 }
    }
    const first = source.holdVideo('progress', 'video/mp4', read)
    const second = source.holdVideo('progress', 'video/mp4', read)
    const toFirst: number[] = []
    const toSecond: number[] = []
    first.watch((share) => toFirst.push(share))
    await new Promise((resolve) => setTimeout(resolve, 0))
    // A screen that comes in during the load is told where it is.
    second.watch((share) => toSecond.push(share))
    first.release()
    release()
    await second.url
    expect(toFirst).toEqual([0, 0.5])
    expect(toSecond).toEqual([0.5, 1])
    second.release()
  })

  it('tells one listener per hold (a second takes the place of the first), and none once the hold is let go', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-w')
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const read = async (_id: string, offset: number) => {
      if (offset > 0) await gate
      return { base64: base64(text('0123456789').subarray(offset, offset + 5)), total: 10 }
    }
    const hold = source.holdVideo('watched', 'video/mp4', read)
    const other = source.holdVideo('watched', 'video/mp4', read)
    const first: number[] = []
    const second: number[] = []
    const late: number[] = []
    hold.watch((share) => first.push(share))
    hold.watch((share) => second.push(share))
    other.release()
    other.watch((share) => late.push(share))
    release()
    await hold.url
    expect(first).toEqual([0])
    expect(second.at(-1)).toBe(1)
    expect(late).toEqual([])
    hold.release()
  })

  it('stops reading when every screen that asked for it stopped showing it before it was loaded', async () => {
    const { read, asked } = library(text('0123456789'), 4)
    const hold = source.holdVideo('left', 'video/mp4', read)
    hold.release()
    await expect(hold.url).rejects.toThrow()
    // One piece was on its way; no other was asked for.
    expect(asked).toEqual([0])
  })

  it('asks again next time when the video could not be loaded', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-c')
    let fail = true
    const read = async (_id: string, offset: number) => {
      if (fail) throw new Error('The file of "c.mp4" is not in the library folder any more.')
      return { base64: base64(text('cc').subarray(offset)), total: 2 }
    }
    const failed = source.holdVideo('c', 'video/mp4', read)
    await expect(failed.url).rejects.toThrow('not in the library folder')
    failed.release()
    fail = false
    const again = source.holdVideo('c', 'video/mp4', read)
    expect(await again.url).toBe('blob:video-c')
    again.release()
  })
})

describe('what a place shows', () => {
  it('shows the state it had for the video it shows, and the frame of another video put in its place', () => {
    expect(source.shownState({ id: 'a', state: { at: 'ready', url: 'blob:a' } }, 'a')).toEqual({ at: 'ready', url: 'blob:a' })
    expect(source.shownState({ id: 'a', state: { at: 'ready', url: 'blob:a' } }, 'b')).toEqual({ at: 'idle' })
  })
})

describe('playing a video in one place', () => {
  /** A stand-in for `holdVideo`: each hold's address is settled by the test, and its release is counted. */
  function holds() {
    const made: { settle: (url: string) => void; fail: (error: Error) => void; tell: (share: number) => void; released: number }[] = []
    const hold = (): VideoSource.VideoHold => {
      let settle: (url: string) => void = () => undefined
      let fail: (error: Error) => void = () => undefined
      const url = new Promise<string>((resolve, reject) => {
        settle = resolve
        fail = reject
      })
      const entry = { settle, fail, tell: (_share: number) => undefined as void, released: 0 }
      made.push(entry)
      return { url, watch: (listener) => (entry.tell = listener), release: () => (entry.released += 1) }
    }
    return { hold, made }
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('shows the frame, then "loading" when play is pressed, then the video', async () => {
    const { hold, made } = holds()
    const shown: VideoSource.PlayState[] = []
    const playback = source.createPlayback('v', 'video/mp4', (state) => shown.push(state), hold)
    playback.play()
    // Pressed again while it loads: nothing more is loaded.
    playback.play()
    expect(made).toHaveLength(1)
    made[0].tell(0.5)
    made[0].settle('blob:v')
    await tick()
    expect(shown).toEqual([{ at: 'loading', share: 0 }, { at: 'loading', share: 0.5 }, { at: 'ready', url: 'blob:v' }])
  })

  it('shows nothing more once the place stopped showing the video while it loaded, and lets it go', async () => {
    const { hold, made } = holds()
    const shown: VideoSource.PlayState[] = []
    const playback = source.createPlayback('v', 'video/mp4', (state) => shown.push(state), hold)
    playback.play()
    playback.stop()
    made[0].tell(0.5)
    made[0].settle('blob:v')
    await tick()
    expect(shown).toEqual([{ at: 'loading', share: 0 }])
    expect(made[0].released).toBe(1)
    // A place that stopped does not start again.
    playback.play()
    expect(made).toHaveLength(1)
  })

  it('says why a video could not be loaded, and loads it again when play is pressed again', async () => {
    const { hold, made } = holds()
    const shown: VideoSource.PlayState[] = []
    const playback = source.createPlayback('v', 'video/mp4', (state) => shown.push(state), hold)
    playback.play()
    made[0].fail(new Error(source.TOO_LARGE_TO_PLAY))
    await tick()
    expect(shown.at(-1)).toEqual({ at: 'failed', message: source.TOO_LARGE_TO_PLAY })
    expect(made[0].released).toBe(1)
    playback.play()
    expect(made).toHaveLength(2)
  })

  it('says nothing more once the place stopped showing the video, even that the player refused it', async () => {
    const { hold } = holds()
    const shown: VideoSource.PlayState[] = []
    const playback = source.createPlayback('v', 'video/mp4', (state) => shown.push(state), hold)
    playback.play()
    playback.stop()
    playback.failed(source.CANNOT_PLAY)
    expect(shown).toEqual([{ at: 'loading', share: 0 }])
  })

  it('is bound to a place of a screen until the place stops showing it, and the video it held is then let go', async () => {
    const { hold, made } = holds()
    const shown: VideoSource.PlayState[] = []
    const place: { current: VideoSource.Playback | null } = { current: null }
    const stop = source.bindPlayback('v', 'video/mp4', (state) => shown.push(state), place, hold)
    place.current?.play()
    expect(made).toHaveLength(1)
    stop()
    expect(made[0].released).toBe(1)
    made[0].settle('blob:v')
    await tick()
    expect(shown).toEqual([{ at: 'loading', share: 0 }])
  })

  it('says the window cannot play the video when the player refuses it, and lets the loaded video go', async () => {
    const { hold, made } = holds()
    const shown: VideoSource.PlayState[] = []
    const playback = source.createPlayback('v', 'video/quicktime', (state) => shown.push(state), hold)
    playback.play()
    made[0].settle('blob:v')
    await tick()
    playback.failed(source.CANNOT_PLAY)
    expect(shown.at(-1)).toEqual({ at: 'failed', message: source.CANNOT_PLAY })
    expect(made[0].released).toBe(1)
  })
})
