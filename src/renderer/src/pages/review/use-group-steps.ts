import { useState } from 'react'
import type { Id, PostGroupOutcome, PostGroupResult, PostVersion } from '../../../../shared/types'
import { call } from '../../hooks'
import { groupStamp, seenOf, type GroupStep, type ReportedStep } from './post-group'

/** What a step reported, kept with the group as it was when it reported (`groupStamp`): once a version changes the report is about a group that no longer is. */
export interface Report {
  step: ReportedStep
  results: PostGroupResult[]
  stamp: string
}

/** The steps of a group of posts, the one that is running, and what the last one reported or refused. */
export interface GroupSteps {
  /** The step that is running, or null. */
  running: GroupStep | null
  error: string | null
  report: Report | null
  adapt: () => Promise<void>
  /** The AI writes one version again, over the owner's changes. */
  startOver: (opportunityId: Id) => Promise<void>
  approve: () => Promise<void>
  /** `at`: the time as the date field gives it. */
  scheduleAll: (at: string) => Promise<void>
  spreadSlots: () => Promise<void>
  send: () => Promise<void>
  remove: () => Promise<void>
}

/** `versions`: the group as it is on the screen, which is what the owner approves and schedules. */
export function useGroupSteps(id: Id, versions: readonly PostVersion[]): GroupSteps {
  const [work, setWork] = useState<{ step: GroupStep | null; error: string | null }>({ step: null, error: null })
  const [report, setReport] = useState<Report | null>(null)

  /** One step of the group: its words while it runs, its report when it is done, its refusal when it failed. The rest of the screen stays usable. */
  async function run(step: GroupStep, doStep: () => Promise<PostGroupOutcome | null>): Promise<void> {
    setWork({ step, error: null })
    setReport(null)
    try {
      const outcome = await doStep()
      if (outcome && step !== 'remove') setReport({ step, results: outcome.results, stamp: groupStamp(outcome.card.versions) })
      setWork({ step: null, error: null })
    } catch (e) {
      setWork({ step: null, error: e instanceof Error ? e.message : String(e) })
    }
  }

  return {
    running: work.step,
    error: work.error,
    report,
    adapt: () => run('adapt', () => call('postGroups.adapt', { id })),
    startOver: (opportunityId) => run('adapt', () => call('postGroups.adapt', { id, opportunityIds: [opportunityId], force: true })),
    // What the owner approves or schedules is what is on the screen: the draft of each version as these cards show it.
    approve: () => run('approve', () => call('postGroups.approve', { id, seen: seenOf(versions) })),
    scheduleAll: (at) => run('schedule', () => call('postGroups.schedule', { id, at: new Date(at).toISOString(), seen: seenOf(versions) })),
    spreadSlots: () => run('spread', () => call('postGroups.enqueue', { id, seen: seenOf(versions) })),
    send: () => run('send', () => call('postGroups.sendAll', { id })),
    remove: () =>
      run('remove', async () => {
        await call('postGroups.remove', { id })
        return null
      })
  }
}
