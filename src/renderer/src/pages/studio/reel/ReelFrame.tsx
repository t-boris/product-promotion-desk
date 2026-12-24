import type { CSSProperties, ReactNode } from 'react'
import { useReelPicture } from './use-reel-picture'
import { frameWidth, keptPart, type Size } from './reel-view'
import { useDesk } from './desk'
import type { ReelFile, ReelShape, ReelVisual, VisitStep } from '../../../../../shared/reel'
import { REEL_SIZE, VISIT_WINDOW } from '../../../../../shared/reel'

const percent = (part: number): string => `${Math.round(part * 1000) / 10}%`

/** The bright part of a cropped picture: what stays in the video. The rest is under a veil. */
export function KeptPart({ part }: { part: { x: number; y: number; width: number; height: number } | null }) {
  if (!part) return null
  return <span className="reel-keep" style={{ left: percent(part.x), top: percent(part.y), width: percent(part.width), height: percent(part.height) }} aria-hidden="true" data-testid="reel-keep" />
}

/** A frame of a shape, never wider than its place; what it holds lies over it. */
export function ReelFrame({ size, height, className = '', children }: { size: Size; height: number; className?: string; children?: ReactNode }) {
  const style: CSSProperties = { width: `${frameWidth(height, size)}px`, aspectRatio: `${size.width} / ${size.height}` }
  return (
    <span className={`reel-frame ${className}`} style={style}>
      {children}
    </span>
  )
}

/** Words in the middle of a frame that has no picture. */
export const FrameWords = ({ children }: { children: ReactNode }) => <span className="reel-over">{children}</span>

/** A picture of the video's files in a frame, with the part that stays marked when the shape of the video crops it. */
export function ReelPicture({ file, stamp, size, height, name, kept = null }: { file: ReelFile; stamp: string | null; size: Size; height: number; /** Who or what is in it, for a reader who does not see it: the owner's or the AI's own words. */ name: string; kept?: ReturnType<typeof keptPart> }) {
  const { reel } = useDesk()
  // Twice the size on the screen, for a sharp picture; in steps, so that the same picture is not kept in many sizes.
  const url = useReelPicture(reel.id, file, stamp, height > 280 ? 960 : height > 120 ? 640 : 240)
  return (
    <ReelFrame size={size} height={height}>
      {url ? <img className="reel-art" src={url} alt={name} translate="no" /> : url === null ? <FrameWords>No picture</FrameWords> : null}
      {url !== null && <KeptPart part={kept} />}
    </ReelFrame>
  )
}

/** A screenshot of the site as it was captured; `shape` marks what stays when the video has another shape, on the way the frame goes over it (`way`). */
export function ShotPicture({ step, height, shape = null, way }: { step: VisitStep; height: number; shape?: ReelShape | null; way?: Pick<ReelVisual, 'move' | 'focus'> }) {
  const { reel } = useDesk()
  const size = step.shot ?? VISIT_WINDOW[reel.visit?.shape ?? '9:16']
  return <ReelPicture file={{ kind: 'shot', step: step.n }} stamp={reel.visit?.startedAt ?? null} size={size} height={height} name={step.title} kept={keptPart(size, shape, way)} />
}

/** A visual as a picture; until it has a size of its own the frame has the shape of the video. */
export function VisualPicture({ visual, height }: { visual: ReelVisual; height: number }) {
  const { reel } = useDesk()
  const size = visual.width && visual.height ? { width: visual.width, height: visual.height } : REEL_SIZE[reel.shape ?? '9:16']
  return <ReelPicture file={{ kind: 'visual', visualId: visual.id }} stamp={visual.picture} size={size} height={height} name={visual.name} kept={keptPart(size, reel.shape, visual.source === 'screenshot' ? visual : undefined)} />
}
