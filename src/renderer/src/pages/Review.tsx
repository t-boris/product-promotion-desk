import { AnswerCheckCard } from './weekly/AnswerCheckCard'
import { ListeningCard } from './weekly/ListeningCard'
import { useState } from 'react'
import { numbersLine } from '../../../shared/post-numbers'
import { changeHint, planWords } from '../../../shared/mix-plan'
import { groupRecaps, type ChannelWeek } from '../../../shared/weekly-review'
import type { Product, WeeklyChange, WeeklyPost, WeeklyReviewView } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { Badge, Button, Card, ErrorNote, Hint, Loading } from '../ui'
import { AddressLink } from './AddressLink'
import { KIND_WORDS } from './channels/mix-card'
import { ProductScreen } from './ProductScreen'
import { relativeTime } from './inbox/inbox-groups'
import { shortTime } from './posts/short-time'
import { channelCell, channelColumns, followedText, knownNote, likesHeading, totals, type Figure } from './weekly/weekly-view'
import './weekly/weekly.css'

/**
 * The weekly review of the current product (DEC-057): what went out in a week and what the sites showed under it, against the product's own
 * usual; what worked and what did not, in the AI's words; and one change for the next week, which the owner accepts, declines or writes
 * themselves. Every number is counted by the application. Nothing here posts, approves or schedules anything.
 */
export function ReviewPage() {
  return (
    <ProductScreen title="Review" subtitle="One week at a time" nextStage={false}>
      {(product) => <ReviewBody product={product} />}
    </ProductScreen>
  )
}

function ReviewBody({ product }: { product: Product }) {
  const [week, setWeek] = useState<string | null>(null)
  const review = useQuery('weekly.get', { productId: product.id, week }, ['results', 'opportunities'])
  const view = review.data
  if (!view) return review.error ? <ErrorNote error={review.error} /> : <Loading what="Loading the review" />
  return (
    <div className="weekly" data-testid="weekly-review">
      <div className="weekly-head">
        <div>
          <h2 className="weekly-title" data-testid="weekly-title">
            Week of {view.label}
          </h2>
          <Hint>{view.ended ? 'Counted by the application from what it sent and what it read on the sites.' : 'This week is still running: the numbers so far. Its review is prepared on Monday at 9:00.'}</Hint>
        </div>
        <div className="weekly-nav">
          <Button onClick={() => setWeek(view.previousWeek)} data-testid="weekly-previous">
            Earlier week
          </Button>
          <Button onClick={() => setWeek(view.nextWeek)} disabled={view.nextWeek === null} data-testid="weekly-next">
            Later week
          </Button>
        </div>
      </div>
      <Totals view={view} />
      <Channels view={view} />
      <Words view={view} productId={product.id} />
      <Change view={view} productId={product.id} />
      <PostsOfWeek view={view} />
      <Pieces view={view} />
      <Earlier view={view} onOpen={setWeek} />
      <AnswerCheckCard product={product} />
      <ListeningCard product={product} />
    </div>
  )
}

/** What a number is compared with, coloured by whether it stands above or below it; nothing when there is nothing to compare with. */
function Beside({ figure }: { figure: Pick<Figure, 'beside' | 'tone'> }) {
  if (!figure.beside) return null
  return <span className={`weekly-beside${figure.tone ? ` ${figure.tone}` : ''}`}>{figure.beside}</span>
}

function Totals({ view }: { view: WeeklyReviewView }) {
  const note = knownNote(view.numbers.week)
  return (
    <Card>
      <dl className="weekly-totals" data-testid="weekly-totals">
        {totals(view).map((figure) => (
          <div key={figure.label}>
            <dt>{figure.label}</dt>
            <dd>{figure.value}</dd>
            <Beside figure={figure} />
          </div>
        ))}
      </dl>
      <Hint>“Usual” is this product’s own average week of the four weeks before.{note ? ` ${note}` : ''}</Hint>
    </Card>
  )
}

function ChannelRow({ row, target, columns }: { row: ChannelWeek; target: string; columns: ReturnType<typeof channelColumns> }) {
  const { week, usual } = row
  return (
    <tr>
      <td>
        <a href={`#/channels/${row.channelId}/results`}>{target}</a>
      </td>
      <td className="num">{week.posts}</td>
      <td className="num">{week.replies}</td>
      {columns.map((key) => {
        const cell = channelCell(week[key], usual[key])
        return (
          <td key={key} className="num">
            {cell.value} <Beside figure={cell} />
          </td>
        )
      })}
      <td>{week.removed > 0 ? <Badge tone="bad">{week.removed} taken down</Badge> : <span className="muted">—</span>}</td>
    </tr>
  )
}

function Channels({ view }: { view: WeeklyReviewView }) {
  if (view.numbers.channels.length === 0) return null
  const columns = channelColumns(view)
  const heading = (key: 'views' | 'likes' | 'comments'): string => (key === 'views' ? 'Views' : key === 'comments' ? 'Comments' : likesHeading(Object.values(view.channels).map((c) => c.platform)))
  return (
    <Card title="Each channel against its own usual">
      <table className="table weekly-table" data-testid="weekly-channels">
        <thead>
          <tr>
            <th>Channel</th>
            <th className="num">Posts</th>
            <th className="num">Replies</th>
            {columns.map((key) => (
              <th key={key} className="num">
                {heading(key)}
              </th>
            ))}
            <th>Taken down</th>
          </tr>
        </thead>
        <tbody>
          {view.numbers.channels.map((c) => (
            <ChannelRow key={c.channelId} row={c} target={view.channels[c.channelId]?.target ?? 'A channel'} columns={columns} />
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function WeekPoints({ title, points }: { title: string; points: string[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {points.length > 0 ? <ul>{points.map((point) => <li key={point}>{point}</li>)}</ul> : <p className="muted">Nothing stood out.</p>}
    </div>
  )
}

function Words({ view, productId }: { view: WeeklyReviewView; productId: string }) {
  const [prepare, preparing] = useAction(() => call('weekly.prepare', { productId, week: view.week }))
  if (!view.ended) return null
  if (view.tooFew && !view.words) {
    return (
      <Card title="What worked, what did not">
        <p className="muted" data-testid="weekly-too-few">
          Too little went out in this week to review it: the AI is not asked. A week with at least two posts or replies gets a review.
        </p>
      </Card>
    )
  }
  const button = (
    <Button onClick={() => void prepare()} disabled={preparing.busy} variant={view.words ? 'ghost' : 'primary'} data-testid="weekly-prepare">
      {preparing.busy ? 'Preparing…' : view.words ? 'Prepare again' : 'Prepare the review'}
    </Button>
  )
  if (!view.words) {
    return (
      <Card title="What worked, what did not" actions={button}>
        <p className="muted" data-testid="weekly-not-prepared">
          Not prepared yet. The AI reads the numbers above and the titles of the week’s posts, and writes what worked, what did not and one change to try. It opens no site and posts nothing.
        </p>
        <ErrorNote error={preparing.error} />
      </Card>
    )
  }
  return (
    <Card
      title="What worked, what did not"
      actions={
        <>
          <Hint>written by the AI {relativeTime(view.words.preparedAt)}</Hint>
          {button}
        </>
      }
    >
      <div className="weekly-two" data-testid="weekly-words">
        <WeekPoints title="What worked" points={view.words.worked} />
        <WeekPoints title="What did not" points={view.words.didNot} />
      </div>
      <ErrorNote error={preparing.error} />
    </Card>
  )
}

type Decision = 'accept' | 'decline' | 'own'

/** What accepting the change does to the plan of drafts, a line per setting. */
function PlanOfChange({ change }: { change: WeeklyChange }) {
  if (change.plan.length === 0) return null
  return (
    <div className="weekly-plan" data-testid="weekly-plan">
      <p className="muted">{change.state === 'accepted' ? 'What it changes in the plan of drafts, for the two weeks after this one:' : 'Accepting it also changes the plan of drafts, for the two weeks after this one:'}</p>
      <ul>
        {change.plan.map((step) => (
          <li key={`${step.channelId}-${step.kind}`}>
            <strong>{step.target}</strong> · {KIND_WORDS[step.kind].label}: {planWords(step)}
            {!step.applies && <span className="muted"> (not applied: you changed this setting since)</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ChangeText({ change }: { change: WeeklyChange }) {
  return (
    <>
      <p className="weekly-change-text" data-testid="weekly-change">
        {change.text} {change.state === 'accepted' && <Badge tone="good">Accepted</Badge>}
        {change.state === 'declined' && <Badge>Declined</Badge>}
      </p>
      {change.why && <p className="muted">Why: {change.why}</p>}
      <PlanOfChange change={change} />
      <Hint>{change.byOwner ? 'Written by you.' : 'Proposed by the AI from the numbers above; you decide.'}</Hint>
    </>
  )
}

function OwnChange({ text, busy, onText, onUse, onCancel }: { text: string; busy: boolean; onText: (text: string) => void; onUse: () => void; onCancel: () => void }) {
  return (
    <div className="weekly-own">
      <textarea className="input short" value={text} onChange={(e) => onText(e.target.value)} placeholder="What will you do differently next week? One sentence." autoFocus data-testid="weekly-own-text" />
      <div className="weekly-actions">
        <Button variant="primary" onClick={onUse} disabled={busy || text.trim() === ''} data-testid="weekly-own-save">
          Use this change
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** The answers to the proposed change (the one already given is not offered again), and the way to write one's own. */
function ChangeAnswers({ change, busy, onDecide, onWrite }: { change: WeeklyChange | null; busy: boolean; onDecide: (decision: Decision) => void; onWrite: () => void }) {
  return (
    <div className="weekly-actions">
      {change && change.state !== 'accepted' && (
        <Button variant={change.state === 'proposed' ? 'primary' : 'ghost'} onClick={() => onDecide('accept')} disabled={busy} data-testid="weekly-accept">
          Accept for the next week
        </Button>
      )}
      {change && change.state !== 'declined' && (
        <Button onClick={() => onDecide('decline')} disabled={busy} data-testid="weekly-decline">
          Not this one
        </Button>
      )}
      <Button onClick={onWrite} disabled={busy} data-testid="weekly-own">
        Write my own
      </Button>
    </div>
  )
}

function Change({ view, productId }: { view: WeeklyReviewView; productId: string }) {
  const [writing, setWriting] = useState(false)
  const [text, setText] = useState('')
  const [decide, deciding] = useAction(async (decision: Decision) => {
    await call('weekly.decide', { productId, week: view.week, decision, ...(decision === 'own' ? { text } : {}) })
    setWriting(false)
    setText('')
  })
  if (!view.ended) return null
  const change = view.change
  return (
    <Card title="One change for the next week" className="weekly-change">
      {change ? (
        <ChangeText change={change} />
      ) : (
        <p className="muted" data-testid="weekly-no-change">
          No change yet. Prepare the review to get a proposal, or write your own.
        </p>
      )}
      {writing ? (
        <OwnChange text={text} busy={deciding.busy} onText={setText} onUse={() => void decide('own')} onCancel={() => setWriting(false)} />
      ) : (
        <ChangeAnswers change={change} busy={deciding.busy} onDecide={(decision) => void decide(decision)} onWrite={() => setWriting(true)} />
      )}
      <Hint>{changeHint(change)}</Hint>
      <ErrorNote error={deciding.error} />
    </Card>
  )
}

type ReviewChannel = WeeklyReviewView['channels'][string]

/** What the site shows under a post, in the words of its platform; null while its numbers are not read. */
function shownNumbers(post: WeeklyPost, channel: ReviewChannel | undefined): string | null {
  return post.numbers ? numbersLine(channel?.platform ?? '', post.numbers) : null
}

function PieceVersion({ post, channel }: { post: WeeklyPost; channel: ReviewChannel | undefined }) {
  return (
    <li>
      {channel?.target ?? 'a channel'}: {shownNumbers(post, channel) ?? <span className="muted">numbers not read</span>} {post.removed && <Badge tone="bad">Removed</Badge>}
    </li>
  )
}

/** One piece that went to several channels in the week (a post group): its versions side by side, the best first. */
function Pieces({ view }: { view: WeeklyReviewView }) {
  const recaps = groupRecaps(view.posts)
  if (recaps.length === 0) return null
  return (
    <Card title="One piece in several channels">
      <Hint>The same piece in its versions per channel, the best first: where it landed and where it did not.</Hint>
      <ul className="weekly-pieces" data-testid="weekly-pieces">
        {recaps.map((recap) => (
          <li key={recap.groupId}>
            <strong>{recap.versions[0]?.title || 'Untitled post'}</strong>
            <ul>
              {recap.versions.map((post) => (
                <PieceVersion key={post.actionId} post={post} channel={view.channels[post.channelId]} />
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function PostRow({ post, channel }: { post: WeeklyPost; channel: ReviewChannel | undefined }) {
  const title = post.title || 'Untitled post'
  return (
    <tr>
      <td>
        {post.url ? (
          <AddressLink url={post.url} channelId={post.channelId}>
            {title}
          </AddressLink>
        ) : (
          title
        )}{' '}
        {post.removed && <Badge tone="bad">Removed</Badge>}
      </td>
      <td className="muted">{channel?.target ?? ''}</td>
      <td className="muted">{shortTime(post.sentAt)}</td>
      <td>{shownNumbers(post, channel) ?? <span className="muted">not read</span>}</td>
    </tr>
  )
}

function PostsOfWeek({ view }: { view: WeeklyReviewView }) {
  if (view.posts.length === 0) return null
  return (
    <Card title="The posts of the week, the best first">
      <table className="table weekly-table" data-testid="weekly-posts">
        <thead>
          <tr>
            <th>Post</th>
            <th>Channel</th>
            <th>Sent</th>
            <th>What the site shows</th>
          </tr>
        </thead>
        <tbody>
          {view.posts.map((post) => (
            <PostRow key={post.actionId} post={post} channel={view.channels[post.channelId]} />
          ))}
        </tbody>
      </table>
    </Card>
  )
}

function Earlier({ view, onOpen }: { view: WeeklyReviewView; onOpen: (week: string) => void }) {
  if (view.earlier.length === 0) return null
  return (
    <Card title="Earlier weeks">
      <table className="table weekly-table" data-testid="weekly-earlier">
        <thead>
          <tr>
            <th>Week</th>
            <th>The change</th>
            <th>What followed</th>
          </tr>
        </thead>
        <tbody>
          {view.earlier.map((row) => (
            <tr key={row.week}>
              <td>
                <button type="button" className="link-btn" onClick={() => onOpen(row.week)}>
                  {row.label}
                </button>
              </td>
              <td>
                {row.change ?? <span className="muted">No change</span>} {row.change && row.state === 'declined' && <Badge>Declined</Badge>}
                {row.change && row.state === 'proposed' && <Badge>Not answered</Badge>}
              </td>
              <td className="muted">{row.change ? followedText(row.followed, row.state) || '—' : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
