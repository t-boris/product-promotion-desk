import type { PostOrigin } from '../../../../shared/studio'
import { Badge } from '../../ui'
import type { materialNote } from '../studio/material-view'
import { ANGLE_FORMAT_LABEL } from '../studio/workbench-view'

type MaterialNote = NonNullable<ReturnType<typeof materialNote>>

/** What a new post opened from the Studio is made from: the idea, the angle chosen for it, and what of the session's material is in the post. */
export function PublicationOrigin({ origin, material }: { origin: PostOrigin; material: MaterialNote | null }) {
  return (
    <div className="note post-idea" data-testid="post-from-idea">
      <div>
        <span className="muted small">From your idea</span> <strong data-no-i18n>{origin.title}</strong>
      </div>
      {origin.detail && <div data-no-i18n>{origin.detail}</div>}
      {origin.angle && <ChosenAngle angle={origin.angle} />}
      {material && <FromMaterial material={material} />}
      <div className="muted small">The AI writes the post from it: read it and change it before you save. The post you save is remembered on the idea in the Studio.</div>
    </div>
  )
}

function ChosenAngle({ angle }: { angle: NonNullable<PostOrigin['angle']> }) {
  return (
    <div className="post-idea-angle" data-testid="post-from-angle">
      <div>
        <span className="muted small">Chosen angle</span> <strong data-no-i18n>{angle.title}</strong> <Badge>{ANGLE_FORMAT_LABEL[angle.format]}</Badge>
      </div>
      <blockquote className="post-idea-hook" data-no-i18n>
        {angle.hook}
      </blockquote>
      <div data-no-i18n>{angle.sketch}</div>
    </div>
  )
}

function FromMaterial({ material }: { material: MaterialNote }) {
  return (
    <div data-testid="post-from-material">
      {material.placed && (
        <>
          <span className="muted small">From the material</span> <strong data-no-i18n>{material.placed}</strong>{' '}
        </>
      )}
      {material.lines.map((line) => (
        <span key={line} className="muted small">
          {line}{' '}
        </span>
      ))}
    </div>
  )
}
