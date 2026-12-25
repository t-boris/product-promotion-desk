import { useState } from 'react'
import { PASSPORT_SECTIONS, type PassportSection, type PassportVersion, type PassportView } from '../../../../shared/types'
import { Badge, Button, Card, ErrorNote, Hint, More } from '../../ui'
import { PassportSections } from '../setup/PassportSections'
import { ClaimForm } from './ClaimForm'
import { SECTION_HINTS, SECTION_LABELS } from './labels'
import { useTabMainVariant } from './LaunchPath'
import { approvalBlocker, summarize, type PassportSummary } from './model'
import { usePassportApproval, type PassportApproval } from './use-passport-approval'
import { VersionsCard } from './VersionsCard'

/** One line of the empty passport's checklist (BUG-019): the section, what belongs there, and "+ Add statement". */
function SectionRow({ section, view }: { section: PassportSection; view: PassportView }) {
  const [adding, setAdding] = useState(false)
  return (
    <li data-testid={`section-${section}`}>
      <div className="checklist-head">
        <span className="checklist-mark" aria-hidden="true" />
        <span className="checklist-text">
          <strong>{SECTION_LABELS[section]}</strong>
          <span className="hint">{SECTION_HINTS[section]}</span>
        </span>
        <Button variant="quiet" className="accent" onClick={() => setAdding(true)} disabled={adding} aria-label={`Add statement to ${SECTION_LABELS[section]}`} data-testid={`add-claim-${section}`}>
          + Add statement
        </Button>
      </div>
      {adding && <ClaimForm productId={view.product.id} section={section} onDone={() => setAdding(false)} />}
    </li>
  )
}

type MainVariant = ReturnType<typeof useTabMainVariant>

function ApproveButton({ approval, blocker, variant }: { approval: PassportApproval; blocker: string | null; variant: MainVariant }) {
  const { approve, approving, approvingAll } = approval
  return (
    <Button
      variant={variant}
      onClick={() => void approve()}
      disabled={blocker !== null || approving.busy || approvingAll.busy}
      title={blocker ?? 'Make this the passport that drafting and review rely on'}
      data-testid="approve-passport"
    >
      {approving.busy ? 'Approving…' : 'Approve passport'}
    </Button>
  )
}

function ApproveAllButton({ approval }: { approval: PassportApproval }) {
  const { bulk, needLook, approveAll, approving, approvingAll } = approval
  if (bulk.length === 0) return null
  return (
    <Button onClick={() => void approveAll()} disabled={approvingAll.busy || approving.busy} title={needLook.length > 0 ? `${needLook.length} more need a look first: unknown, conflicting or unconfirmed.` : undefined} data-testid="approve-all-claims">
      {approvingAll.busy ? 'Approving…' : `Approve all ${bulk.length} proposed`}
    </Button>
  )
}

function ReviewCounts({ summary }: { summary: PassportSummary }) {
  return (
    <span className="hint">
      {summary.approved} approved · {summary.proposed} to review
    </span>
  )
}

function HowItWorks() {
  return (
    <More label="How the passport works">
      <Hint>Only approved statements are used for drafting and checks.</Hint>
      <Hint>Your edits go into a new draft; the approved version stays as it was until you approve the draft.</Hint>
    </More>
  )
}

/** The card of a passport with nothing in it: the next step is the analysis. */
function EmptyPassport({ summary, approval, blocker, mainVariant, onOpenAnalysis }: { summary: PassportSummary; approval: PassportApproval; blocker: string | null; mainVariant: MainVariant; onOpenAnalysis: () => void }) {
  return (
    <Card title="Product passport">
      <div className="stack">
        <p className="passport-lead" data-testid="passport-empty-lead">
          <strong>No passport yet.</strong> Run the analysis to draft it from your sources, or add the first statement yourself.
        </p>
        <div className="row">
          <Button variant={mainVariant} onClick={onOpenAnalysis} data-testid="passport-open-analysis">
            Open Analysis
          </Button>
          <ApproveButton approval={approval} blocker={blocker} variant="ghost" />
          <Hint data-testid="approve-blocker">Nothing to approve yet.</Hint>
        </div>
        <div className="row" data-testid="passport-status">
          <ReviewCounts summary={summary} />
        </div>
        <HowItWorks />
        <ErrorNote error={approval.approving.error} />
      </div>
    </Card>
  )
}

/** The sections of an empty passport, each with what belongs there. */
function SectionChecklist({ view }: { view: PassportView }) {
  return (
    <Card title="Sections">
      <ol className="passport-checklist">
        {PASSPORT_SECTIONS.map((section) => (
          <SectionRow key={section} section={section} view={view} />
        ))}
      </ol>
    </Card>
  )
}

function VersionBadge({ version }: { version: PassportVersion | null }) {
  if (!version) return <Badge>No passport yet</Badge>
  const approved = version.status === 'approved'
  return (
    <>
      <strong>Version {version.version}</strong>
      <Badge tone={approved ? 'good' : 'warn'}>{approved ? 'Approved' : 'Draft'}</Badge>
    </>
  )
}

/** What needs the owner's look before the passport is approved. */
function PassportWarnings({ summary }: { summary: PassportSummary }) {
  return (
    <>
      {summary.unresolvedContradictions > 0 && (
        <div className="error-note" role="alert" data-testid="contradiction-banner">
          {summary.unresolvedContradictions} contradiction{summary.unresolvedContradictions === 1 ? '' : 's'} between sources. Neither version has been chosen: settle or dismiss each one before approving.
        </div>
      )}
      {summary.unconfirmed > 0 && (
        <div className="note warn" data-testid="unconfirmed-banner">
          {summary.unconfirmed} statement{summary.unconfirmed === 1 ? '' : 's'} found only in the project code. Confirm that users can really use {summary.unconfirmed === 1 ? 'it' : 'them'} before approving.
        </div>
      )}
    </>
  )
}

/** The card of a passport with statements: its version, what stands in the way of the approval, and the approval itself. */
function PassportCard({ version, summary, approval, blocker, mainVariant }: { version: PassportVersion | null; summary: PassportSummary; approval: PassportApproval; blocker: string | null; mainVariant: MainVariant }) {
  return (
    <Card
      title="Product passport"
      actions={
        <>
          <ApproveAllButton approval={approval} />
          <ApproveButton approval={approval} blocker={blocker} variant={mainVariant} />
        </>
      }
    >
      <div className="stack">
        <div className="row" data-testid="passport-status">
          <VersionBadge version={version} />
          <ReviewCounts summary={summary} />
        </div>
        {/* The reason the button is off stands next to it, at reading size, not as a small grey line below the banners. */}
        {blocker && (
          <Hint tone={version?.status === 'draft' ? 'strong' : undefined} className="blocker" data-testid="approve-blocker">
            {blocker}
          </Hint>
        )}
        <HowItWorks />
        <PassportWarnings summary={summary} />
        <ErrorNote error={approval.approving.error ?? approval.approvingAll.error} />
      </div>
    </Card>
  )
}

export function PassportTab({ view, onOpenAnalysis }: { view: PassportView; /** Opens the Analysis tab, the usual way to fill an empty passport. */ onOpenAnalysis: () => void }) {
  const summary = summarize(view.claims)
  const blocker = approvalBlocker(view)
  const approval = usePassportApproval(view)
  // No statement and no approved passport: the next step is the analysis, not the approval (BUG-019). A draft emptied by
  // deleting every statement of an approved passport keeps the usual layout, with its version and the approved badge.
  const empty = view.claims.length === 0 && view.product.activePassportVersionId === null
  // "Approve passport" is the main action of a passport with statements while the passport is the path's next stage, unless a statement form is
  // open (it owns the filled button). Once the passport is approved the next stage owns it and this is a bezel (BUG-065).
  const mainVariant = useTabMainVariant('passport')
  const card = { summary, approval, blocker, mainVariant }

  return (
    <div className="stack" data-testid="passport-tab">
      {empty ? <EmptyPassport {...card} onOpenAnalysis={onOpenAnalysis} /> : <PassportCard {...card} version={view.version} />}
      {empty ? <SectionChecklist view={view} /> : <PassportSections view={view} />}
      <VersionsCard productId={view.product.id} />
    </div>
  )
}
