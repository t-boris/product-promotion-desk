import type { CSSProperties } from 'react'
import { awsS3PolicyJson, FILE_PLACE_GUIDES, NEON_STORAGE_NOTE, type FilePlaceGuide, type FilePlaceGuideId } from '../../../../shared/file-place-guides'
import type { GuideStep } from '../../../../shared/types'
import { Badge, Button, Hint, More, SegmentedControl } from '../../ui'
import { CopyButton } from '../channels/CopyButton'
import { PANEL } from './panel'

const CODE_BLOCK: CSSProperties = {
  margin: 0,
  padding: 'var(--space-2)',
  background: 'var(--surface-1)',
  borderRadius: 'var(--radius-sm)',
  border: '1px solid var(--line)',
  fontSize: 'var(--fs-small)',
  overflowX: 'auto'
}

/** The rights an Amazon key needs, ready to paste, for the bucket as it is typed now. */
function AwsPolicy({ bucket }: { bucket: string }) {
  const policyText = awsS3PolicyJson(bucket)
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }} data-testid="file-place-aws-policy">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <span className="small">
          <strong>Minimal AWS IAM inline policy</strong> (put/get/delete inside <code>/ppd/*</code> only):
        </span>
        <CopyButton text={policyText} label="Copy IAM policy JSON" testId="file-place-aws-policy-copy" />
      </div>
      <pre style={CODE_BLOCK}>
        {policyText}
      </pre>
    </div>
  )
}

/** One step of a guide; a step that is done on a page has the way there. */
function GuideStepItem({ step, name, busy, onOpen }: { step: GuideStep; /** The guide and the number of the step, for the test ids. */ name: string; busy: boolean; onOpen: (url: string) => void }) {
  const { url } = step
  return (
    <li>
      <span>{step.text}</span>
      {url && (
        <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
          <Button variant="secondary" onClick={() => onOpen(url)} disabled={busy} data-testid={`file-place-guide-open-${name}`}>
            {step.link ?? 'Open page'}
          </Button>
          <CopyButton text={url} label="Copy link" testId={`file-place-guide-copy-${name}`} />
        </div>
      )}
    </li>
  )
}

function GuidePanel({ guide, bucket, busy, onOpen }: { guide: FilePlaceGuide; bucket: string; busy: boolean; onOpen: (url: string) => void }) {
  return (
    <div className="stack" style={PANEL} data-testid={`file-place-guide-panel-${guide.id}`}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
        <strong>{guide.label}</strong>
        <Badge tone={guide.id === 'vercel_blob' ? 'good' : 'neutral'}>{guide.badge}</Badge>
      </div>
      <Hint>{guide.summary}</Hint>
      <ol className="guide-steps" data-testid={`file-place-guide-steps-${guide.id}`}>
        {guide.steps.map((step, index) => (
          <GuideStepItem key={step.text} step={step} name={`${guide.id}-${index}`} busy={busy} onOpen={onOpen} />
        ))}
      </ol>

      {guide.showAwsPolicy && <AwsPolicy bucket={bucket} />}
    </div>
  )
}

/** The step-by-step setup guides, one storage provider at a time. */
export function PlaceGuides({ guideId, onChoose, bucket, busy, onOpen }: { guideId: FilePlaceGuideId; onChoose: (id: FilePlaceGuideId) => void; bucket: string; busy: boolean; onOpen: (url: string) => void }) {
  const guide = FILE_PLACE_GUIDES.find((g) => g.id === guideId) ?? FILE_PLACE_GUIDES[0]!
  return (
    <More label="Step-by-step setup guides (Vercel Blob, Cloudflare R2, AWS S3, Backblaze)">
      <div className="stack" style={{ gap: 'var(--space-2)' }} data-testid="file-place-guides">
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
          <SegmentedControl<FilePlaceGuideId>
            label="Storage provider guide"
            name="file-place-guide"
            testIdPrefix="file-place-guide-"
            value={guideId}
            onChange={onChoose}
            options={[
              { value: 'vercel_blob', label: 'Vercel Blob' },
              { value: 'cloudflare_r2', label: 'Cloudflare R2' },
              { value: 'aws_s3', label: 'Amazon S3 (AWS)' },
              { value: 'backblaze_b2', label: 'Backblaze B2' }
            ]}
          />
        </div>

        <GuidePanel guide={guide} bucket={bucket} busy={busy} onOpen={onOpen} />

        <Hint data-testid="file-place-neon-note">{NEON_STORAGE_NOTE}</Hint>
      </div>
    </More>
  )
}
