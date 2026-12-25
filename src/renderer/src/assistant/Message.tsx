import { Fragment, useState } from 'react'
import { ASSISTANT_SCREENS, CARD_LIMITS, termKey, type AssistantCard, type AssistantImprovement, type AssistantMessage, type AssistantWhere, type SearchEnd, type SearchSummary, type SummaryPoint, type TaughtTerm } from '../../../shared/assistant'
import { MIN_DECISIVE_STORIES, type AssumptionState } from '../../../shared/research'
import type { Product } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { useT } from '../i18n'
import { ASSUMPTION_STATE_LABELS } from '../pages/research/labels'
import { customersHref, researchHref, searchPlanHref, storyHref } from '../route'
import { Badge, Button, Disclosure, ErrorNote, Field, Hint } from '../ui'

export interface MessageActions {
  busy: boolean
  say: (words: string) => void
  run: (work: () => Promise<unknown>) => void
}

function Failed({ productId, message, actions }: { productId: string; message: AssistantMessage; actions: MessageActions }) {
  const summing = message.kind === 'summary'
  return (
    <div className="error-note" role="alert" data-testid="assistant-failed">
      <p><strong>{summing ? 'The search has ended, but it could not be summed up.' : 'The assistant could not answer.'}</strong></p>
      <p>{message.error}</p>
      <p>{summing ? 'The stories are saved in the study.' : 'Your message is kept.'}</p>
      {!message.forgotten && <div className="row"><Button disabled={actions.busy} onClick={() => actions.run(() => call('assistant.retry', { productId, messageId: message.id }))} data-testid="assistant-retry">Retry</Button><a href="#/settings">Open the AI settings</a></div>}
    </div>
  )
}

/** What the message says: the owner's words, the state of an answer on its way, a proposal, a summary or the assistant's words. */
function Body({ product, message, actions, current }: { product: Product; message: AssistantMessage; actions: MessageActions; current: boolean }) {
  if (message.role === 'owner') return <div className="assist-mine" translate="no">{message.body}</div>
  if (message.status === 'waiting') {
    return <p className="row muted" role="status"><span className="ai-ring" aria-hidden="true" /><span>{message.kind === 'summary' ? 'Summing up the search…' : 'The assistant is thinking…'}</span></p>
  }
  if (message.status === 'failed') return <Failed productId={product.id} message={message} actions={actions} />
  if (message.proposal) return <Proposal product={product} message={message} current={current} />
  if (message.summary) return <Summary summary={message.summary} program={message.program} />
  return (
    <div className="assist-say" translate="no">
      {message.body.split('\n\n').map((part, index) => <p key={index}>{part}</p>)}
      {message.question && !message.check && <p><strong>{message.question}</strong></p>}
    </div>
  )
}

/** What a message that still counts carries under its words: a study to create, an improvement to download, the way to a screen. */
function Attachments({ productId, message, actions }: { productId: string; message: AssistantMessage; actions: MessageActions }) {
  return (
    <>
      {message.card && <StudyCard productId={productId} card={message.card} actions={actions} />}
      {message.improvement && <Improvement productId={productId} messageId={message.id} item={message.improvement} />}
      {message.kind === 'text' && message.where && message.where !== 'research' && <WhereButton where={message.where} />}
    </>
  )
}

/** The quick answers, and "Not now" under the leading proposal. */
function Answers({ productId, message, actions, current }: { productId: string; message: AssistantMessage; actions: MessageActions; current: boolean }) {
  return (
    <>
      {message.picks.length > 0 && <div className="assist-picks">{message.picks.map((pick) => <Button key={pick} disabled={actions.busy} onClick={() => actions.say(pick)} data-testid="assistant-pick"><span translate="no">{pick}</span></Button>)}</div>}
      {current && <div><Button variant="quiet" disabled={actions.busy} onClick={() => actions.run(() => call('assistant.notNow', { productId, proposalId: message.id }))} data-testid="assistant-not-now">Not now</Button></div>}
    </>
  )
}

/** What the owner's answer to a knowledge check showed. */
function Checked({ checked }: { checked: NonNullable<AssistantMessage['checked']> }) {
  return <p className="muted small" data-testid="assistant-checked"><span>{checked.remembered ? 'Noted: you remember this' : 'Noted: worth repeating'}</span>: <span translate="no">{checked.term}</span></p>
}

function messageClass(message: AssistantMessage, marked: boolean): string {
  return `assist-message${message.role === 'owner' ? ' from-owner' : ''}${message.forgotten ? ' forgotten' : ''}${marked ? ' marked' : ''}`
}

/** One message of the conversation. `last` shows the quick answers while nothing was said after it; `current` is the leading proposal. */
export function Message({ product, message, actions, current, last, marked }: {
  product: Product; message: AssistantMessage; actions: MessageActions; current: boolean; last: boolean; marked: boolean
}) {
  const productId = product.id
  const live = !message.forgotten && message.status === 'done'
  const answerable = live && last
  return (
    <div className={messageClass(message, marked)} data-message={message.id} data-testid={`assistant-message-${message.kind}`}>
      <Body product={product} message={message} actions={actions} current={current} />
      {message.status === 'done' && message.terms.map((item) => <Term key={item.term} productId={productId} item={item} actions={actions} live={live} />)}
      {message.checked && <Checked checked={message.checked} />}
      {message.check && <Check productId={productId} message={message} actions={actions} live={answerable} />}
      {live && <Attachments productId={productId} message={message} actions={actions} />}
      {answerable && !message.setAside && <Answers productId={productId} message={message} actions={actions} current={current} />}
      {message.forgotten && <span className="hint" data-testid="assistant-forgotten">Forgotten: the AI no longer gets this message.</span>}
    </div>
  )
}

/** A marketing term of the message: a whole lesson, one line of reminder, or only the name with the definition behind a press. */
function Term({ productId, item, actions, live }: { productId: string; item: TaughtTerm; actions: MessageActions; live: boolean }) {
  const t = useT()
  if (item.remembered) return <details className="assist-known muted small" data-testid="assistant-known"><summary translate="no">{item.term}</summary><p translate="no">{item.definition}</p></details>
  if (!item.lesson) return <p className="muted small" data-testid="assistant-reminder"><span>Reminder</span>: <strong translate="no">{item.term}</strong> · <span translate="no">{item.definition}</span></p>
  return (
    <section className="assist-lesson" data-testid="assistant-lesson">
      <h3><span>Lesson</span>: <span translate="no">{item.term}</span></h3>
      <p translate="no"><strong>{item.definition}</strong></p>
      <p translate="no">{item.lesson}</p>
      {live && <div className="row">
        <Button disabled={actions.busy} onClick={() => actions.say(`${t('Explain in more detail')}: ${item.term}`)} data-testid="assistant-lesson-more">Explain in more detail</Button>
        <Button variant="quiet" disabled={actions.busy} onClick={() => actions.run(() => call('assistant.term', { productId, key: termKey(item.term), state: 'remembered' }))} data-testid="assistant-lesson-known">I know this</Button>
      </div>}
    </section>
  )
}

/** A proposal to improve Promotion Desk itself. Download is its only action. */
function Improvement({ productId, messageId, item }: { productId: string; messageId: string; item: AssistantImprovement }) {
  const [saved, setSaved] = useState<string | null>(null)
  const [save, saving] = useAction(async () => {
    const { path } = await call('assistant.improvement.save', { productId, messageId })
    if (path) setSaved(path)
  })
  const screen = ASSISTANT_SCREENS.find((entry) => entry.id === item.where)
  return (
    <article className="assist-card" data-testid="assistant-improvement">
      <h3>Improve Promotion Desk</h3>
      <div className="row assist-gap"><Badge tone={item.kind === 'broken' ? 'bad' : 'info'}>{item.kind === 'broken' ? 'Something does not work' : 'Something is missing'}</Badge>{screen && <span className="muted">{screen.label}</span>}</div>
      <p><strong translate="no">{item.title}</strong></p>
      <dl>
        <dt>What is wrong now</dt><dd translate="no">{item.problem}</dd>
        <dt>Why it matters</dt><dd translate="no">{item.why}</dd>
        <dt>What to change</dt><dd translate="no">{item.proposal}</dd>
        <dt>How to check that it is done</dt><dd><ul translate="no">{item.check.map((line) => <li key={line}>{line}</li>)}</ul></dd>
      </dl>
      {item.basis === 'assistant' && <Hint>I concluded this from what the screens are for. Check that it is really missing.</Hint>}
      <div className="row"><Button disabled={saving.busy} onClick={() => void save()} data-testid="assistant-improvement-save">Download as Markdown</Button></div>
      {saved && <p className="muted small" role="status" data-testid="assistant-improvement-saved"><span>Saved</span>: <span translate="no">{saved}</span></p>}
      <ErrorNote error={saving.error} />
      <p className="hint">This is only a file for you: nothing is sent, and the application does not change by itself.</p>
    </article>
  )
}

/** A knowledge check stands where the one question of the message would be. It can be passed over and blocks nothing. */
function Check({ productId, message, actions, live }: { productId: string; message: AssistantMessage; actions: MessageActions; live: boolean }) {
  const t = useT()
  if (message.check?.skipped) return <p className="muted small" data-testid="assistant-check-skipped">The check was skipped. Nothing changed in your knowledge.</p>
  return (
    <section className="assist-lesson" data-testid="assistant-check">
      <h3>Do you remember?</h3>
      <p translate="no">{message.question}</p>
      {live && <div className="row">
        <Button disabled={actions.busy} onClick={() => actions.say(t('I do not remember'))} data-testid="assistant-check-forgot">I do not remember</Button>
        <Button variant="quiet" disabled={actions.busy} onClick={() => actions.run(() => call('assistant.skipCheck', { productId, messageId: message.id }))} data-testid="assistant-check-skip">Skip</Button>
      </div>}
    </section>
  )
}

/** The way to the screen of a step the assistant does not do: the button only opens it. */
function WhereButton({ where, primary = false }: { where: AssistantWhere; primary?: boolean }) {
  const screen = ASSISTANT_SCREENS.find((item) => item.id === where)
  if (!screen) return <p className="muted" data-testid="assistant-no-screen">The application has no screen for this step, so there is no button. You do it yourself and can tell me how it went.</p>
  return (
    <div className="stack">
      <p className="muted">You take this step yourself on that screen: I prepare and create nothing there.</p>
      <div><a className={`btn${primary ? ' btn-primary' : ''}`} href={`#/${screen.id}`} data-testid="assistant-open-screen"><span>Open the screen</span>: <span>{screen.label}</span></a></div>
    </div>
  )
}

function Proposal({ product, message, current }: { product: Product; message: AssistantMessage; current: boolean }) {
  const proposal = message.proposal!
  const own = message.program ? undefined : 'no'
  if (message.setAside) {
    return (
      <div className="assist-done" data-testid="assistant-set-aside">
        <strong>You put this aside</strong>
        <div className="muted" translate={own}>{proposal.title}</div>
        <Hint>It comes back only when the data it rests on changes.</Hint>
      </div>
    )
  }
  return (
    <div className="assist-say">
      <p><strong translate={own}>{proposal.title}</strong></p>
      <p translate={own}>{proposal.reason}</p>
      {!message.check && <p><strong translate={own}>{proposal.question}</strong></p>}
      {current && !message.forgotten && (proposal.step === 'describe' ? <Describe product={product} /> : proposal.where !== 'research' && <WhereButton where={proposal.where} primary />)}
    </div>
  )
}

/** The description of a product that has none: typed, or read from the website, and kept only on the press. */
function Describe({ product }: { product: Product }) {
  const [url, setUrl] = useState(product.websiteUrl ?? '')
  const [text, setText] = useState('')
  const [read, reading] = useAction(async () => {
    const found = await call('products.draftFromSite', { url })
    if (!found) throw new Error('The website does not say what the product is. Describe it in your own words.')
    setUrl(found.websiteUrl)
    setText(found.description)
  })
  const [save, saving] = useAction(async () => {
    await call('products.update', { id: product.id, description: text.trim(), ...(url.trim() ? { websiteUrl: url.trim() } : {}) })
    await call('assistant.open', { productId: product.id })
  })
  const busy = reading.busy || saving.busy
  return (
    <div className="stack assist-describe">
      <Field label="Website">
        <input className="input" value={url} disabled={busy} placeholder="https://…" translate="no" onChange={(event) => setUrl(event.target.value)} data-testid="assistant-site" />
      </Field>
      <div><Button disabled={busy || !url.trim()} onClick={() => void read()} data-testid="assistant-read-site">{reading.busy ? 'Reading the website…' : 'Read the website'}</Button></div>
      <Field label="What it is and who pays" hint="Nothing is saved until you press the button.">
        <textarea className="input" rows={4} value={text} maxLength={2000} disabled={busy} onChange={(event) => setText(event.target.value)} data-testid="assistant-description" />
      </Field>
      <ErrorNote error={reading.error ?? saving.error} />
      <div><Button variant="primary" disabled={busy || !text.trim()} onClick={() => void save()} data-testid="assistant-save-description">Save the description</Button></div>
    </div>
  )
}

function StudyCard({ productId, card: { id, state, studyId, card }, actions }: { productId: string; card: AssistantCard; actions: MessageActions }) {
  const create = (start: boolean): void => actions.run(async () => {
    const made = await call('assistant.card.create', { productId, cardId: id, start })
    // A started search is watched where its plan and its Stop button are.
    window.location.hash = start ? searchPlanHref(made.studyId) : researchHref(made.studyId, 'answers')
  })
  const details = (
    <dl>
      <dt>Question</dt><dd translate="no">{card.question}</dd>
      <dt>Assumptions</dt><dd><ol translate="no">{card.assumptions.map((item) => <li key={item}>{item}</li>)}</ol></dd>
      <dt>Where to look first and why</dt>
      <dd>
        <ul translate="no">{card.preferred.map((item) => <li key={item.place}>{item.place}{item.why && `: ${item.why}`}</li>)}</ul>
        <span className="muted">The AI may read other sites too.</span>
      </dd>
      <dt>Where not to look</dt>
      <dd>{card.excluded.length ? <span className="row" translate="no">{card.excluded.map((item) => <Badge key={item} tone="bad">{item}</Badge>)}</span> : <span className="muted">No excluded places</span>}</dd>
      <dt>What would change your mind</dt><dd translate="no">{card.condition}</dd>
      {[['Audience', card.audience], ['Geography', card.geography], ['Search language', card.language], ['Period', card.period]].map(([name, value]) =>
        value && <div key={name}><dt>{name}</dt><dd translate="no">{value}</dd></div>)}
    </dl>
  )
  if (state === 'replaced') {
    return <details className="assist-done" data-testid="assistant-card-replaced"><summary className="muted">An earlier version of the study, replaced</summary>{details}</details>
  }
  if (state === 'created') {
    return (
      <div className="assist-done" data-testid="assistant-card-created">
        <strong>{studyId ? 'The study is created' : 'The study made from this card was deleted'}</strong>
        <div className="muted" translate="no">{card.question}</div>
        {studyId && <CreatedStudy productId={productId} studyId={studyId} />}
      </div>
    )
  }
  return (
    <article className="assist-card" data-testid="assistant-card">
      <h3>Study</h3>
      {details}
      <div className="row">
        <Button variant="primary" disabled={actions.busy} onClick={() => create(true)} data-testid="assistant-create-start">Create and start the search</Button>
        <Button disabled={actions.busy} onClick={() => create(false)} data-testid="assistant-create">Create only</Button>
      </div>
      <p className="hint"><span>The most AI requests the search may make</span>: {CARD_LIMITS.requests}. <span>Nothing is published.</span></p>
    </article>
  )
}

/** What became of a study made from a card: its search under way, or the way to it. */
function CreatedStudy({ productId, studyId }: { productId: string; studyId: string }) {
  const search = useQuery('research.search', { productId, studyId }, ['research'])
  if (search.data?.running) {
    return (
      <div className="stack" data-testid="assistant-searching">
        <p className="row muted" role="status"><span className="ai-ring" aria-hidden="true" /><span>Searching…</span></p>
        <p>I am looking for stories. You can close the panel or do something else. If I find something new or need you, a notification comes and a dot appears on the “Assistant” button.</p>
        <div><a className="btn" href={searchPlanHref(studyId)}>Open the search</a></div>
      </div>
    )
  }
  return <div><a className="btn" href={researchHref(studyId, 'answers')}>Open the study</a></div>
}

const ENDS: Record<SearchEnd, { title: string; text: string; tip: string }> = {
  read: { title: 'The search has ended', text: '', tip: '' },
  empty: { title: 'The search has ended without new stories', text: 'This does not mean that the assumptions are wrong: nothing was learned.', tip: 'Try other phrases or other places in the search plan, or ask your own customers.' },
  partial: { title: 'The search has ended, but a part of it did not work', text: 'What was found before is saved.', tip: 'See in the search plan which part did not work, then retry it.' },
  stopped: { title: 'The search was stopped', text: 'What was found before is saved.', tip: 'Start it again from the search plan when you are ready.' },
  limit: { title: 'The search reached its limit of AI requests', text: 'What was found before is saved.', tip: 'Start it again from the search plan to go on.' },
  failed: { title: 'The search failed', text: 'It is not repeated by itself.', tip: 'Check the AI engine in Settings, then retry the failed step in the search plan.' },
  closed: { title: 'The search was cut off when the application closed', text: 'What was found before is saved.', tip: 'Start it again from the search plan.' }
}
const JUDGEMENTS = { met: 'Met', not_met: 'Not met', too_early: 'Too early to judge' } as const

/** Why the program itself says that it is too early to judge. */
function unjudged(stories: number, cited: number): string {
  if (stories < MIN_DECISIVE_STORIES) return 'there are too few stories to judge by.'
  return cited ? 'too few of the stories speak for it.' : 'the stories of the study have not been compared with it yet.'
}

/** The stories of the study a summary may link to. One number per story through the whole message, so the same story is the same link everywhere. */
interface StoryRefs {
  studyId: string
  order: string[]
}

function storyRefs({ studyId, learned, early, judgement }: SearchSummary): StoryRefs {
  return { studyId, order: [...new Set([...learned, ...early, ...(judgement ? [judgement] : [])].flatMap((point) => point.stories))] }
}

function StoryLinks({ stories, refs }: { stories: string[]; refs: StoryRefs }) {
  if (stories.length === 0) return null
  return (
    <span className="assist-stories"> {stories.map((id) => <Fragment key={id}><a href={storyHref(refs.studyId, id)} data-testid="assistant-story"><span>story</span> {refs.order.indexOf(id) + 1}</a> </Fragment>)}</span>
  )
}

function Points({ points, refs }: { points: SummaryPoint[]; refs: StoryRefs }) {
  return <ul>{points.map((point) => <li key={point.text}><span translate="no">{point.text}</span><StoryLinks stories={point.stories} refs={refs} /></li>)}</ul>
}

/** What the stories support, and what too few of them do. The program's own summary does not judge that nothing was learned. */
function Learned({ summary, program, refs }: { summary: SearchSummary; program: boolean; refs: StoryRefs }) {
  return (
    <>
      {summary.learned.length > 0 && <><p><strong>What we learned</strong></p><Points points={summary.learned} refs={refs} /></>}
      {!program && summary.learned.length === 0 && <><p><strong>What we learned</strong></p><p>Nothing firm yet: no point is supported by enough stories.</p></>}
      {summary.early.length > 0 && <><p><strong>What it is too early to believe</strong></p><Points points={summary.early} refs={refs} /></>}
    </>
  )
}

/** The owner's own condition for changing their mind, held against the stories. */
function Judgement({ judgement, stories, refs }: { judgement: NonNullable<SearchSummary['judgement']>; stories: number; refs: StoryRefs }) {
  return (
    <div className={`assist-judge ${judgement.value}`} data-testid="assistant-judgement">
      <div className="row"><strong>What would change your mind</strong><Badge tone={judgement.value === 'met' ? 'warn' : 'neutral'}>{JUDGEMENTS[judgement.value]}</Badge></div>
      <p className="muted" translate="no">«{judgement.condition}»</p>
      <p><span>Basis</span>: {judgement.text ? <span translate="no">{judgement.text}</span> : <span>{unjudged(stories, judgement.stories.length)}</span>}<StoryLinks stories={judgement.stories} refs={refs} /></p>
    </div>
  )
}

/** What can be done after a search, the recommended step first. */
function NextSteps({ studyId, next }: { studyId: string; next: SearchSummary['next'] }) {
  const steps = [
    { id: 'customers', label: 'Ask customers', href: customersHref(studyId) },
    { id: 'more', label: 'Search for more', href: searchPlanHref(studyId) },
    { id: 'decision', label: 'Record the decision', href: researchHref(studyId, 'conclusions') }
  ].sort((a, b) => Number(b.id === next) - Number(a.id === next))
  return (
    <div className="assist-picks">
      {steps.map((step) => <a key={step.id} className={`btn${step.id === next ? ' btn-primary' : ''}`} href={step.href} data-testid={`assistant-step-${step.id}`}>{step.label}</a>)}
    </div>
  )
}

/** What an ended search gave: the numbers are the program's, the words are the AI's, and every point leads to its stories. */
function Summary({ summary, program }: { summary: SearchSummary; program: boolean }) {
  const { judgement } = summary
  const end = ENDS[summary.end]
  const refs = storyRefs(summary)
  return (
    <div className="assist-say" data-testid="assistant-summary">
      <p><strong>{end.title}</strong></p>
      <p className="muted" translate="no">«{summary.question}»</p>
      <p><span>Public stories in the study</span>: {summary.stories} · <span>new</span>: {summary.added}</p>
      {summary.customers > 0 && <p><span>Customer answers, separately</span>: {summary.customers}. <span>You entered them, no link proves them, and they are not added to the stories.</span></p>}
      {end.text && <p>{end.text}</p>}
      {summary.detail && <p>{summary.detail}</p>}
      <Learned summary={summary} program={program} refs={refs} />
      {summary.assumptions.length > 0 && (
        <Disclosure title="Assumptions when the search ended" aside={String(summary.assumptions.length)}>
          <ul>{summary.assumptions.map((item) => (
            <li key={item.statement}><span translate="no">{item.statement}</span> <Badge>{ASSUMPTION_STATE_LABELS[item.state as AssumptionState]}</Badge> <span className="muted"><span>for</span> {item.support}, <span>against</span> {item.counter}</span></li>
          ))}</ul>
        </Disclosure>
      )}
      {judgement && <Judgement judgement={judgement} stories={summary.stories} refs={refs} />}
      <p><strong>What I would do</strong></p>
      {summary.recommendation ? <p translate="no">{summary.recommendation} {summary.reason}</p> : <p>{end.tip}</p>}
      {summary.next === 'outside' && <WhereButton where={summary.where} primary />}
      <NextSteps studyId={summary.studyId} next={summary.next} />
    </div>
  )
}
