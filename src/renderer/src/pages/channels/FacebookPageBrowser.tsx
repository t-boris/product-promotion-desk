import { useState } from 'react'
import type { Account, BrowserLoginCheck, Product } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, Hint } from '../../ui'
import { browserOption, hasOwnBrowserLogin, otherProductName, type BrowserChoice } from './facebook-page'
import { OpenAccountBrowser } from './OpenAccountBrowser'
import { PageAiButtons } from './PageAiButtons'

const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'
const FACEBOOK_YOUR_PAGES_URL = 'https://www.facebook.com/pages/?category=your_pages'
const FACEBOOK_LOGIN_URL = 'https://www.facebook.com/login'

/** The personal Facebook login behind the Page: whether the chosen browser is signed in, and connecting a separate login for this product. */
export function usePersonalLogin(browser: Account, product: Product | null, productId: string | null, onOpenAccount: ((accountId: string) => void) | undefined) {
  const [checked, setChecked] = useState<{ forBrowserId: string; result: BrowserLoginCheck } | null>(null)
  const [connect, connecting] = useAction(async () => {
    const created = await call('accounts.create', {
      platform: 'facebook',
      label: product ? `${product.name} · Personal Facebook` : 'Personal Facebook',
      access: 'browser',
      kind: 'profile',
      ...(productId ? { productId } : {})
    })
    await call('accounts.openBrowser', { accountId: created.id, url: FACEBOOK_LOGIN_URL })
    onOpenAccount?.(created.id)
  })
  const [check, checking] = useAction(async () => {
    if (browser.access === 'api') {
      const result = await call('accounts.checkBrowserLogin', { accountId: browser.id })
      setChecked({ forBrowserId: browser.id, result })
    } else {
      await call('accounts.checkLogin', { accountId: browser.id })
    }
  })
  return {
    connect,
    connecting: connecting.busy,
    check,
    checking: checking.busy,
    /** What the last check said about the chosen browser; what it said about another one is not shown. */
    result: checked?.forBrowserId === browser.id ? checked.result : null,
    forgetResult: () => setChecked(null),
    error: connecting.error ?? checking.error
  }
}

type PersonalLogin = ReturnType<typeof usePersonalLogin>

/** Whose browser it is: this account's, another product's by its name, or a personal login. */
function BrowserOwner({ choice }: { choice: BrowserChoice }) {
  if (choice.selected.id === choice.account.id) return <span>This account</span>
  const other = otherProductName(choice)
  return other ? <span data-no-i18n>{other}</span> : <span>Personal login</span>
}

/** Which browser the AI opens, and the list to choose another when there is more than one. */
function BrowserPicker({ choice, onChoose }: { choice: BrowserChoice; onChoose: (accountId: string) => void }) {
  const { account, candidates, selected } = choice
  return (
    <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      <span className="small">
        <strong>Facebook browser for AI:</strong>{' '}
        <span data-no-i18n>{selected.label}</span>{' '}
        <span className="muted">
          (
          <BrowserOwner choice={choice} />
          {' · '}
          <span>{selected.browser === 'chrome' ? 'Chrome' : 'Internal'}</span>
          {selected.email ? (
            <>
              {' · '}
              <span data-no-i18n>{selected.email}</span>
            </>
          ) : null}
          )
        </span>
      </span>
      {candidates.length > 1 && (
        <select className="input" style={{ width: 'auto', minWidth: 220 }} value={selected.id} onChange={(e) => onChoose(e.target.value)} aria-label="Facebook browser for AI" data-testid={`fb-page-browser-select-${account.id}`}>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {browserOption(c, choice)}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

/** The way in while the chosen browser is not signed in: open it, then check. */
function SignInFirst({ accountId, browser, login }: { accountId: string; browser: Account; login: PersonalLogin }) {
  return (
    <div className="stack" data-testid={`fb-page-personal-unsigned-${accountId}`}>
      <Hint>
        Sign in to your personal Facebook account in its browser window first, then press “Check sign-in” to unlock AI Page creation and filling.
      </Hint>
      <div className="row">
        <OpenAccountBrowser account={browser} label="Sign in to personal Facebook" open={() => call('accounts.openBrowser', { accountId: browser.id, url: FACEBOOK_LOGIN_URL })} testId={`fb-page-personal-signin-${accountId}`} />
        <Button onClick={() => void login.check()} disabled={login.checking} data-testid={`fb-page-personal-check-${accountId}`}>
          {login.checking ? 'Checking…' : 'Check sign-in'}
        </Button>
      </div>
    </div>
  )
}

/** What can be done in the chosen browser: the AI makes or fills the Page, or the owner opens Facebook's own pages. */
function PageActions({ choice, login }: { choice: BrowserChoice; login: PersonalLogin }) {
  const { account, selected } = choice
  return (
    <div className="stack">
      <div className="row">
        <PageAiButtons pageAccount={account} browserAccount={selected} />
        <OpenAccountBrowser account={selected} label="Open “Create a Page”" open={() => call('accounts.openBrowser', { accountId: selected.id, url: FACEBOOK_CREATE_PAGE_URL })} testId={`fb-page-open-${account.id}`} />
        <OpenAccountBrowser account={selected} label="Open my Facebook Pages" open={() => call('accounts.openBrowser', { accountId: selected.id, url: FACEBOOK_YOUR_PAGES_URL })} testId={`fb-page-open-list-${account.id}`} />
        {selected.access === 'api' && (
          <Button onClick={() => void login.check()} disabled={login.checking} data-testid={`fb-page-personal-check-${account.id}`}>
            {login.checking ? 'Checking…' : 'Check browser sign-in'}
          </Button>
        )}
        {!hasOwnBrowserLogin(choice) && (
          <Button variant="quiet" onClick={() => void login.connect()} disabled={login.connecting} data-testid={`fb-page-connect-personal-${account.id}`}>
            {login.connecting ? 'Opening…' : 'Connect separate personal Facebook login'}
          </Button>
        )}
      </div>
      {selected.access === 'api' && (
        <p className="muted small">
          Uses this account’s own browser session. Make sure you are signed in to your personal Facebook account in this browser before running the AI.
        </p>
      )}
      {login.result && (
        <div className={`note ${login.result.loggedIn ? 'good' : 'warn'}`} role="status" data-testid={`fb-page-browser-check-${account.id}`}>
          {login.result.detail}
        </div>
      )}
    </div>
  )
}

/** The browser the Page is made in: which one, whether it is signed in, and what can be done there. */
export function FacebookPageBrowser({ choice, login, onChoose }: { choice: BrowserChoice; login: PersonalLogin; onChoose: (accountId: string) => void }) {
  const { account, selected } = choice
  const other = otherProductName(choice)
  // Browser-mode Facebook accounts require confirmed `status === 'ready'`.
  // API-mode Facebook accounts use their own isolated companion browser session, so the owner can run AI directly once signed in there.
  const needsSignIn = selected.access === 'browser' && selected.status !== 'ready'
  return (
    <div className="stack well" data-testid={`fb-page-browser-box-${account.id}`}>
      <BrowserPicker choice={choice} onChoose={onChoose} />
      {other && (
        <div className="note warn" role="status" data-testid={`fb-page-cross-product-warn-${account.id}`}>
          {`This browser belongs to another product (${other}). Choose this account’s own browser or connect a personal Facebook login for this product to avoid mixing accounts.`}
        </div>
      )}
      {needsSignIn ? <SignInFirst accountId={account.id} browser={selected} login={login} /> : <PageActions choice={choice} login={login} />}
    </div>
  )
}
