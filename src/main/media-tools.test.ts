// The frame of a video the system makes for the screen (`ElectronMediaTools.poster`). QuickLook makes a frame of the video's own shape inside the box
// it is asked for, but says the image is the box's size: written as a data URL it would be stretched to the box (a 202 × 360 frame became
// 360 × 360). Electron is a stand-in here, with the image QuickLook gives.

import { beforeEach, describe, expect, it, vi } from 'vitest'

const thumbnail = vi.fn()
vi.mock('electron', () => ({
  app: {},
  BrowserWindow: {},
  dialog: {},
  shell: {},
  nativeImage: { createThumbnailFromPath: (...args: unknown[]) => thumbnail(...args) }
}))

const { ElectronMediaTools } = await import('./media-tools')

/** The image QuickLook gives: its bytes as made (`toPNG`), and a stretched copy (`toDataURL`). */
const image = (empty = false) => ({ isEmpty: () => empty, toPNG: () => Buffer.from('frame as made'), toDataURL: () => 'data:image/png;base64,STRETCHED' })

describe('the frame of a video', () => {
  // In braces: a function returned from beforeEach is called after the test as its cleanup (mockReset returns the stand-in itself).
  beforeEach(() => {
    thumbnail.mockReset()
  })

  it('is the frame QuickLook made, in its own shape, asked for within a square of the side', async () => {
    thumbnail.mockResolvedValue(image())
    expect(await new ElectronMediaTools().poster('/m/reel.mp4', 'video/mp4', 360)).toBe(`data:image/png;base64,${Buffer.from('frame as made').toString('base64')}`)
    expect(thumbnail).toHaveBeenCalledWith('/m/reel.mp4', { width: 360, height: 360 })
  })

  it('is none when QuickLook makes none, fails, or for a WebM video (QuickLook does not read one)', async () => {
    thumbnail.mockResolvedValue(image(true))
    expect(await new ElectronMediaTools().poster('/m/reel.mp4', 'video/mp4', 360)).toBeNull()
    thumbnail.mockImplementation(async () => {
      throw new Error('QuickLook failed.')
    })
    expect(await new ElectronMediaTools().poster('/m/reel.mp4', 'video/mp4', 360)).toBeNull()
    thumbnail.mockClear()
    expect(await new ElectronMediaTools().poster('/m/clip.webm', 'video/webm', 360)).toBeNull()
    expect(thumbnail).not.toHaveBeenCalled()
  })
})
