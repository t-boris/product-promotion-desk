import { profileLine } from '../../../../shared/profile'
import type { Profile } from '../../../../shared/types'
import { Badge, Button, ObjectHeader } from '../../ui'
import type { ProfileStage } from './profile-draft'

/** Who the profile is and whether the owner approved it, as it is stored; "Change" opens the form of an approved one. */
export function ProfileHead({ profile, stage, onChange }: { profile: Profile; stage: ProfileStage; onChange: () => void }) {
  const isBusiness = profile.kind === 'business'
  return (
    <ObjectHeader
      title={profile.label}
      meta={
        <>
          <span data-testid={`profile-kind-badge-${profile.id}`}>
            <Badge tone={isBusiness ? 'info' : 'neutral'}>{isBusiness ? 'Business profile' : 'Personal profile'}</Badge>
          </span>
          <StageMark stage={stage} isBusiness={isBusiness} />
          <p data-testid={`profile-state-${profile.id}`}>
            {stage.hasPerson ? (
              <>
                <strong>{profileLine(profile, new Date())}</strong>
                {!stage.approved && <span className="muted"> · waits for your decision</span>}
              </>
            ) : (
              <span className="muted">
                {isBusiness
                  ? 'The AI proposes the official brand identity (brand name, handle, bio, website, brand avatar) from your product passport, and you decide.'
                  : 'The AI proposes the whole person (name, age, place, about-text, picture) from what the profile is for, and you decide.'}
              </span>
            )}
          </p>
        </>
      }
      actions={
        // The form is closed only for an approved person who is not being changed.
        stage.open ? undefined : (
          <Button onClick={onChange} data-testid={`profile-edit-${profile.id}`}>
            Change
          </Button>
        )
      }
    />
  )
}

function StageMark({ stage, isBusiness }: { stage: ProfileStage; isBusiness: boolean }) {
  if (!stage.hasPerson) {
    return (
      <span className="dot-line">
        <span className="dot" aria-hidden="true" />
        {isBusiness ? 'No brand identity yet' : 'No person yet'}
      </span>
    )
  }
  if (!stage.approved) return <Badge tone="warn">Proposed</Badge>
  return (
    <span className="dot-line">
      <span className="dot good" aria-hidden="true" />
      Approved
    </span>
  )
}
