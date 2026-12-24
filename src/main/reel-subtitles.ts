// Draws the subtitles of an AI video as transparent pictures of the video's own size (the video program has no letters of its own). The drawing is a
// canvas in a page nobody sees: a web contents without a window, sandboxed, in a session that keeps nothing, which loads nothing from anywhere.

import { WebContentsView } from 'electron'
import type { SubtitleDrawer } from '../core/ports'

const PAGE = 'data:text/html;charset=utf-8,%3C!doctype%20html%3E%3Ctitle%3Esubtitles%3C%2Ftitle%3E'
const DRAW_TIMEOUT_MS = 20_000

/** Runs in the page: the words in at most three lines, white on a dark plate, inside the lower safe part of the frame. */
export function drawScript(text: string, size: { width: number; height: number }): string {
  return `(() => {
  const text = ${JSON.stringify(text)}, W = ${size.width}, H = ${size.height}
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d')
  const max = W * (W > H ? 0.7 : 0.84)
  let font = Math.round(Math.min(W, H) * 0.052), lines = []
  const wrap = (max) => {
    g.font = '600 ' + font + 'px -apple-system, "Helvetica Neue", Arial, sans-serif'
    lines = ['']
    for (const word of text.split(/\\s+/)) {
      const next = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + word : word
      if (lines[lines.length - 1] && g.measureText(next).width > max) lines.push(word)
      else lines[lines.length - 1] = next
    }
  }
  wrap(max)
  while (font > 14 && (lines.length > 3 || lines.some((line) => g.measureText(line).width > max))) { font -= 2; wrap(max) }
  // Lines of about the same length: no single word is left on a line of its own.
  for (let narrow = max, rows = lines.length; rows > 1 && narrow > max / 3; narrow -= font / 2) { wrap(narrow); if (lines.length > rows || lines.some((line) => g.measureText(line).width > max)) { wrap(narrow + font / 2); break } }
  const row = font * 1.42, pad = font * 0.45
  // Above the place where the apps lay their own buttons and captions over a tall video.
  const bottom = H * (H > W * 1.5 ? 0.8 : 0.93)
  g.textAlign = 'center'; g.textBaseline = 'middle'
  lines.forEach((line, i) => {
    const y = bottom - (lines.length - i - 0.5) * row, w = g.measureText(line).width + pad * 2
    g.fillStyle = 'rgba(0,0,0,0.72)'; g.beginPath(); g.roundRect((W - w) / 2, y - row / 2, w, row + 1, font * 0.22); g.fill()
    g.fillStyle = '#fff'; g.fillText(line, W / 2, y + font * 0.04)
  })
  return canvas.toDataURL('image/png')
})()`
}

export const drawSubtitle: SubtitleDrawer = async (text, size) => {
  const view = new WebContentsView({ webPreferences: { partition: 'ppd-subtitles', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false } })
  const contents = view.webContents
  let timer: NodeJS.Timeout | undefined
  try {
    contents.on('will-navigate', (event) => event.preventDefault())
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    const drawing = (async () => {
      await contents.loadURL(PAGE)
      return (await contents.executeJavaScript(drawScript(text, size), false)) as unknown
    })()
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The subtitles could not be drawn in time.')), DRAW_TIMEOUT_MS)
    })
    const url = await Promise.race([drawing, late])
    if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,')) throw new Error('The subtitles could not be drawn.')
    return Buffer.from(url.slice('data:image/png;base64,'.length), 'base64')
  } finally {
    clearTimeout(timer)
    if (!contents.isDestroyed()) contents.close()
  }
}
