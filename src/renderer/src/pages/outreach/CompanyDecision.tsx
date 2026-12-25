import { useState } from 'react'
import type { Company } from '../../../../shared/outreach'
import { Button } from '../../ui'
import { GROUP_LABEL } from './labels'
import { FormBox, Text, useDesk } from './parts'

/** The form that is open on the card of a company: one at a time. `first` and `reserve` ask why the owner writes again. */
export type CardMode = 'edit' | 'exclude' | 'contact' | 'sent' | 'first' | 'reserve' | null

/** The group the owner puts the company in, and the reason where one is asked for. */
export function CompanyDecision({ c, mode, setMode, wroteBefore }: { c: Company; mode: CardMode; setMode: (next: CardMode) => void; /** Another campaign of the product wrote to it. */ wroteBefore: boolean }) {
  const { run, busy, locked } = useDesk()
  const [reason, setReason] = useState('')
  const choose = (group: 'first' | 'reserve' | 'later'): void => {
    if (wroteBefore && !c.again && group !== 'later') setMode(group)
    else void run('outreach.company.decide', { id: c.id, group, reason: '' })
  }
  return (
    <>
      {!locked && mode !== 'edit' && (
        <div className="row outreach-filter" data-testid="outreach-decide">
          {(['first', 'reserve', 'later'] as const).map((g) => <Button key={g} variant={c.group === g ? 'secondary' : 'ghost'} aria-pressed={c.group === g} disabled={busy} onClick={() => choose(g)}>{GROUP_LABEL[g]}</Button>)}
          <Button disabled={busy} onClick={() => setMode('exclude')}>Leave out…</Button>
        </div>
      )}
      {(mode === 'first' || mode === 'reserve') && <FormBox disabled={!reason.trim()} onCancel={() => setMode(null)} onSubmit={() => run('outreach.company.decide', { id: c.id, group: mode, reason })}><Text label="Why you write again" value={reason} onChange={setReason} /></FormBox>}
      {mode === 'exclude' && <FormBox saveLabel="Leave out" disabled={!reason.trim()} onCancel={() => setMode(null)} onSubmit={() => run('outreach.company.decide', { id: c.id, group: 'excluded', reason })}><Text label="Why it is left out" value={reason} onChange={setReason} /></FormBox>}
    </>
  )
}
