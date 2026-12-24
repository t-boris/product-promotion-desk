import { useState } from 'react'
import { Badge, Button, Card, ConfirmAction, Hint } from '../../ui'
import { MAILBOX_LABEL, MAILBOX_TONE } from './labels'
import { FormBox, Note, OutLink, Text, useDesk } from './parts'

/** The working mailbox of the product: two permissions given apart, and what the application never does. */
export function MailboxCard() {
  const { view: { mailbox: m, brand }, run, busy, locked } = useDesk()
  const [open, setOpen] = useState(false)
  const [expected, setExpected] = useState(m.expected || brand.sender)
  const [account, setAccount] = useState(m.alias ? m.connected : m.expected || brand.sender)
  const [password, setPassword] = useState('')
  const [alias, setAlias] = useState(m.alias !== '')
  const connected = m.state === 'connected'
  const other = expected.trim() !== '' && account.trim() !== '' && expected.trim().toLowerCase() !== account.trim().toLowerCase()
  return (
    <Card title="Working mailbox" actions={<Badge tone={MAILBOX_TONE[m.state]}>{MAILBOX_LABEL[m.state]}</Badge>}>
      <div className="stack" data-testid="outreach-mailbox">
        {m.state === 'wrong' && <Note tone="warn"><span>Another mailbox was opened. Expected:</span> <span translate="no">{m.expected}</span>. <span>Opened:</span> <span translate="no">{m.connected}</span>. <span>No correspondence was read and no draft was written.</span></Note>}
        {m.state === 'lost' && <Note tone="warn">Gmail no longer lets the application in. Checks are stopped. Connect the mailbox again: reading goes on from the last complete check.</Note>}
        {m.state === 'off' && <Note>The mailbox is disconnected and its password is deleted from this computer. The letters in Gmail stay where they are. To take the access away in Google as well, delete the app password there. <OutLink href="https://myaccount.google.com/apppasswords">App passwords in Google</OutLink></Note>}
        {m.cloudOn && <Hint tone="warn">The cloud copy is on: addresses, subjects and dates of the campaign go there with the rest of your work and leave this computer. The text of answers is not stored.</Hint>}
        {m.connected && m.state !== 'wrong' && <dl className="kv"><dt>Expected sender</dt><dd translate="no">{m.expected}</dd><dt>Account Gmail let in</dt><dd translate="no">{m.connected}</dd>{m.alias && <><dt>Sends as</dt><dd translate="no">{m.alias}</dd></>}{m.missing.length > 0 && <><dt>Cannot be read</dt><dd>{m.missing.map((x) => <div key={x}>{x}</div>)}</dd></>}</dl>}
        <ul className="outreach-rights">
          <li><div><strong>Read the letters of the campaign</strong><Hint>Sent letters, answers and notices of non-delivery.</Hint></div><Badge tone={connected ? 'good' : 'neutral'}>{connected ? 'On' : 'Off'}</Badge></li>
          <li>
            <div><strong>Write its own drafts</strong><Hint>Turned on apart. Linking letters and reading answers do not need it.</Hint></div>
            {!connected ? <Badge>Off</Badge> : m.drafts ? <Button disabled={busy || locked} onClick={() => void run('outreach.mailbox.drafts', { enabled: false })} data-testid="outreach-drafts-toggle">Turn off</Button> : (
              <ConfirmAction
                label="Turn on" confirmLabel="Turn on" variant="secondary" disabled={busy || locked} testId="outreach-drafts-toggle" confirmTestId="outreach-drafts-confirm" onConfirm={() => run('outreach.mailbox.drafts', { enabled: true })}
                question="The app password already opens the whole mailbox: reading, writing, sending and deleting. The application uses it to put its own drafts into the drafts folder, to read them again and to replace them. It does not send, and it does not touch other drafts or letters."
              />
            )}
          </li>
          <li><div><strong>Send letters</strong><Hint>The application has no such command. You send the letters in Gmail.</Hint></div><Badge>Never</Badge></li>
        </ul>
        {open ? (
          <FormBox
            testId="outreach-connect"
            saveLabel="Connect for reading"
            disabled={!expected.trim() || !account.trim() || !password.trim() || (other && !alias)}
            onCancel={() => { setPassword(''); setOpen(false) }}
            onSubmit={() => run('outreach.mailbox.connect', { input: { expected, account, password, alias: other && alias } })}
          >
            <div className="outreach-fields">
              <Text label="Address the letters are sent from" type="email" value={expected} onChange={setExpected} testId="outreach-expected" />
              <Text label="Gmail account to sign in to" type="email" value={account} onChange={setAccount} testId="outreach-account" />
            </div>
            {other && <label className="row"><input type="checkbox" checked={alias} onChange={(e) => setAlias(e.target.checked)} /> <span>The first address is an alias of this account, and I send the letters from there</span></label>}
            <Text label="App password" type="password" value={password} onChange={setPassword} testId="outreach-password" />
            <Hint tone="warn">An app password opens the whole mailbox: Google has no narrower one. The application reads only the letters of the campaign. The password stays in the keychain of this computer.</Hint>
            <Hint><OutLink href="https://myaccount.google.com/apppasswords">Create an app password in Google</OutLink></Hint>
          </FormBox>
        ) : (
          <div className="row">
            {!connected && <Button disabled={locked} onClick={() => { setExpected(m.expected || brand.sender); setOpen(true) }} data-testid="outreach-connect-open">Connect for reading</Button>}
            {(connected || m.state === 'lost') && <ConfirmAction label="Disconnect the mailbox" question="Disconnect? Checks and drafts stop and the password is deleted from this computer." confirmLabel="Disconnect the mailbox" variant="quiet" disabled={busy} onConfirm={() => run('outreach.mailbox.disconnect')} />}
          </div>
        )}
        <Hint>The mail channel of the product is separate and stays as it is.</Hint>
      </div>
    </Card>
  )
}
