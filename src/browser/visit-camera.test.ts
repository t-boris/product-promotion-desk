import { describe, expect, it } from 'vitest'
import { checkFrames, SecretGate, type SecretCheck, type SecretState, type WatchedFrame } from './password-watch'
import { VisitRecorder } from './visit-recorder'

const answer = (more: object = {}): object => ({ password: false, painted: true, muteShown: 0, muteHidden: 0, ...more })
const frame = (value: unknown, parent: WatchedFrame | null = null): WatchedFrame => ({
  parent,
  executeJavaScript: () => {
    if (value === 'gone') throw new Error('Render frame was disposed')
    return value === 'silent' ? new Promise(() => undefined) : Promise.resolve(value)
  }
})

describe('whether a password field is on the page', () => {
  const state = async (frames: WatchedFrame[]): Promise<SecretState> => (await checkFrames(frames, Date.now, 20)).state

  it('is asked of every frame', async () => {
    const main = frame(answer())
    expect(await state([main])).toBe('clear')
    expect(await state([main, frame(answer(), main)])).toBe('clear')
    expect(await state([main, frame(answer({ password: true }), main)])).toBe('password')
  })

  it('is not known when a frame does not say', async () => {
    const main = frame(answer())
    for (const other of ['gone', 'silent', undefined]) expect(await state([main, frame(other, main)]), String(other)).toBe('unknown')
    expect(await state([frame('gone')])).toBe('unknown')
    expect(await state([frame(answer({ muteShown: 1 }))])).toBe('unknown')
    expect(await state([])).toBe('unknown')
  })

  it('lets a frame be silent only when its page says it runs no scripts and is out of view', async () => {
    const main = frame(answer({ muteHidden: 1 }))
    const mute = frame('gone', main)
    expect(await state([main, mute, frame('gone', mute)])).toBe('clear')
    expect(await state([main, mute, frame('gone', main)])).toBe('unknown')
  })

  it('opens the camera only after the page was clear for a moment', () => {
    const at = (time: number, said: SecretState, painted = true): SecretCheck => ({ state: said, painted, startedAt: time, endedAt: time + 5 })
    const gate = new SecretGate()
    expect(gate.note(at(0, 'clear')).opened).toBe(false)
    expect(gate.note(at(200, 'password')).opened).toBe(false)
    expect(gate.note(at(300, 'clear')).opened).toBe(false)
    expect(gate.note(at(600, 'clear')).opened).toBe(false)
    expect(gate.note(at(700, 'clear')).opened).toBe(true)
    gate.shut()
    expect(gate.note(at(1000, 'clear', false)).opened).toBe(false)
    expect(gate.note(at(2000, 'clear', false)).opened).toBe(false)
    expect(gate.note(at(2600, 'clear', false)).opened).toBe(true)
  })
})

describe('the recording of a visit', () => {
  function film(): { recorder: VisitRecorder; kept: string[]; at(ms: number, said?: SecretState): void; picture(ms: number, data: string): void } {
    let now = 0
    const kept: string[] = []
    const recorder = new VisitRecorder('/film', () => undefined, undefined, () => now, async (_path, bytes) => void kept.push(bytes.toString()))
    return {
      recorder,
      kept,
      at: (ms, state = 'clear') => {
        now = ms
        recorder.checked({ state, painted: true, startedAt: ms, endedAt: ms })
      },
      picture: (ms, data) => {
        now = ms
        recorder.picture(Buffer.from(data).toString('base64'), ms)
      }
    }
  }

  it('keeps a picture only when the page was clear before it and after it', async () => {
    const { recorder, kept, at, picture } = film()
    recorder.start()
    at(0)
    at(400)
    picture(450, 'home')
    at(500)
    picture(550, 'the password')
    at(600, 'password')
    picture(650, 'the password')
    at(700)
    picture(800, 'still the page before')
    at(1100)
    picture(1150, 'inside')
    at(1200)
    await recorder.written()
    expect(kept).toEqual(['home', 'inside'])
    // From 400 to 500 and from 1100 on: the time of the password is not in the recording.
    expect(recorder.recordedMs()).toBe(200)
  })

  it('keeps nothing of a time in which the page gave no answer', async () => {
    const { recorder, kept, at, picture } = film()
    recorder.start()
    at(0)
    at(400)
    picture(500, 'who knows')
    at(900, 'unknown')
    at(1500)
    await recorder.written()
    expect(kept).toEqual([])
  })

  it('leaves no gap for a pause and gives a still end its length', async () => {
    const { recorder, at, picture } = film()
    recorder.start()
    at(0)
    at(400)
    picture(410, 'a')
    at(1400)
    at(1410)
    recorder.pause()
    picture(3000, 'in the pause')
    recorder.start()
    at(5000)
    at(5400)
    picture(5420, 'b')
    at(5500)
    at(6400)
    await recorder.written()
    expect(recorder.recordedMs()).toBe(2010)
    const frames = recorder.frames()
    expect(frames.at(-1)?.atMs).toBe(2000)
    expect(frames.at(-1)?.path).toBe(frames.at(-2)?.path)
  })
})
