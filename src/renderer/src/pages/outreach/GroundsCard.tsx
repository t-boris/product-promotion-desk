// Where a test is worth trying: what the sources say for and against every direction of the offer.
import type { Finding, Kept, Stance } from '../../../../shared/outreach'
import { Card, Disclosure, Hint } from '../../ui'
import { OutLink, useDesk } from './parts'

const SIDES = [['for', 'Arguments for'], ['against', 'Arguments against'], ['unclear', 'Unclear']] as const

/** Every direction of the offer a page speaks about, its own one first. */
export const directionsOf = (f: Finding): string[] => [f.direction, ...(f.also ?? []).map((a) => a.direction)].filter(Boolean)
/** A finding speaks about its own direction and about every other one the same page was found for. */
const saysAbout = (f: Finding, direction: string): Stance | null => (f.direction === direction ? f.stance : f.also?.find((a) => a.direction === direction)?.stance ?? null)

export function GroundsCard() {
  const { view: { findings } } = useDesk()
  const good = findings.filter((f) => !f.excluded && f.read !== 'unavailable')
  const directions = [...new Set(good.flatMap(directionsOf))]
  if (directions.length === 0) return null
  return (
    <Card title="Where there are grounds for a test">
      <div className="outreach-cards">{directions.map((d) => <Direction key={d} name={d} findings={good} />)}</div>
      <Hint>Companies and cases are counted, not pages. The numbers describe what was found, not the size of the market.</Hint>
    </Card>
  )
}

function Direction({ name, findings }: { name: string; findings: Kept<'finding'>[] }) {
  const sides = SIDES.map(([stance, label]) => ({ stance, label, found: findings.filter((f) => saysAbout(f, name) === stance) }))
  const nameless = sides.some((s) => s.found.some((f) => !f.about.trim()))
  return (
    <section>
      <h4 translate="no">{name}</h4>
      {sides.map(({ stance, label, found }) => <Arguments key={stance} label={label} found={found} />)}
      {nameless && <Hint tone="warn">Some pages do not say whom they are about. They are counted one by one, and two of them may tell of the same case.</Hint>}
    </section>
  )
}

/** The pages of one side. Counted are the companies and cases they tell of, so two pages about one case are one. */
function Arguments({ label, found }: { label: string; found: Kept<'finding'>[] }) {
  if (found.length === 0) return <dl className="kv outreach-kv-short"><dt>{label}</dt><dd>0</dd></dl>
  const cases = new Set(found.map((f) => f.about.toLowerCase() || f.url)).size
  return (
    <Disclosure title={label} aside={String(cases)}>
      <ul>{found.map((f) => <li key={f.id}><OutLink href={f.url}><span translate="no">{f.title || f.url}</span></OutLink> <span translate="no" className="muted small">{f.summary}</span></li>)}</ul>
    </Disclosure>
  )
}
