import type { Finding, FindingComment } from '../../../../shared/types'
import { Button } from '../../ui'
import { OpenChannelBrowser } from '../channels/OpenChannelBrowser'
import { FullReply } from './FullReply'
import { ReplyActions } from './ReplyActions'
import { ReplyOutcome } from './ReplyOutcome'
import { ReplyWriter } from './ReplyWriter'
import { byHand, placeLabel, type Place } from './reply-composer'
import { useReplyWindow } from './useReplyWindow'

/**
 * The reply window under a post: the AI writes the comment for the place the owner picked, the owner changes the text or says what to change ("shorter",
 * "no link") and asks again, as many rounds as they like. The AI proposes. Nothing is posted until the owner presses a button, and each button is the
 * owner's own decision about this exact text: Send now (the AI opens the post in the account's browser and types the text, exactly as it stands, at the place
 * the owner picked), Schedule (the application does the same at the time the owner chose) or Edit in full (the card every draft has, for a picture, a link or
 * formatting). Copy stays for the owner who would rather do it by hand. What a community's rules say never stops a press and is never shown (DEC-050).
 *
 * `initialWish` is a wish the window opens with (the explanation of a post offers "Write a reply from this"): the first round is asked with it instead of an
 * empty one. It is only a request for text; nothing is sent because of it.
 */
export function ReplyComposer({ finding, place, comments, initialWish = '', onClose }: { finding: Finding; place: Place; comments: FindingComment[]; initialWish?: string; onClose: () => void }) {
  const reply = useReplyWindow({ finding, place, comments, initialWish })
  const { presses } = reply
  const where = placeLabel(place, finding.author, comments)
  return (
    <div className="reply-composer" data-testid="reply-composer" data-place={String(place)}>
      <div className="reply-composer-head">
        <strong>Reply to {where}</strong>
        <Button variant="quiet" onClick={onClose} data-testid="reply-close">
          Close
        </Button>
      </div>
      {presses.fullId !== null ? (
        <FullReply opportunityId={presses.fullId} onBack={reply.backFromFull} />
      ) : (
        <>
          <ReplyWriter reply={reply} />
          <ReplyActions
            byHand={byHand(presses.result)}
            plannedLine={reply.plannedLine}
            working={presses.working || reply.asking.busy}
            stopped={reply.stopped}
            posting={presses.posting}
            onSend={presses.post}
            onSchedule={presses.plan}
            onCancelPlan={presses.cancelPlan}
            onEditFull={presses.openFull}
            onCopy={reply.copy}
            copyDisabled={reply.text.trim() === ''}
            openPost={<OpenChannelBrowser channelId={finding.channelId} url={reply.comment?.url || finding.url} label="Open post" testId="reply-open-post" fallbackUrl={finding.url} />}
          />
          <ReplyOutcome reply={reply} where={where} />
        </>
      )}
    </div>
  )
}
