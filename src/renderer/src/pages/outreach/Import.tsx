import { outreachHref } from '../../route'
import { Badge, Button, Card, ErrorNote, Hint } from '../../ui'
import { FoundLetters } from './FoundLetters'
import { MailboxCard } from './MailboxCard'
import { Note, Text, useDesk } from './parts'
import { useSentLetters, type SentSearch } from './useSentLetters'

/** Links letters the owner has sent before. It only reads: no draft and no letter is made. */
export function ImportLetters() {
  const { view, campaign } = useDesk()
  const { search, changeSearch, rows, changeLetter, linked, find, finding, link, linking } = useSentLetters()
  const toCampaign = <Button onClick={() => (window.location.hash = outreachHref(campaign.campaignId, 'replies'))} data-testid="outreach-import-done">Open the campaign</Button>
  return (
    <>
      <Card title="Link sent letters" actions={toCampaign}>
        <Hint>The application only reads the mail. No letter and no draft is made. Letters that were sent already need neither a postal address nor the wording of refusal.</Hint>
      </Card>
      {view.mailbox.state === 'connected' ? (
        <Card title="Where to look">
          <SearchForm search={search} onChange={changeSearch} finding={finding.busy} found={!!rows?.length} onFind={() => void find()} />
          <ErrorNote error={finding.error ?? linking.error} />
        </Card>
      ) : <MailboxCard />}
      {rows?.length === 0 && <Note>No letter fits. The sent mail of these days was read completely. Check the period, the domains and the mailbox. A company can also be added by hand, but then its letter is not confirmed.</Note>}
      {rows && rows.length > 0 && <FoundLetters rows={rows} onChange={changeLetter} linking={linking.busy} onLink={() => void link()} />}
      {linked !== null && (
        <Note tone="good" actions={toCampaign} testId="outreach-import-result">{linked > 0 ? `Letters linked: ${linked}. Whether they were delivered is not known.` : 'Nothing new: these letters are linked already.'}</Note>
      )}
    </>
  )
}

/** The days, the recipients and the words to look for. `found`: letters are listed below, so the next step is there and not here. */
function SearchForm({ search, onChange, finding, found, onFind }: { search: SentSearch; onChange: (patch: Partial<SentSearch>) => void; finding: boolean; found: boolean; onFind: () => void }) {
  const { view, idle } = useDesk()
  return (
    <form className="outreach-form" onSubmit={(e) => { e.preventDefault(); if (!idle && !finding) onFind() }} data-testid="outreach-import">
      <p><Badge tone="good">Reading</Badge> <span translate="no">{view.mailbox.connected}</span></p>
      <div className="outreach-fields">
        <Text label="Sent from" type="date" value={search.from} onChange={(from) => onChange({ from })} testId="outreach-import-from" />
        <Text label="Sent until" type="date" value={search.to} onChange={(to) => onChange({ to })} testId="outreach-import-to" />
        <Text label="Words in the subject" value={search.words} onChange={(words) => onChange({ words })} />
      </div>
      <Text label="Domains or addresses of the recipients" rows={2} value={search.domains} onChange={(domains) => onChange({ domains })} hint="Separated by commas." testId="outreach-import-domains" />
      <div className="row outreach-form-actions"><Button type="submit" variant={found ? 'ghost' : 'primary'} disabled={idle || finding || !search.domains.trim()} data-testid="outreach-import-find">{finding ? 'Looking in the sent mail…' : 'Find letters'}</Button></div>
    </form>
  )
}
