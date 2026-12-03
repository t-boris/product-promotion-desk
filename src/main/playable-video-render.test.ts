// A video that plays where it is shown (`PlayableVideo`), drawn in each state of its playing: the frame to press, loading, the video itself, and
// why it does not play. The playing is a stand-in (`usePlayback`); its logic is tested in video-source.test.ts.

import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as VideoSource from '../renderer/src/pictures/video-source'
import type { PlayableVideo as PlayableVideoComponent } from '../renderer/src/pictures/PlayableVideo'

const playback = { state: { at: 'idle' } as VideoSource.PlayState, play: vi.fn(), failed: vi.fn() }
vi.mock('../renderer/src/pictures/use-playback', () => ({ usePlayback: () => playback }))

let PlayableVideo: typeof PlayableVideoComponent
let source: typeof VideoSource
beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ PlayableVideo } = await import('../renderer/src/pictures/PlayableVideo'))
  source = await import('../renderer/src/pictures/video-source')
})
beforeEach(() => {
  playback.state = { at: 'idle' }
  playback.play.mockClear()
  playback.failed.mockClear()
})

const props = { mediaId: 'v1', mime: 'video/mp4', name: 'reel.mp4', poster: null, whole: true }
const draw = (extra: { bytes?: number } = {}): string => renderToStaticMarkup(createElement(PlayableVideo, { ...props, ...extra }))
/** The first element of a drawn tree that `test` takes (the component is called as a function: its hook is a stand-in). */
function find(node: ReactNode, test: (element: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = find(child as ReactNode, test)
      if (found) return found
    }
    return null
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null
  if (test(node)) return node
  return find(node.props.children as ReactNode, test)
}
const videoElement = () => find(PlayableVideo(props), (element) => element.type === 'video')

describe('a video that plays where it is shown', () => {
  it('is its frame, a button named for the video, until play is pressed; the press plays it', () => {
    const markup = draw()
    expect(markup).toContain('aria-label="Play the video: reel.mp4"')
    expect(markup).not.toContain('<video')
    const press = find(PlayableVideo(props), (element) => element.props['data-testid'] === 'video-play')?.props.onClick as () => void
    press()
    expect(playback.play).toHaveBeenCalledTimes(1)
  })

  it('says it is loading, shows how much has come without reading each number out, and cannot be pressed again meanwhile', () => {
    playback.state = { at: 'loading', share: 0.42 }
    const markup = draw()
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*data-testid="video-play"/)
    expect(markup).toContain('role="status" data-testid="video-play-note">Loading the video…<span aria-hidden="true"> 42%</span></span>')
    playback.state = { at: 'loading', share: 0 }
    expect(draw()).toContain('data-testid="video-play-note">Loading the video…</span>')
  })

  it('is the video itself once loaded, played from its blob address with the system\'s controls', () => {
    playback.state = { at: 'ready', url: 'blob:x' }
    const markup = draw()
    expect(markup).toContain('<video src="blob:x" controls=""')
    // It starts at once: play was pressed already (React writes the attribute in either case).
    expect(markup).toMatch(/<video[^>]*autoplay=""/i)
    expect(markup).not.toContain('data-testid="video-play"')
  })

  it('says the window cannot play it when the player refuses its format, or shows no picture of it', () => {
    playback.state = { at: 'ready', url: 'blob:x' }
    ;(videoElement()?.props.onError as () => void)()
    expect(playback.failed).toHaveBeenLastCalledWith(source.CANNOT_PLAY)
    playback.failed.mockClear()
    const loaded = videoElement()?.props.onLoadedMetadata as (event: { currentTarget: { videoWidth: number } }) => void
    loaded({ currentTarget: { videoWidth: 1080 } })
    expect(playback.failed).not.toHaveBeenCalled()
    loaded({ currentTarget: { videoWidth: 0 } })
    expect(playback.failed).toHaveBeenCalledWith(source.CANNOT_PLAY)
  })

  it('says why it does not play, at once', () => {
    playback.state = { at: 'failed', message: source.CANNOT_PLAY }
    expect(draw()).toContain(`role="alert" data-testid="video-play-note">${source.CANNOT_PLAY}<`)
  })

  it('offers no play for a video larger than the window loads, and says so; one exactly at the limit plays', () => {
    const tooLarge = draw({ bytes: source.MAX_PLAY_BYTES + 1 })
    expect(tooLarge).not.toContain('data-testid="video-play"')
    expect(tooLarge).toContain(source.TOO_LARGE_TO_PLAY)
    expect(draw({ bytes: source.MAX_PLAY_BYTES })).toContain('data-testid="video-play"')
  })
})
