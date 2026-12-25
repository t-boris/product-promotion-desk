import type { Account, AgentRun } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { AgentRunPanel } from './AgentRunPanel'

type PageTaskKind = 'create_page' | 'fill_page'

const isPageRun = (run: AgentRun | null | undefined): run is AgentRun => run?.kind === 'create_page' || run?.kind === 'fill_page'

/** One of the AI's two tasks with a Page, done in `browserAccount`'s browser: why it cannot start now (null when it can), and starting it. */
function usePageTask(kind: PageTaskKind, pageAccount: Account, browserAccount: Account) {
  const task = { accountId: browserAccount.id, kind, sourceAccountId: pageAccount.id }
  const canStart = useQuery('agent.canStart', task, ['accounts', 'settings', 'products'])
  const [start, starting] = useAction(() => call('agent.start', task))
  const reason = canStart.data && !canStart.data.ready ? canStart.data.reason : null
  return { kind, reason, start, starting: starting.busy, error: starting.error }
}

/** The button of a task; it says what the task is doing while it starts and runs. */
function PageTaskButton({ task, busy, run, label, runningLabel, testId }: { task: ReturnType<typeof usePageTask>; busy: boolean; run: AgentRun | null | undefined; label: string; runningLabel: string; testId: string }) {
  const restingLabel = run?.status === 'running' && run.kind === task.kind ? runningLabel : label
  return (
    <Button variant="secondary" icon="sparkles" onClick={() => void task.start()} disabled={busy || task.reason !== null} title={task.reason ?? undefined} data-testid={testId}>
      {task.starting ? 'Starting…' : restingLabel}
    </Button>
  )
}

/** The AI creates the Page, or fills an existing one, in the chosen browser; its run is shown below the buttons. */
export function PageAiButtons({ pageAccount, browserAccount }: { pageAccount: Account; browserAccount: Account }) {
  const agent = useQuery('agent.state', { accountId: browserAccount.id }, ['accounts'])
  const create = usePageTask('create_page', pageAccount, browserAccount)
  const fill = usePageTask('fill_page', pageAccount, browserAccount)
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: browserAccount.id }))

  const run = agent.data
  const working = run?.status === 'running'
  const busy = create.starting || fill.starting || working
  const reason = create.reason || fill.reason

  return (
    <>
      <PageTaskButton task={create} busy={busy} run={run} label="Create Page with AI" runningLabel="Creating Page…" testId={`fb-page-ai-${pageAccount.id}`} />
      <PageTaskButton task={fill} busy={busy} run={run} label="Fill / update Page with AI" runningLabel="Filling Page…" testId={`fb-page-fill-ai-${pageAccount.id}`} />
      {reason && !working && (
        <span className="muted small row-note" data-testid={`fb-page-ai-reason-${pageAccount.id}`}>
          {reason}
        </span>
      )}
      <ErrorNote error={create.error ?? fill.error ?? stopping.error} />
      {isPageRun(run) && (
        <div className="fb-page-run">
          <AgentRunPanel run={run} onStop={() => void stop()} stopping={stopping.busy} testId={`fb-page-run-${pageAccount.id}`} />
        </div>
      )}
    </>
  )
}
