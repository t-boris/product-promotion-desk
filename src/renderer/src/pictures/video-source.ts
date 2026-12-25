// A video of the library, played in the window. The window loads nothing it is not given (its CSP), so the video comes through the API in pieces
// (`media.read`) and becomes a Blob, played by its `blob:` address. Each piece joins the Blob as it comes, so the window holds one piece at a time
// beside it. It is loaded when the owner presses play, once for every screen that shows it (the composer's slot and the preview share it), and let
// go a minute after the last one stops showing it, or at once when another video is loaded: only the videos on the screen are kept in memory.

import { call } from '../hooks'

/** A video larger than this is not loaded into the window (it is held in memory while it plays). */
export const MAX_PLAY_BYTES = 300 * 1024 * 1024
/** How long a video nobody shows stays loaded, in case it is shown again (the owner switches the preview's platform). */
const KEEP_MS = 60_000

export type PieceReader = (id: string, offset: number) => Promise<{ base64: string; total: number }>

export const TOO_LARGE_TO_PLAY = 'This video is too large to play here (over 300 MB). It is sent as it is.'
export const CANNOT_PLAY = 'This video cannot be played here: the window does not play its format. It is sent as it is.'
export const LOADING_THE_VIDEO = 'Loading the video…'
export const PLAY_THE_VIDEO = 'Play the video'
/** Said to nobody: the screens that asked for the video stopped showing it before it was loaded. */
const NOBODY_WAITS = 'Nobody waits for this video any more.'

/** The bytes of base64 text. */
export function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i)
  return bytes
}

/** How a load goes: what share of the video has come (0 to 1), and whether anyone still waits for it. */
export interface LoadWatch {
  wanted: () => boolean
  progress: (share: number) => void
}
const NO_WATCH: LoadWatch = { wanted: () => true, progress: () => undefined }

/**
 * The whole video as a Blob of `mime`, its pieces read in order until its end. Refused after the first piece when the video is too large, and stopped
 * between pieces when nobody waits for it any more.
 */
export async function readVideo(id: string, mime: string, read: PieceReader, watch: LoadWatch = NO_WATCH): Promise<Blob> {
  let video = new Blob([], { type: mime })
  let total = Number.POSITIVE_INFINITY
  while (video.size < total) {
    const piece = await read(id, video.size)
    // Asked after each piece: the screen that pressed play holds the video by the time the first piece comes back.
    if (!watch.wanted()) throw new Error(NOBODY_WAITS)
    total = piece.total
    if (total > MAX_PLAY_BYTES) throw new Error(TOO_LARGE_TO_PLAY)
    const bytes = bytesOf(piece.base64)
    // A file that became shorter while it was read ends here instead of asking forever.
    if (bytes.length === 0) break
    video = new Blob([video, bytes], { type: mime })
    watch.progress(total > 0 ? Math.min(1, video.size / total) : 1)
  }
  return video
}

/** How much of a loading video has come, in percent, once anything has and until all has. */
export const loadedPercent = (share: number): number | null => (share > 0 && share < 1 ? Math.round(share * 100) : null)

/** Said when the window cannot show a loaded video's picture: its format is not one it plays, or only its sound is (the picture is 0 wide). */
export const pictureProblem = (videoWidth: number): string | null => (videoWidth > 0 ? null : CANNOT_PLAY)

const readFromLibrary: PieceReader = (id, offset) => call('media.read', { id, offset })

interface Loaded {
  url: Promise<string>
  users: number
  timer: ReturnType<typeof setTimeout> | null
  /** The share of the video that has come, and the screens told of it. */
  share: number
  watchers: Set<(share: number) => void>
}
const loaded = new Map<string, Loaded>()

/** A screen's hold on a loaded video: its address, how its load goes (`watch`, until the hold is let go), and the one call that lets it go. */
export interface VideoHold {
  url: Promise<string>
  watch: (listener: (share: number) => void) => void
  release: () => void
}

function drop(id: string, entry: Loaded): void {
  if (entry.timer) clearTimeout(entry.timer)
  if (loaded.get(id) === entry) loaded.delete(id)
  void entry.url.then((url) => URL.revokeObjectURL(url)).catch(() => undefined)
}

/** Lets every loaded video go at once: a test starts from none. */
export function forgetVideos(): void {
  for (const [id, entry] of [...loaded]) drop(id, entry)
}

/** The last screen let the video go: a minute later its memory is given back, unless a screen shows it again. */
function letGo(id: string, entry: Loaded): void {
  entry.users = Math.max(0, entry.users - 1)
  if (entry.users > 0 || loaded.get(id) !== entry) return
  entry.timer = setTimeout(() => {
    if (entry.users === 0) drop(id, entry)
  }, KEEP_MS)
}

/** Starts loading a video and keeps it among the loaded ones. */
function startLoading(id: string, mime: string, read: PieceReader): Loaded {
  // Videos nobody shows any more give their memory back before another one is loaded.
  for (const [other, idle] of [...loaded]) if (idle.users === 0) drop(other, idle)
  const created: Loaded = { url: Promise.resolve(''), users: 0, timer: null, share: 0, watchers: new Set() }
  const watch: LoadWatch = {
    wanted: () => created.users > 0,
    progress: (share) => {
      created.share = share
      for (const listener of created.watchers) listener(share)
    }
  }
  created.url = readVideo(id, mime, read, watch).then((video) => URL.createObjectURL(video))
  // A video that could not be loaded is asked for again next time.
  created.url.catch(() => {
    if (loaded.get(id) === created) loaded.delete(id)
  })
  loaded.set(id, created)
  return created
}

/** Holds a video of the library for a screen, loading it the first time; the hold is let go by its own `release` (a second call does nothing). */
export function holdVideo(id: string, mime: string, read: PieceReader = readFromLibrary): VideoHold {
  const held = loaded.get(id) ?? startLoading(id, mime, read)
  if (held.timer) clearTimeout(held.timer)
  held.timer = null
  held.users += 1
  let released = false
  let listener: ((share: number) => void) | null = null
  return {
    url: held.url,
    watch: (told) => {
      if (released) return
      // One listener per hold: a second one takes the place of the first.
      if (listener) held.watchers.delete(listener)
      listener = told
      held.watchers.add(told)
      told(held.share)
    },
    release: () => {
      if (released) return
      released = true
      if (listener) held.watchers.delete(listener)
      letGo(id, held)
    }
  }
}

/** What a place that plays a video shows: its frame, the video loading, the video itself, or why it does not play. */
export type PlayState = { at: 'idle' } | { at: 'loading'; share: number } | { at: 'ready'; url: string } | { at: 'failed'; message: string }

/**
 * What a place shows now: the state it last had, when it belongs to the video the place shows; otherwise the new video's frame. Another video in the
 * same place starts from its frame at once, so not one frame of the video before is drawn.
 */
export const shownState = (shown: { id: string; state: PlayState }, mediaId: string): PlayState => (shown.id === mediaId ? shown.state : { at: 'idle' })

export interface Playback {
  /** The owner pressed play; a second press while it loads does nothing. */
  play: () => void
  /** The window could not play the loaded video (its format): it is let go, and the reason said. */
  failed: (message: string) => void
  /** The place stopped showing the video (it was left, or shows another one): nothing it asked for reaches it any more. */
  stop: () => void
}

/**
 * Plays a video in a place of a screen: `place.current` plays it until the returned call stops it (the place is left, or shows another video), so
 * the video it held is let go. The screen's effect is this call.
 */
export function bindPlayback(id: string, mime: string, show: (state: PlayState) => void, place: { current: Playback | null }, hold: (id: string, mime: string) => VideoHold = holdVideo): () => void {
  const mine = createPlayback(id, mime, show, hold)
  place.current = mine
  return () => mine.stop()
}

/** The playing of one video in one place, apart from the screen so that every turn (pressed twice, left while loading, failed) is tested. */
export function createPlayback(id: string, mime: string, show: (state: PlayState) => void, hold: (id: string, mime: string) => VideoHold = holdVideo): Playback {
  let current: VideoHold | null = null
  let stopped = false
  const letGo = (): void => {
    current?.release()
    current = null
  }
  // What a hold brings counts only while it is the current one: the place may have been left, or have failed, before it came.
  const listenTo = (mine: VideoHold): void => {
    const showIfCurrent = (state: PlayState): void => {
      if (current === mine) show(state)
    }
    mine.watch((share) => showIfCurrent({ at: 'loading', share }))
    mine.url.then(
      (url) => showIfCurrent({ at: 'ready', url }),
      (error: unknown) => {
        if (current !== mine) return
        letGo()
        show({ at: 'failed', message: error instanceof Error ? error.message : String(error) })
      }
    )
  }
  return {
    play: () => {
      if (current || stopped) return
      const mine = hold(id, mime)
      current = mine
      show({ at: 'loading', share: 0 })
      listenTo(mine)
    },
    failed: (message) => {
      if (stopped) return
      letGo()
      show({ at: 'failed', message })
    },
    stop: () => {
      stopped = true
      letGo()
    }
  }
}
