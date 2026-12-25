import { useState } from 'react'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { approvalStanding, type ApprovalStanding } from './approval'
import { DrawnVisuals, ScriptCard, SiteMaterial, VideoFacts } from './ApprovalCards'
import { ApprovalNote } from './ApprovalNote'
import { ConfirmMakeSheet } from './ConfirmMakeSheet'
import { useDesk } from './desk'
import { StageFoot } from './parts'
import { isSiteVisual } from './reel-view'

/** What the foot of the stage says beside its button: what the approval covers, or what comes after it. */
function footWords({ waiting, approved, lack, noVoice, local }: ApprovalStanding): string {
  if (waiting.length > 0) return 'You can approve once all visuals are approved.'
  if (!approved) return 'Your approval covers the script, the visuals, the screenshots and the recording shown here.'
  if (lack || noVoice) {
    return local
      ? 'This video does not need the video service, but the voice-over is required.'
      : 'The script and the visuals can be prepared now. This video needs both services with working keys.'
  }
  return local
    ? 'Before anything is sent you will see the price of the voice-over and who gets the text.'
    : 'Before anything is sent you will see the price and who gets what, for the video and for the voice-over.'
}

/** Everything the video is made of on one page: the owner approves it exactly as it is, then sees the price. */
export function ApprovalStage() {
  const { reel, services, act, busy } = useDesk()
  const [confirming, setConfirming] = useState(false)
  const standing = approvalStanding(reel, services)
  const { waiting, approved, lack, noVoice } = standing
  const drawn = reel.visuals.filter((visual) => !isSiteVisual(visual))
  return (
    <>
      <ApprovalNote standing={standing} />
      <div className="reel-with-side">
        <ScriptCard scenes={standing.scenes} />
        <aside className="stack">
          {drawn.length > 0 && <DrawnVisuals visuals={drawn} />}
          {reel.visuals.filter(isSiteVisual).map((visual) => (
            <SiteMaterial key={visual.id} visual={visual} />
          ))}
          <VideoFacts standing={standing} />
        </aside>
      </div>
      <StageFoot says={footWords(standing)}>
        {approved ? (
          <Button variant="primary" disabled={busy || lack !== null || noVoice || !services} onClick={() => setConfirming(true)} data-testid="reel-make">
            Make the video…
          </Button>
        ) : (
          <Button variant="primary" disabled={busy || waiting.length > 0} onClick={() => void act(() => call('reels.approve', { id: reel.id }))} data-testid="reel-approve">
            Approve the script and the visuals
          </Button>
        )}
      </StageFoot>
      {confirming && <ConfirmMakeSheet scope={{ kind: 'video' }} onClose={() => setConfirming(false)} />}
    </>
  )
}
