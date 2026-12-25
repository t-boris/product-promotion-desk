import { useState } from 'react'
import { Badge, Button, Card, ConfirmAction, Hint } from '../../ui'
import { MAILBOX_LABEL, MAILBOX_TONE } from './labels'
import { FormBox, Note, OutLink, Text, useDesk } from './parts'

const APP_PASSWORDS = 'https://myaccount.google.com/apppasswords'

/** What the owner types to connect the mailbox; `alias` says that the expected address is an alias of the account. */
interface SignIn { expected: string; account: string; password: string; alias: boolean }

/** The working mailbox of the product: two permissions given apart, and what the application never does. */
export function MailboxCard() {
  const { view: { mailbox: m, brand } } = useDesk()
  const [open, setOpen] = useState(false)
  const [signIn, setSignIn] = useState<SignIn>({ expected: m.expected || brand.sender, account: m.alias ? m.connected : m.expected || brand.sender, password: '', alias: m.alias !== '' })
  const change = (patch: Partial<SignIn>): void => setSignIn((now) => ({ ...now, ...patch }))
  const openForm = (): void => { change({ expected: m.expected || brand.sender }); setOpen(true) }
  const closeForm = (): void => { change({ password: '' }); setOpen(false) }
  return (
    <Card title="Working mailbox" actions={<Badge tone={MAILBOX_TONE[m.state]}>{MAILBOX_LABEL[m.state]}</Badge>}>
      <div className="stack" data-testid="outreach-mailbox">
        <MailboxTrouble />
        {m.cloudOn && <Hint tone="warn">The cloud copy is on: addresses, subjects and dates of the campaign go there with the rest of your work and leave this computer. The text of answers is not stored.</Hint>}
        {m.connected && m.state !== 'wrong' && <MailboxAddresses />}
        <MailboxRights />
        {open ? <ConnectForm signIn={signIn} onChange={change} onClose={closeForm} /> : <MailboxActions onConnect={openForm} />}
        <Hint>The mail channel of the product is separate and stays as it is.</Hint>
      </div>
    </Card>
  )
}

function MailboxTrouble() {
  const { view: { mailbox: m } } = useDesk()
  return (
    <>
      {m.state === 'wrong' && <Note tone="warn"><span>Another mailbox was opened. Expected:</span> <span translate="no">{m.expected}</span>. <span>Opened:</span> <span translate="no">{m.connected}</span>. <span>No correspondence was read and no draft was written.</span></Note>}
      {m.state === 'lost' && <Note tone="warn">Gmail no longer lets the application in. Checks are stopped. Connect the mailbox again: reading goes on from the last complete check.</Note>}
      {m.state === 'off' && <Note>The mailbox is disconnected and its password is deleted from this computer. The letters in Gmail stay where they are. To take the access away in Google as well, delete the app password there. <OutLink href={APP_PASSWORDS}>App passwords in Google</OutLink></Note>}
    </>
  )
}

function MailboxAddresses() {
  const { view: { mailbox: m } } = useDesk()
  return (
    <dl className="kv">
      <dt>Expected sender</dt><dd translate="no">{m.expected}</dd>
      <dt>Account Gmail let in</dt><dd translate="no">{m.connected}</dd>
      {m.alias && <><dt>Sends as</dt><dd translate="no">{m.alias}</dd></>}
      {m.missing.length > 0 && <><dt>Cannot be read</dt><dd>{m.missing.map((x) => <div key={x}>{x}</div>)}</dd></>}
    </dl>
  )
}

function MailboxRights() {
  const { view: { mailbox: m } } = useDesk()
  const connected = m.state === 'connected'
  return (
    <ul className="outreach-rights">
      <li><div><strong>Read the letters of the campaign</strong><Hint>Sent letters, answers and notices of non-delivery.</Hint></div><Badge tone={connected ? 'good' : 'neutral'}>{connected ? 'On' : 'Off'}</Badge></li>
      <li>
        <div><strong>Write its own drafts</strong><Hint>Turned on apart. Linking letters and reading answers do not need it.</Hint></div>
        {connected ? <DraftsSwitch on={m.drafts} /> : <Badge>Off</Badge>}
      </li>
      <li><div><strong>Send letters</strong><Hint>The application has no such command. You send the letters in Gmail.</Hint></div><Badge>Never</Badge></li>
    </ul>
  )
}

/** Turning drafts on is confirmed, because the password behind it opens more than drafts. */
function DraftsSwitch({ on }: { on: boolean }) {
  const { run, busy, locked } = useDesk()
  if (on) return <Button disabled={busy || locked} onClick={() => void run('outreach.mailbox.drafts', { enabled: false })} data-testid="outreach-drafts-toggle">Turn off</Button>
  return (
    <ConfirmAction
      label="Turn on" confirmLabel="Turn on" variant="secondary" disabled={busy || locked} testId="outreach-drafts-toggle" confirmTestId="outreach-drafts-confirm" onConfirm={() => run('outreach.mailbox.drafts', { enabled: true })}
      question="The app password already opens the whole mailbox: reading, writing, sending and deleting. The application uses it to put its own drafts into the drafts folder, to read them again and to replace them. It does not send, and it does not touch other drafts or letters."
    />
  )
}

/** The letters are sent from another address than the account that is signed in to. */
function differs({ expected, account }: SignIn): boolean {
  const from = expected.trim().toLowerCase(), into = account.trim().toLowerCase()
  return from !== '' && into !== '' && from !== into
}

function ConnectForm({ signIn, onChange, onClose }: { signIn: SignIn; onChange: (patch: Partial<SignIn>) => void; onClose: () => void }) {
  const { run } = useDesk()
  const { expected, account, password, alias } = signIn
  const other = differs(signIn)
  return (
    <FormBox
      testId="outreach-connect"
      saveLabel="Connect for reading"
      disabled={!expected.trim() || !account.trim() || !password.trim() || (other && !alias)}
      onCancel={onClose}
      onSubmit={() => run('outreach.mailbox.connect', { input: { expected, account, password, alias: other && alias } })}
    >
      <div className="outreach-fields">
        <Text label="Address the letters are sent from" type="email" value={expected} onChange={(v) => onChange({ expected: v })} testId="outreach-expected" />
        <Text label="Gmail account to sign in to" type="email" value={account} onChange={(v) => onChange({ account: v })} testId="outreach-account" />
      </div>
      {other && <label className="row"><input type="checkbox" checked={alias} onChange={(e) => onChange({ alias: e.target.checked })} /> <span>The first address is an alias of this account, and I send the letters from there</span></label>}
      <Text label="App password" type="password" value={password} onChange={(v) => onChange({ password: v })} testId="outreach-password" />
      <Hint tone="warn">An app password opens the whole mailbox: Google has no narrower one. The application reads only the letters of the campaign. The password stays in the keychain of this computer.</Hint>
      <Hint><OutLink href={APP_PASSWORDS}>Create an app password in Google</OutLink></Hint>
    </FormBox>
  )
}

function MailboxActions({ onConnect }: { onConnect: () => void }) {
  const { view: { mailbox: { state } }, run, busy, locked } = useDesk()
  return (
    <div className="row">
      {state !== 'connected' && <Button disabled={locked} onClick={onConnect} data-testid="outreach-connect-open">Connect for reading</Button>}
      {(state === 'connected' || state === 'lost') && <ConfirmAction label="Disconnect the mailbox" question="Disconnect? Checks and drafts stop and the password is deleted from this computer." confirmLabel="Disconnect the mailbox" variant="quiet" disabled={busy} onConfirm={() => run('outreach.mailbox.disconnect')} />}
    </div>
  )
}
