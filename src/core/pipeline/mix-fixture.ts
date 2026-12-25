// Shared by the tests of the content mix: the answers of the scripted AI and the moves a test makes. The tests own their world, so the tools are given
// a way to reach the current one.

import type { MixSetting } from '../../shared/types'
import type { World } from './test-fixture'

export const DAY = 86_400_000
export const POST = { topic: 'Charts', title: 'How charts work', text: 'A natal chart is built from your birth date, time and place.', link: '', rationale: 'from c1', usedClaimIds: ['c1'] }
export const UPDATE = { title: 'The birth time bug is fixed', text: 'I fixed the bug that put the birth time in the wrong place.', link: '', rationale: 'from the note', addsFactsBeyondNote: false }
export const NOTE = 'Fixed the bug that put the birth time in the wrong place'

export const mix = (...entries: Partial<MixSetting>[]): MixSetting[] => (entries.length > 0 ? entries : [{}]).map((e) => ({ kind: 'product_post', enabled: true, everyDays: 7, ...e }))

export function mixTools(current: () => World) {
  const withMix = (settings: MixSetting[]): void => current().setSettings(current().channel.id, { mix: settings })
  const run = (): Promise<number> => current().core.services.mix!.runDue()
  const drafts = (): { id: string; state: string; reason: string }[] =>
    current().core.db.prepare("SELECT id, state, reason FROM opportunities WHERE kind = 'standalone' ORDER BY rowid").all() as { id: string; state: string; reason: string }[]
  const count = (table: string): number => (current().core.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
  const script = (label: 'draft.publication' | 'draft.update', value: Record<string, unknown>): void => {
    current().engine.on(label, JSON.stringify(value))
  }
  const note = async (text = NOTE): Promise<string> => (await current().core.router.call('updates.add', { productId: current().product.id, text })).id
  return { withMix, run, drafts, count, script, note }
}
