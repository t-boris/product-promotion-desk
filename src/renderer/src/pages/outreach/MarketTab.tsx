import { useState, type ReactNode } from 'react'
import type { ResearchBasis } from '../../../../shared/outreach'
import { outreachHref } from '../../route'
import { Button, Card, Disclosure, EmptyState, Hint } from '../../ui'
import { GroundsCard } from './GroundsCard'
import { Fact, FormBox, Note, Text, moment, useDesk } from './parts'
import { NEW_QUERY, SearchPlan, type QueryDraft } from './SearchPlan'
import { Sources } from './Sources'

export function MarketTab() {
  const { view: { queries, findings } } = useDesk()
  const [adding, setAdding] = useState<'query' | 'link' | null>(null)
  const [query, setQuery] = useState<QueryDraft>(NEW_QUERY)
  const [link, setLink] = useState<LinkDraft>({ url: '', direction: '' })
  const openQuery = (draft: QueryDraft): void => { setQuery(draft); setAdding('query') }
  const openLink = (): void => setAdding('link')
  const close = (): void => setAdding(null)
  return (
    <>
      <StudyChanged />
      <StudyBasis />
      {queries.length === 0 && findings.length === 0 && adding === null
        ? <NotStudied />
        : <SearchPlan draft={adding === 'query' ? query : null} onOpen={openQuery} onChange={setQuery} onClose={close} />}
      <GroundsCard />
      {(findings.length > 0 || adding === 'link') && (
        <SourcesCard onAddLink={openLink}>
          {adding === 'link' && <LinkForm link={link} onChange={setLink} onClose={close} />}
        </SourcesCard>
      )}
      <FirstLink onAddLink={openLink} />
    </>
  )
}

// ───────────────────────────── the study behind the campaign ─────────────────────────────

/** Everything a study gave the campaign: the question, what it took for granted, and what it concluded. */
function Basis({ of, title }: { of: ResearchBasis; title: string }) {
  return (
    <div>
      <strong>{title}</strong>
      <dl className="kv outreach-kv-wide">
        <Fact label="Version" own={false}>{of.version}</Fact>
        <Fact label="Question">{of.question}</Fact>
        <Fact label="Assumptions">{of.assumptions.length > 0 && <ul>{of.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>}</Fact>
        <Fact label="Conclusion">{of.conclusion && <span className="outreach-words">{of.conclusion}</span>}</Fact>
      </dl>
    </div>
  )
}

function StudyChanged() {
  const { view: { researchNow, campaign: { research } }, run, busy, locked } = useDesk()
  if (!researchNow || locked) return null
  const take = (choice: 'accept' | 'keep'): void => void run('outreach.research', { choice })
  return (
    <Note tone="warn" actions={<><Button disabled={busy} onClick={() => take('accept')}>Take the new version</Button><Button disabled={busy} onClick={() => take('keep')}>Keep the old version</Button></>}>
      The study has changed since this campaign took its conclusion. Letters that were sent keep what they were based on.
      <Disclosure title="Compare the versions"><div className="outreach-two">{research && <Basis of={research} title="In the campaign" />}<Basis of={researchNow} title="In the study now" /></div></Disclosure>
    </Note>
  )
}

function StudyBasis() {
  const { view: { campaign: { research, researchHistory, watch } } } = useDesk()
  if (!research) return null
  const history = researchHistory ?? [], zone = watch.timezone
  return (
    <Disclosure title="The study the campaign rests on" aside={String(history.length + 1)} testId="outreach-basis">
      <Basis of={research} title="Now" />
      {[...history].reverse().map((b, i) => (
        <Disclosure key={`${b.takenAt}-${i}`} title={`Version ${b.version}`} aside={moment(b.takenAt, zone)}>
          <Basis of={b} title="Earlier" />
          <Hint><span>What was found and sent before this day rests on it:</span> <span>{moment(b.replacedAt, zone)}</span></Hint>
        </Disclosure>
      ))}
    </Disclosure>
  )
}

function NotStudied() {
  const { view: { campaign }, run, idle, locked } = useDesk()
  return (
    <EmptyState
      title="The market is not studied yet" art="list"
      action={!locked && <><Button variant="primary" disabled={idle} onClick={() => void run('outreach.plan')} data-testid="outreach-plan">Plan the search</Button><Button onClick={() => (window.location.hash = outreachHref(campaign.id, 'import'))}>Link sent letters</Button></>}
    >
      The AI proposes what to look for, and you see the plan before anything is searched. If the letters are sent already, this step can be left out.
    </EmptyState>
  )
}

// ───────────────────────────── the sources ─────────────────────────────

interface LinkDraft { url: string; direction: string }

/** The pages that were found; `children` is the form of a new link while it is open. */
function SourcesCard({ onAddLink, children }: { onAddLink: () => void; children: ReactNode }) {
  const { view: { findings }, locked } = useDesk()
  const unread = findings.some((f) => !f.excluded && f.read !== 'full')
  return (
    <Card title="Sources" actions={!locked && <Button onClick={onAddLink} data-testid="outreach-add-link">Add a link</Button>}>
      {children}
      {unread && <Hint tone="warn">Some pages were read in part or did not open. They are marked and are not taken for a "no".</Hint>}
      <Sources findings={findings} />
    </Card>
  )
}

/** While nothing is found there is no card of sources to add a link in, so the way to one stands by itself. */
function FirstLink({ onAddLink }: { onAddLink: () => void }) {
  const { view: { queries, findings }, locked } = useDesk()
  if (findings.length > 0 || queries.length === 0 || locked) return null
  return <div><Button onClick={onAddLink}>Add a link</Button></div>
}

function LinkForm({ link, onChange, onClose }: { link: LinkDraft; onChange: (next: LinkDraft) => void; onClose: () => void }) {
  const { run, idle } = useDesk()
  return (
    <FormBox saveLabel="Read the page" onCancel={onClose} disabled={idle || !link.url.trim()} onSubmit={() => run('outreach.link', { input: link })}>
      <Text label="Address of the page" type="url" value={link.url} onChange={(url) => onChange({ ...link, url })} />
      <Text label="Direction of the offer" value={link.direction} onChange={(direction) => onChange({ ...link, direction })} />
    </FormBox>
  )
}
