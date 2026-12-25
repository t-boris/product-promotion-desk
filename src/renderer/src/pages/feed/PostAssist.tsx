import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ReadingLanguage } from '../../../../shared/reading-language'
import type { AssistAngle, AssistFollowUp, AssistJudgement, Finding, FindingAssist, FindingComment } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, ErrorNote, Hint, formatTime } from '../../ui'
import { FoundSources } from '../review/FoundSources'
import { angleWhere, angleWish, anglePlace, ASSIST_STALE, assistLine, basisLabel, explainPhase } from './post-tools'
import type { Place } from './reply-composer'

/** One titled part of the explanation. */
function AssistPart({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="post-assist-part" data-testid={testId}>
      <h4 className="stream-section-title">{title}</h4>
      {children}
    </section>
  )
}

function Judgements({ title, items, testId }: { title: string; items: readonly AssistJudgement[]; testId: string }) {
  if (items.length === 0) return null
  return (
    <AssistPart title={title} testId={testId}>
      <ul>
        {items.map((item, index) => (
          <li key={`${index}-${item.point}`}>
            {item.point} <Badge tone={item.basis === 'facts' ? 'info' : 'neutral'}>{basisLabel(item.basis)}</Badge>
          </li>
        ))}
      </ul>
    </AssistPart>
  )
}

function Answers({ answers, comments, author, onWrite }: { answers: readonly AssistAngle[]; comments: readonly FindingComment[]; author: string; onWrite: (place: Place, wish: string) => void }) {
  if (answers.length === 0) return null
  return (
    <AssistPart title="What could be answered" testId="post-assist-answers">
      <ul className="post-assist-answers">
        {answers.map((angle, index) => (
          <li key={`${index}-${angle.angle}`} data-testid="post-assist-answer">
            <strong>{angle.angle}</strong>
            {angle.why.trim() !== '' && <span className="muted small"> {angle.why}</span>}
            <span className="muted small"> · to {angleWhere(angle, comments, author)}</span>
            <div>
              <Button variant="secondary" onClick={() => onWrite(anglePlace(angle, comments), angleWish(angle))} data-testid="post-assist-write">
                Write a reply from this
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </AssistPart>
  )
}

function FollowUps({ followUps }: { followUps: readonly AssistFollowUp[] }) {
  if (followUps.length === 0) return null
  return (
    <AssistPart title="What you asked" testId="post-assist-followups">
      <ul>
        {followUps.map((followUp, index) => (
          <li key={`${index}-${followUp.question}`} data-testid="post-assist-followup">
            <span className="muted small">You: {followUp.question}</span>
            <p>{followUp.reply}</p>
            <FoundSources sources={followUp.sources} />
          </li>
        ))}
      </ul>
    </AssistPart>
  )
}

export function Explanation({ assist, comments, author, onWrite }: { assist: FindingAssist; comments: readonly FindingComment[]; author: string; onWrite: (place: Place, wish: string) => void }) {
  return (
    <div className="post-assist-body" data-testid="post-assist-body">
      <p className="muted small" data-testid="post-assist-line">
        {assistLine(assist, formatTime(assist.at))}
      </p>
      {assist.about !== '' && (
        <AssistPart title="What it is about" testId="post-assist-about">
          <p>{assist.about}</p>
        </AssistPart>
      )}
      {assist.wants !== '' && (
        <AssistPart title="What the person wants" testId="post-assist-wants">
          <p>{assist.wants}</p>
        </AssistPart>
      )}
      {assist.interesting.length > 0 && (
        <AssistPart title="What is worth noticing" testId="post-assist-interesting">
          <ul>
            {assist.interesting.map((item, index) => (
              <li key={`${index}-${item}`}>{item}</li>
            ))}
          </ul>
        </AssistPart>
      )}
      <Judgements title="Where the person is right" items={assist.right} testId="post-assist-right" />
      <Judgements title="Where the person is wrong" items={assist.wrong} testId="post-assist-wrong" />
      {assist.right.length === 0 && assist.wrong.length === 0 && assist.noJudgement !== '' && (
        <AssistPart title="Right and wrong" testId="post-assist-nojudgement">
          <p className="muted">{assist.noJudgement}</p>
        </AssistPart>
      )}
      <Answers answers={assist.answers} comments={comments} author={author} onWrite={onWrite} />
      <FoundSources sources={assist.sources} />
      <FollowUps followUps={assist.followUps} />
    </div>
  )
}

const QUESTION_MAX = 400

/** The explanation kept for a post in one language, the runs that make it (again), and the owner's question about it. */
function useExplanation(finding: Finding, language: ReadingLanguage) {
  const kept = useQuery('findings.assistance', { id: finding.id, language }, [])
  // The answer for another language may still be in hand for a moment after the language changed: it is not this one.
  const assist = kept.data && kept.data.language === language ? kept.data : null
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [run, running] = useAction(async (args: { question?: string; refresh?: boolean }) => {
    setAsking(args.question !== undefined)
    const made = await call('findings.assist', { id: finding.id, language, ...args })
    kept.reload()
    if (args.question !== undefined) setQuestion('')
    return made
  })
  // Opening the panel on a post that has no explanation yet is the owner's press on Explain: it starts. Changing the language afterwards does not (it costs a run).
  const settled = useRef(false)
  useEffect(() => {
    if (kept.loading || kept.data === undefined || settled.current) return
    settled.current = true
    if (kept.data === null) void run({})
  }, [kept.loading, kept.data, run])

  const ask = (): void => {
    if (question.trim() !== '' && !running.busy) void run({ question: question.trim() })
  }
  const explain = (): void => void run({ refresh: assist !== null })
  return { assist, loading: kept.loading, error: running.error ?? kept.error, busy: running.busy, asking, question, setQuestion, ask, explain }
}

type ExplanationRun = ReturnType<typeof useExplanation>

/** What the AI is doing while it works: it reads the post first when it has not read it. */
function runPhase(asking: boolean, finding: Finding): 'reading' | 'thinking' | 'asking' {
  if (asking) return 'asking'
  return finding.readAt === null ? 'reading' : 'thinking'
}

function runState({ busy, assist }: ExplanationRun): 'working' | 'ready' | 'empty' {
  if (busy) return 'working'
  return assist ? 'ready' : 'empty'
}

function AssistAtWork({ phase }: { phase: 'reading' | 'thinking' | 'asking' }) {
  return (
    <>
      <p className="muted small" data-testid="post-assist-phase">
        {explainPhase(phase)}
      </p>
      <AiProgressPanel />
    </>
  )
}

/** Makes the explanation, or makes it again. */
function ExplainButton({ run, language }: { run: ExplanationRun; language: ReadingLanguage }) {
  const label = run.assist === null ? `Explain in ${language}` : 'Explain again'
  return (
    <div className="post-assist-actions">
      <Button variant={run.assist === null ? 'primary' : 'secondary'} onClick={run.explain} disabled={run.busy} data-testid="post-assist-run">
        {run.busy && !run.asking ? 'Explaining…' : label}
      </Button>
    </div>
  )
}

/** The owner's own question about the post. */
function AskAboutPost({ run }: { run: ExplanationRun }) {
  const { question, setQuestion, ask, busy, asking } = run
  return (
    <div className="post-assist-ask">
      <input
        className="input"
        value={question}
        maxLength={QUESTION_MAX}
        placeholder="Ask the AI about this post"
        aria-label="Ask the AI about this post"
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') ask()
        }}
        data-testid="post-assist-question"
      />
      <Button variant="secondary" onClick={ask} disabled={busy || question.trim() === ''} data-testid="post-assist-ask">
        {busy && asking ? 'Thinking…' : 'Ask'}
      </Button>
    </div>
  )
}

/**
 * "Explain" for one post: the AI's own words about it, in the language the owner reads in. It reads the post first when it has not (and says so), looks
 * at the web only when the post needs facts, and offers to write a reply from any of the angles it names. What it writes is its reading, not the post's and
 * not the owner's: it is labelled as the AI's, and nothing is sent or posted from it.
 */
export function AssistPanel({
  finding,
  comments,
  language,
  onWrite
}: {
  finding: Finding
  comments: readonly FindingComment[]
  language: ReadingLanguage
  /** Opens the reply window at the place with the wish; nothing is sent. */
  onWrite: (place: Place, wish: string) => void
}) {
  const run = useExplanation(finding, language)
  const { assist, busy } = run
  return (
    <section className="post-panel post-assist" aria-label="The AI's explanation of the post" data-testid="post-assist" data-state={runState(run)}>
      <h4 className="stream-section-title">Explained by the AI</h4>
      {busy && <AssistAtWork phase={runPhase(run.asking, finding)} />}
      <ErrorNote error={run.error} />
      {assist?.stale && !busy && <Hint tone="warn" data-testid="post-assist-stale">{ASSIST_STALE}</Hint>}
      {assist && <Explanation assist={assist} comments={comments} author={finding.author} onWrite={onWrite} />}
      {!busy && assist === null && !run.loading && (
        <p className="muted small" data-testid="post-assist-none">
          No explanation in {language} yet.
        </p>
      )}
      <ExplainButton run={run} language={language} />
      {assist && <AskAboutPost run={run} />}
    </section>
  )
}
