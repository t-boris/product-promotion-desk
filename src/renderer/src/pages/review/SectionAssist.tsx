import { useId, type KeyboardEvent } from 'react'
import { AiProgressPanel } from '../../AiProgress'
import type { Blocked } from '../../assist/block'
import { Button, ErrorNote, Hint } from '../../ui'
import { changeReason, MAX_WISH, QUICKS, selectedWord } from './section-assist'
import { SectionProposal } from './SectionProposal'
import { useSectionChange, type SectionChange, type SectionChangeInput } from './use-section-change'
import './section-assist.css'

/**
 * "Change a part" in the post editor: the owner selects some of the text, presses a quick word (shorter, longer, simpler, warmer, rewrite) or says in their own words what should
 * change, and the AI returns a new version of only that part. The old and the new are shown side by side; "Use this" puts the new part in place of the selected one, "Keep mine"
 * drops it. Nothing outside the selection can change, and nothing is saved: the owner saves the post. The AI controls are never the filled button (V-10).
 */
export function SectionAssist({ blocked, disabled, ...input }: SectionChangeInput & { blocked: Blocked | null; disabled: boolean }) {
  const { range, ai } = input
  const id = useId()
  const change = useSectionChange(input)
  const { busy, proposal } = change
  const off = disabled || blocked !== null || busy || changeReason(range) !== null

  return (
    <div className="section-assist" data-testid="section-assist">
      <div className="section-assist-head">
        <span className="field-label">Change a part</span>
        <span className="muted small" data-testid="section-assist-state">
          {range ? selectedWord(range) : 'Select some of the text below, then say what should change.'}
        </span>
      </div>
      <ChangeRow wishId={`${id}-wish`} change={change} off={off} locked={disabled || busy} />
      <WhyNoAi blocked={blocked} />
      {busy && <AiProgressPanel subject={ai.opportunityId ?? ai.channelId} />}
      <ErrorNote error={change.error} />
      {change.skipped && (
        <p className="hint" role="status" data-testid="section-assist-skipped">
          The text changed while the AI was working, so its new part was not used. Select the part again and ask again.
        </p>
      )}
      {proposal && <SectionProposal proposal={proposal} disabled={disabled} onUse={change.use} onKeep={change.keep} />}
    </div>
  )
}

/** Why the AI cannot be asked here, with the link that fixes it. */
function WhyNoAi({ blocked }: { blocked: Blocked | null }) {
  if (!blocked) return null
  return (
    <Hint tone="warn" data-testid="section-assist-blocked">
      {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
    </Hint>
  )
}

/** What should change: a quick word, or the owner's own wish. `off`: nothing can be asked now; `locked`: the wish cannot be typed either. */
function ChangeRow({ wishId, change, off, locked }: { wishId: string; change: SectionChange; off: boolean; locked: boolean }) {
  const { wish, ask } = change
  const askWish = off || wish.trim() === '' ? null : () => ask(undefined)
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' || !askWish) return
    event.preventDefault()
    askWish()
  }
  return (
    <div className="section-assist-row">
      <div className="section-assist-quick" role="group" aria-label="Quick changes">
        {QUICKS.map((q) => (
          <Button key={q.value} variant="ghost" title={q.title} disabled={off} onClick={() => ask(q.value)} data-testid={`section-quick-${q.value}`}>
            {q.label}
          </Button>
        ))}
      </div>
      <input
        id={wishId}
        className="input section-assist-wish"
        value={wish}
        onChange={(e) => change.setWish(e.target.value)}
        onKeyDown={onKey}
        disabled={locked}
        maxLength={MAX_WISH}
        placeholder="…or say what to change, for example: add an example"
        aria-label="What should change in the selected part"
        data-testid="section-assist-wish"
      />
      <Button variant="secondary" icon="sparkles" onClick={() => ask(undefined)} disabled={askWish === null} data-testid="section-assist-ask">
        {change.busy ? 'Thinking…' : 'Change with AI'}
      </Button>
    </div>
  )
}
