import type { CSSProperties } from 'react'

/**
 * The box of a video's frame of `ratio` (width over height): `height` tall at most, and never wider than where it is put. Its width is set, not "as
 * wide as there is room": inside a box sized by its text (the Threads and Telegram sketches) a frame would otherwise shrink to the width of the text.
 */
export const frameBox = (ratio: number, height: number): CSSProperties => ({ aspectRatio: String(ratio), width: `${Math.round(height * ratio)}px`, maxWidth: '100%' })
