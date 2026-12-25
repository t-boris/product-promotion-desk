import { QUICK_ANGLE_MAX, type QuickAngle, type QuickTopic } from '../../../../shared/quick-ai'
import { Button, Hint } from '../../ui'
import { AddressLink } from '../AddressLink'
import type { LookView } from './look-around'

/** The answer of a look: one message in words, or the topics the AI saw with the angle it proposes. "Hide" takes the topics away. */
export function LookAroundResult({ view, channelId, onHide }: { view: LookView; channelId: string; onHide: () => void }) {
  if (view.kind === 'message') {
    return (
      <Hint tone={view.tone === 'warn' ? 'warn' : undefined} data-testid="look-message" data-state={view.state}>
        {view.text}
      </Hint>
    )
  }
  return (
    <div className="look-result" data-testid="look-result">
      <ul className="look-topics" data-testid="look-topics">
        {view.topics.map((topic, index) => (
          <TopicRow key={`${index}-${topic.topic}`} topic={topic} channelId={channelId} />
        ))}
      </ul>
      {view.searched && <span className="hint">{view.searched}</span>}
      {view.note && (
        <Hint tone="warn" data-testid="look-note">
          {view.note}
        </Hint>
      )}
      <ProposedAngle angle={view.angle} />
      <div className="row">
        <Button variant="quiet" onClick={onHide} data-testid="look-hide">
          Hide
        </Button>
      </div>
    </div>
  )
}

function TopicRow({ topic, channelId }: { topic: QuickTopic; channelId: string }) {
  return (
    <li>
      <strong>{topic.topic}</strong>
      <span>{topic.what}</span>
      {topic.url && (
        <AddressLink className="small" url={topic.url} channelId={channelId}>
          Open the page
        </AddressLink>
      )}
    </li>
  )
}

function ProposedAngle({ angle }: { angle: QuickAngle | null }) {
  if (!angle) return <span className="hint">The AI could not form an angle from this. Read it and write your own.</span>
  return (
    <div className="look-angle" data-testid="look-angle">
      <span className="field-label">A way into your own post, if you want one</span>
      <textarea className="input" rows={2} readOnly value={angle.text.slice(0, QUICK_ANGLE_MAX)} aria-label="The angle the AI proposes" data-testid="look-angle-text" />
      <span className="hint">{angle.why} Nothing is saved or posted: it is only something to write from.</span>
    </div>
  )
}
