import { useEffect, useState } from 'react'
import { MAX_QUESTIONS, citedMost, namedMost } from '../../../../shared/answer-check'
import type { AnswerCheckView, AnswerResult, AnswerRun, Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote, Hint, formatTime } from '../../ui'
import { earlierLine, earlierOf, linesOf, questionsChanged, tallyLine } from './answer-view'

/** The box with the buyer's questions and what the owner can do with it: save it, let the AI propose, ask. */
function useQuestionBox(productId: string, view: AnswerCheckView | undefined) {
  const [text, setText] = useState<string | null>(null)
  // The box follows the kept list until the owner types or the AI proposes.
  const kept = view ? view.questions.join('\n') : null
  useEffect(() => {
    if (kept !== null) setText(kept)
  }, [kept])
  const [save, saving] = useAction(() => call('answers.setQuestions', { productId, questions: linesOf(text ?? '') }))
  const [propose, proposing] = useAction(async () => setText((await call('answers.propose', { productId })).join('\n')))
  const [ask, asking] = useAction(() => call('answers.ask', { productId }))
  return { text, setText, save, saving, propose, proposing, ask, asking, busy: saving.busy || proposing.busy }
}

/**
 * What AI answers to a buyer's questions (DEC-061). The owner keeps the questions; "Ask now" puts each one to the AI engine with web search
 * and no word about the product. The application says whether the product was named and whether its site was a source, and who else was.
 */
export function AnswerCheckCard({ product }: { product: Product }) {
  const [runId, setRunId] = useState<string | null>(null)
  const check = useQuery('answers.get', { productId: product.id, runId }, ['results'])
  const view = check.data
  const box = useQuestionBox(product.id, view)
  if (!view || box.text === null) return check.error ? <ErrorNote error={check.error} /> : null
  const running = box.asking.busy || view.running
  return (
    <Card title="What AI answers to a buyer’s questions">
      <Hint>
        Each question below is put to the AI engine of this application with a web search and no word about your product; the application then looks for your product’s name and site in what came back. It is a sign of where you are present, not a measurement: a person asking ChatGPT or Google may see another answer.
      </Hint>
      <label className="field">
        <span className="field-label">Questions a buyer would ask, one a line (at most {MAX_QUESTIONS})</span>
        <textarea className="input answers-questions" value={box.text} onChange={(e) => box.setText(e.target.value)} disabled={box.busy} data-testid="answers-questions" />
      </label>
      <QuestionActions box={box} view={view} changed={questionsChanged(box.text, view.questions)} running={running} />
      <ErrorNote error={box.proposing.error ?? box.saving.error ?? box.asking.error} />
      {view.shown && <ShownRun view={view} run={view.shown} running={running} onChoose={setRunId} />}
    </Card>
  )
}

/** What "Ask now" waits for, or what it costs; empty when there is nothing to ask. */
function askHint(changed: boolean, count: number): string {
  if (changed) return 'Save the questions before asking.'
  return count > 0 ? `${count} AI request${count === 1 ? '' : 's'} with a web search: several minutes.` : ''
}

function QuestionActions({ box, view, changed, running }: { box: ReturnType<typeof useQuestionBox>; view: AnswerCheckView; changed: boolean; running: boolean }) {
  const blocked = box.busy || running
  return (
    <div className="answers-actions">
      <Button onClick={() => void box.propose()} disabled={blocked} data-testid="answers-propose">
        {box.proposing.busy ? 'Proposing…' : 'Let the AI propose questions'}
      </Button>
      <Button onClick={() => void box.save()} disabled={blocked || !changed} data-testid="answers-save">
        {box.saving.busy ? 'Saving…' : 'Save the questions'}
      </Button>
      <Button variant="primary" onClick={() => void box.ask()} disabled={blocked || changed || view.questions.length === 0} data-testid="answers-ask">
        {running ? 'Asking…' : 'Ask now'}
      </Button>
      <Hint>
        {askHint(changed, view.questions.length)}
        {view.nextAt ? ` Asked again by itself on ${formatTime(view.nextAt)}.` : ''}
      </Hint>
    </div>
  )
}

/** The check shown: how it went, how it compares with the one before, and the answer to each question. */
function ShownRun({ view, run, running, onChoose }: { view: AnswerCheckView; run: AnswerRun; running: boolean; onChoose: (runId: string) => void }) {
  const before = earlierLine(earlierOf(view))
  return (
    <div className="answers-run" data-testid="answers-run">
      <div className="answers-run-head">
        <strong data-testid="answers-tally">{tallyLine(run)}</strong>
        <span className="muted">
          {run.engine} · {formatTime(run.startedAt)}
          {run.finishedAt === null && !running ? ' · cut short' : ''}
        </span>
        {view.history.length > 1 && <RunChooser history={view.history} value={run.id} onChoose={onChoose} />}
      </div>
      {before && <Hint>{before}</Hint>}
      <MostNamed answered={run.results.filter((r) => r.state === 'ok')} />
      <ul className="answers-list">
        {run.results.map((result, index) => (
          <ResultRow key={index} result={result} />
        ))}
      </ul>
    </div>
  )
}

function RunChooser({ history, value, onChoose }: { history: AnswerCheckView['history']; value: string; onChoose: (runId: string) => void }) {
  return (
    <select className="input answers-history" value={value} onChange={(e) => onChoose(e.target.value)} aria-label="Check to show" data-testid="answers-history">
      {history.map((h) => (
        <option key={h.id} value={h.id}>
          {formatTime(h.startedAt)} · named in {h.named} of {h.asked}
        </option>
      ))}
    </select>
  )
}

/** Who the answers name most and which sites they rest on; nothing when no question was answered. */
function MostNamed({ answered }: { answered: AnswerResult[] }) {
  if (answered.length === 0) return null
  return (
    <dl className="answers-most">
      <div>
        <dt>Named most</dt>
        <dd>{namedMost(answered).map((n) => `${n.name} (${n.count})`).join(', ') || 'no names'}</dd>
      </div>
      <div>
        <dt>Sites the answers rest on</dt>
        <dd>{citedMost(answered).map((c) => `${c.host} (${c.count})`).join(', ') || 'no sources reported'}</dd>
      </div>
    </dl>
  )
}

function ResultRow({ result }: { result: AnswerResult }) {
  const [open, setOpen] = useState(false)
  return (
    <li className="answers-row">
      <div className="answers-row-head">
        <span className="answers-question">{result.question}</span>
        <NamedBadge result={result} />
        {result.productCited && <Badge tone="good">Your site is a source</Badge>}
        <button type="button" className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide the answer' : 'Show the answer'}
        </button>
      </div>
      {result.state === 'ok' && result.named.length > 0 && <span className="muted">Named: {result.named.join(', ')}</span>}
      {open && <AnswerText result={result} />}
    </li>
  )
}

function NamedBadge({ result }: { result: AnswerResult }) {
  if (result.state === 'failed') return <Badge tone="warn">Not answered</Badge>
  return result.productNamed ? <Badge tone="good">Named</Badge> : <Badge>Not named</Badge>
}

/** The answer as it came, or why there is none, with the sources it rests on. */
function AnswerText({ result }: { result: AnswerResult }) {
  return (
    <div className="answers-answer">
      {result.state === 'failed' ? <p>{result.error ?? 'The engine gave no answer that could be read.'}</p> : <p>{result.answer}</p>}
      {result.sources.length > 0 && (
        <ul className="answers-sources">
          {result.sources.map((source) => (
            <li key={source}>{source}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
