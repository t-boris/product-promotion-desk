import { useState } from 'react'
import { Button, ConfirmAction, Disclosure, Hint } from '../../ui'
import { moment, useDesk } from './parts'

/** Who asked not to be written to, for every campaign of the product. */
export function BannedAddresses() {
  const { view: { noContact, campaign }, run, busy } = useDesk()
  const [address, setAddress] = useState('')
  return (
    <Disclosure title="Do not write to" aside={String(noContact.length)} testId="outreach-banned">
      <Hint>It holds for every campaign of this product, and stays after a campaign is closed and cleaned. Other products are not told.</Hint>
      <ul className="outreach-lines">
        {noContact.map((n) => <li key={n.id}><span><span translate="no">{n.address}</span> <span className="muted small">{moment(n.createdAt, campaign.watch.timezone)}</span></span><ConfirmAction label="Allow again" question="Allow letters to this address again? Do it only if the person said so." confirmLabel="Allow again" variant="quiet" disabled={busy} onConfirm={() => run('outreach.unblock', { id: n.id })} /></li>)}
      </ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void run('outreach.block', { address }).then((ok) => { if (ok) setAddress('') }) }}>
        <input className="input" aria-label="Address, or @domain for a whole company" placeholder="name@company.com, @company.com" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" disabled={busy || !address.trim()}>Add</Button>
      </form>
    </Disclosure>
  )
}
