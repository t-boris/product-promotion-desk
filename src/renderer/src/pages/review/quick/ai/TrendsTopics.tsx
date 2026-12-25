import { platformLabel } from '../../../../../../shared/post-format'
import { QUICK_ANGLE_MAX, type QuickTopic } from '../../../../../../shared/quick-ai'
import { Button, Hint } from '../../../../ui'
import { AddressLink } from '../../../AddressLink'
import { angleInUse, angleToUse, angleUsable, type TrendsView } from './trends-logic'

type TopicsView = Extract<TrendsView, { kind: 'topics' }>

/** The proposed angle as the owner edits it, the one in use now, and what using it calls. */
interface AngleChoice {
  draft: string
  onDraft: (text: string) => void
  inUse: string
  onUse: (angle: string) => void
  disabled: boolean
}

function TopicList({ topics, platform }: { topics: QuickTopic[]; platform: string | null }) {
  return (
    <ul className="quick-topics" data-testid="quick-trends-topics">
      {topics.map((topic, index) => (
        <li key={`${index}-${topic.topic}`} data-testid={`quick-trends-topic-${index}`}>
          <strong>{topic.topic}</strong>
          <span>{topic.what}</span>
          {topic.url && (
            <AddressLink className="small" url={topic.url}>
              Open on {platform ? platformLabel(platform) : 'the platform'}
            </AddressLink>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The angle the AI proposes: the owner may edit it, and it steers nothing until the button is pressed. */
function ProposedAngle({ id, why, choice }: { id: string; why: string; choice: AngleChoice }) {
  const { draft, onDraft, inUse, onUse, disabled } = choice
  const used = angleInUse(inUse, draft)
  return (
    <div className="quick-angle" data-testid="quick-trends-angle">
      <label className="field-label" htmlFor={`${id}-angle`}>
        The angle the AI proposes
      </label>
      <textarea id={`${id}-angle`} className="input" rows={2} value={draft} maxLength={QUICK_ANGLE_MAX} onChange={(e) => onDraft(e.target.value)} data-testid="quick-trends-angle-input" />
      <span className="hint" data-testid="quick-trends-angle-why">
        {why} You can change the angle before you use it. Nothing in the post changes until you press the button.
      </span>
      <div className="quick-ai-actions">
        <Button variant="secondary" onClick={() => onUse(angleToUse(draft))} disabled={disabled || !angleUsable(draft) || used} data-testid="quick-trends-angle-use">
          {used ? 'Angle in use' : 'Use this angle'}
        </Button>
      </div>
    </div>
  )
}

/** What the search found: the topics, what was searched for, and the angle the AI makes of them. */
export function TrendsTopics({ id, view, platform, choice, onHide }: { id: string; view: TopicsView; platform: string | null; choice: AngleChoice; onHide: () => void }) {
  return (
    <div className="quick-trends-result" data-testid="quick-trends-result">
      <TopicList topics={view.topics} platform={platform} />
      {view.searched && <span className="hint">{view.searched}</span>}
      {view.note && (
        <Hint tone="warn" data-testid="quick-trends-note">
          {view.note}
        </Hint>
      )}
      {view.angle ? (
        <ProposedAngle id={id} why={view.angle.why} choice={choice} />
      ) : (
        <span className="hint" data-testid="quick-trends-no-angle">
          The AI could not form an angle from these topics. Read them, and write your own caption.
        </span>
      )}
      <div className="quick-ai-actions">
        <Button variant="quiet" onClick={onHide} data-testid="quick-trends-hide">
          Hide the topics
        </Button>
      </div>
    </div>
  )
}
