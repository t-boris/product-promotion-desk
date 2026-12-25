import type { PostFormInfo } from '../../../../shared/api'
import type { Id } from '../../../../shared/types'
import { flairChoices, offeredFlair } from '../../../../shared/flair'
import type { Blocked } from '../../assist/block'
import { useQuery } from '../../hooks'
import { Badge, Button, ErrorNote, Hint } from '../../ui'
import { canAskFor, useFlairProposal, type FlairPost, type FlairProposal } from './use-flair-proposal'

/**
 * The Flair line of a post for a community that has flairs (Reddit): a list filled from the community's own flairs, never typed. The AI proposes the flair
 * from the post (once, when the line first shows for a community that requires one and the post has none; and when the owner presses), the owner may change
 * it, and the flair that stands here is the one the application chooses on the site and the approval covers. A platform that has no such form shows nothing.
 */
export function PostFlair({
  channelId,
  value,
  onChange,
  title,
  text,
  disabled,
  blocked
}: {
  channelId: Id
  value: string | null
  onChange: (flair: string | null) => void
  title: string
  text: string
  disabled: boolean
  blocked: Blocked | null
}) {
  const form = useQuery('channels.postForm', { channelId }, [])
  const data = form.data
  const post: FlairPost = { value, title, text, disabled, blocked }
  const proposal = useFlairProposal({ channelId, post, form: data, onChange })

  if (!data || !data.supported) return null
  const held = value !== null ? offeredFlair(data.flairs, value) ?? value : null
  const choose = (flair: string | null): void => {
    proposal.forget()
    onChange(flair)
  }

  return (
    <div className="field flair-field" data-testid="draft-flair-field">
      <FlairHead channelId={channelId} required={data.flairRequired} proposal={proposal} canAsk={!proposal.busy && canAskFor(post, data)} />
      {data.problem !== null ? (
        <FlairsUnread problem={data.problem} required={data.flairRequired} held={held} onRetry={form.reload} />
      ) : (
        <FlairSelect channelId={channelId} form={data} held={held} onChoose={choose} disabled={disabled} />
      )}
      <FlairNotes form={data} held={held} proposal={proposal} />
    </div>
  )
}

/** The name of the line, whether the community requires a flair, and the button that asks the AI for one. */
function FlairHead({ channelId, required, proposal, canAsk }: { channelId: Id; required: boolean; proposal: FlairProposal; canAsk: boolean }) {
  const label = proposal.busy ? 'Thinking…' : 'Choose with AI'
  return (
    <div className="field-head">
      <span className="flair-head-left">
        <label className="field-label" htmlFor={`flair-${channelId}`}>
          Flair
        </label>
        {required && <Badge>required by the community</Badge>}
      </span>
      <Button variant="secondary" onClick={proposal.propose} disabled={!canAsk} data-testid="draft-flair-ai" aria-label={`${label}: Flair`}>
        {label}
      </Button>
    </div>
  )
}

/** In place of the list when the community's flairs could not be read: why, the way to try again, and the flair the post already has. */
function FlairsUnread({ problem, required, held, onRetry }: { problem: string; required: boolean; held: string | null; onRetry: () => void }) {
  return (
    <div className="flair-problem" data-testid="draft-flair-problem">
      <Hint tone="warn">
        The community's flairs could not be read now ({problem}).{required ? '' : ' The post can still be written.'}
      </Hint>
      <Button variant="quiet" onClick={onRetry} data-testid="draft-flair-retry">
        Try again
      </Button>
      {held !== null && <span className="small">Chosen: {held}</span>}
    </div>
  )
}

/** The community's own flairs, to choose from. */
function FlairSelect({ channelId, form, held, onChoose, disabled }: { channelId: Id; form: PostFormInfo; held: string | null; onChoose: (flair: string | null) => void; disabled: boolean }) {
  return (
    <select id={`flair-${channelId}`} className="input" value={held ?? ''} disabled={disabled} onChange={(e) => onChoose(e.target.value === '' ? null : e.target.value)} data-testid="draft-flair">
      <option value="">{form.flairRequired ? 'Choose a flair…' : 'No flair'}</option>
      {flairChoices(form.flairs, held).map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </select>
  )
}

/** What is said under the list: that the AI chose this flair, that it found none, or that the community refuses a post without one. */
function FlairNotes({ form, held, proposal }: { form: PostFormInfo; held: string | null; proposal: FlairProposal }) {
  const { proposed, none, busy, error } = proposal
  const missing = form.flairRequired && held === null && form.problem === null
  return (
    <>
      {held !== null && held === proposed && (
        <span className="hint" data-testid="draft-flair-proposed">
          The AI chose this one from the community's list. Change it if it does not fit.
        </span>
      )}
      {none && (
        <span className="hint" role="status" data-testid="draft-flair-none">
          The AI found no flair that fits. Choose one yourself.
        </span>
      )}
      {missing && !busy && !none && <span className="hint">This community refuses a post without a flair.</span>}
      <ErrorNote error={error} />
    </>
  )
}
