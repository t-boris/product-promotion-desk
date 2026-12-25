import type { SectionEditResult } from '../../../../shared/types'
import { Button } from '../../ui'
import { FoundSources } from './FoundSources'
import { newPart, oldPart } from './section-assist'
import type { Proposal } from './use-section-change'

/** The selected part as it is and as the AI would have it, side by side, with the choice between them. */
export function SectionProposal({ proposal, disabled, onUse, onKeep }: { proposal: Proposal; disabled: boolean; onUse: () => void; onKeep: () => void }) {
  const { asked, result } = proposal
  return (
    <div className="section-proposal" data-testid="section-proposal">
      <div className="section-proposal-pair">
        <div className="section-proposal-side">
          <span className="field-label">Now</span>
          <div className="section-proposal-text" data-testid="section-proposal-old">
            {oldPart(asked.text, result)}
          </div>
        </div>
        <div className="section-proposal-side section-proposal-new">
          <span className="field-label">The AI&rsquo;s version</span>
          <div className="section-proposal-text" data-testid="section-proposal-new">
            {newPart(result)}
          </div>
        </div>
      </div>
      <ProposalNotes notes={result.notes} />
      <FoundSources sources={result.sources ?? []} />
      <div className="section-proposal-actions">
        <Button variant="secondary" onClick={onUse} disabled={disabled} data-testid="section-use">
          Use this
        </Button>
        <Button variant="ghost" onClick={onKeep} data-testid="section-keep">
          Keep mine
        </Button>
      </div>
    </div>
  )
}

function ProposalNotes({ notes }: { notes: SectionEditResult['notes'] }) {
  if (notes.length === 0) return null
  return (
    <ul className="material-notes">
      {notes.map((note) => (
        <li key={note} className="muted small">
          {note}
        </li>
      ))}
    </ul>
  )
}
