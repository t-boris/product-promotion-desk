import { useState } from 'react'
import type { Account, BrowserLoginCheck } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import { AgentRunPanel } from './AgentRunPanel'
import { CopyButton } from './CopyButton'
import { OpenAccountBrowser } from './OpenAccountBrowser'

const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'
const FACEBOOK_YOUR_PAGES_URL = 'https://www.facebook.com/pages/?category=your_pages'
const FACEBOOK_LOGIN_URL = 'https://www.facebook.com/login'

/**
 * Guided Facebook Page Studio for creating and filling a Facebook Page (either an official Business/Product Page
 * or a Personal Founder / Public Figure Page) using the owner's chosen Facebook browser session:
 * - Displays copy-ready Page name, suggested Category, Bio/About, Website, Avatar, and wide Cover banner.
 * - Lets the owner generate Avatar and Cover banner images with AI directly when missing.
 * - Always shows (and lets the owner choose) WHICH Facebook browser session the AI will open, defaulting to this
 *   account's own browser or a ready same-product personal login — never silently jumping to another product's login.
 * - Lets the owner verify live browser sign-in (`accounts.checkBrowserLogin` / `accounts.checkLogin`) right here.
 * - Runs AI browser assistants to create the Page (`create_page`) or fill/update an existing Page (`fill_page`).
 */
export function FacebookPageHelper({
  account,
  candidates,
  selectedBrowserId,
  onSelectBrowserId,
  onOpenAccount
}: {
  account: Account
  /** Ordered Facebook browser accounts eligible to manage/create/fill this Page (from `pageManagerCandidates`). */
  candidates: Account[]
  /** Optional controlled browser selection (kept in sync with the enclosing AccountBlock summary). */
  selectedBrowserId?: string
  onSelectBrowserId?: (accountId: string) => void
  /** Opens another account (e.g. after creating the owner's personal Facebook login). */
  onOpenAccount?: (accountId: string) => void
}) {
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const products = useQuery('products.list', undefined, ['products'])
  const [localPicked, setLocalPicked] = useState<{ forAccountId: string; browserId: string } | null>(null)
  const [browserCheck, setBrowserCheck] = useState<{ forBrowserId: string; result: BrowserLoginCheck } | null>(null)

  const profile = account.profileId ? ((profiles.data ?? []).find((p) => p.id === account.profileId) ?? null) : null
  const productId = profile?.productId ?? account.productId
  const product = productId ? ((products.data ?? []).find((p) => p.id === productId) ?? null) : null
  const productNameById = new Map((products.data ?? []).map((p) => [p.id, p.name]))
  const isPersonalFounder = profile?.kind === 'personal'

  const effectiveCandidates = candidates.length > 0 ? candidates : [account]
  const pickedId =
    selectedBrowserId !== undefined
      ? selectedBrowserId
      : localPicked?.forAccountId === account.id
        ? localPicked.browserId
        : undefined
  const selectedBrowser =
    (pickedId ? effectiveCandidates.find((c) => c.id === pickedId) : undefined) ??
    effectiveCandidates[0] ??
    account

  function chooseBrowser(nextId: string): void {
    setBrowserCheck(null)
    if (onSelectBrowserId) onSelectBrowserId(nextId)
    else setLocalPicked({ forAccountId: account.id, browserId: nextId })
  }

  const isOwnBrowser = selectedBrowser.id === account.id
  const otherProductName =
    selectedBrowser.productId && productId && selectedBrowser.productId !== productId
      ? (productNameById.get(selectedBrowser.productId) ?? 'another product')
      : null
  const hasSameProductBrowserLogin = effectiveCandidates.some(
    (c) => c.access === 'browser' && (!productId || c.productId === productId || c.productId === null)
  )

  const pageName = isPersonalFounder
    ? profile.displayName.trim() || `${profile.firstName} ${profile.lastName}`.trim() || profile.label.trim()
    : profile?.displayName.trim() || product?.name.trim() || ''
  const suggestedCategory = isPersonalFounder ? 'Entrepreneur / Public Figure' : 'Software / App / Product'
  const bio = profile?.about.trim() || (isPersonalFounder ? profile.purpose.trim() : product?.description?.trim()) || ''
  const website = profile?.website.trim() || product?.websiteUrl?.trim() || ''

  const [saveLogo, savingLogo] = useAction(async () => {
    if (!profile) return
    await call('profiles.savePicture', { id: profile.id })
  })
  const [makeLogo, makingLogo] = useAction(async () => {
    if (!profile) return
    await call('profiles.makePicture', { id: profile.id })
  })
  const [saveCover, savingCover] = useAction(async () => {
    if (!profile) return
    await call('profiles.saveCover', { id: profile.id })
  })
  const [makeCover, makingCover] = useAction(async () => {
    if (!profile) return
    await call('profiles.makeCover', { id: profile.id })
  })
  const [connectPersonal, connectingPersonal] = useAction(async () => {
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
  const [checkPersonalLogin, checkingPersonalLogin] = useAction(async () => {
    if (selectedBrowser.access === 'api') {
      const result = await call('accounts.checkBrowserLogin', { accountId: selectedBrowser.id })
      setBrowserCheck({ forBrowserId: selectedBrowser.id, result })
    } else {
      await call('accounts.checkLogin', { accountId: selectedBrowser.id })
    }
  })

  // Browser-mode Facebook accounts require confirmed `status === 'ready'`.
  // API-mode Facebook accounts use their own isolated companion browser session, so the owner can run AI directly once signed in there.
  const needsBrowserSignIn = selectedBrowser.access === 'browser' && selectedBrowser.status !== 'ready'
  const activeBrowserCheck = browserCheck?.forBrowserId === selectedBrowser.id ? browserCheck.result : null

  function formatCandidateOption(candidate: Account): string {
    const parts: string[] = []
    if (candidate.id === account.id) parts.push('This account')
    else if (candidate.productId && candidate.productId !== productId) {
      const pName = productNameById.get(candidate.productId)
      if (pName) parts.push(pName)
    }
    parts.push(candidate.browser === 'chrome' ? 'Chrome' : 'Internal')
    if (candidate.email) parts.push(candidate.email)
    else if (candidate.identity) parts.push(candidate.identity)
    return `${candidate.label} (${parts.join(' · ')})`
  }

  return (
    <div className="fb-page-helper" data-testid={`fb-page-helper-${account.id}`}>
      <div className="fb-page-helper-head">
        <strong>{isPersonalFounder ? 'Public Facebook Page for this founder' : 'Facebook Page for this product'}</strong>
        <p className="muted small">
          {isPersonalFounder
            ? 'Facebook requires one real personal account, and lets you create a separate Public Page (Entrepreneur / Public Figure) under it. The AI can create this Page, fill in your bio, website, avatar and cover banner, and then publish through the official Page API.'
            : 'A Facebook Page has no separate email or password — you create and manage it from your existing personal Facebook account. One personal account can manage Pages for all your products and founder profiles.'}
        </p>
      </div>

      {(pageName || bio || website || profile) && (
        <dl className="fb-page-fields" data-testid={`fb-page-fields-${account.id}`}>
          {pageName && (
            <>
              <dt>Page name</dt>
              <dd>
                <span data-no-i18n>{pageName}</span>
                <CopyButton text={pageName} testId={`fb-page-copy-name-${account.id}`} />
              </dd>
            </>
          )}
          <dt>Category</dt>
          <dd>
            <span>{suggestedCategory}</span>
            <CopyButton text={isPersonalFounder ? 'Entrepreneur' : 'Software'} testId={`fb-page-copy-category-${account.id}`} />
          </dd>
          {bio && (
            <>
              <dt>Bio / About</dt>
              <dd>
                <span className="fb-page-field-text" data-no-i18n>
                  {bio}
                </span>
                <CopyButton text={bio} testId={`fb-page-copy-bio-${account.id}`} />
              </dd>
            </>
          )}
          {website && (
            <>
              <dt>Website</dt>
              <dd>
                <span data-no-i18n>{website}</span>
                <CopyButton text={website} testId={`fb-page-copy-website-${account.id}`} />
              </dd>
            </>
          )}
          {profile && (
            <>
              <dt>{isPersonalFounder ? 'Profile avatar' : 'Brand avatar'}</dt>
              <dd>
                <span className="muted small">{profile.hasPicture ? 'Ready for upload' : 'Not created yet'}</span>
                <div className="row">
                  {profile.hasPicture ? (
                    <Button onClick={() => void saveLogo()} disabled={savingLogo.busy} data-testid={`fb-page-save-logo-${account.id}`}>
                      {savingLogo.busy ? 'Saving…' : 'Save avatar file…'}
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => void makeLogo()}
                      disabled={makingLogo.busy || !profile.pictureIdea.trim()}
                      title={!profile.pictureIdea.trim() ? 'Propose or describe the avatar in the profile first' : undefined}
                      data-testid={`fb-page-make-logo-${account.id}`}
                    >
                      {makingLogo.busy ? 'Making…' : 'Create avatar'}
                    </Button>
                  )}
                </div>
              </dd>
              <dt>Page cover</dt>
              <dd>
                <span className="muted small">{profile.hasCover ? 'Ready for upload' : 'Not created yet'}</span>
                <div className="row">
                  {profile.hasCover ? (
                    <Button onClick={() => void saveCover()} disabled={savingCover.busy} data-testid={`fb-page-save-cover-${account.id}`}>
                      {savingCover.busy ? 'Saving…' : 'Save cover file…'}
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => void makeCover()} disabled={makingCover.busy} data-testid={`fb-page-make-cover-${account.id}`}>
                      {makingCover.busy ? 'Making cover…' : 'Create Page cover'}
                    </Button>
                  )}
                </div>
              </dd>
            </>
          )}
        </dl>
      )}

      <div className="stack well" data-testid={`fb-page-browser-box-${account.id}`}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <span className="small">
            <strong>Facebook browser for AI:</strong>{' '}
            <span data-no-i18n>{selectedBrowser.label}</span>{' '}
            <span className="muted">
              (
              {isOwnBrowser ? (
                <span>This account</span>
              ) : otherProductName ? (
                <span data-no-i18n>{otherProductName}</span>
              ) : (
                <span>Personal login</span>
              )}
              {' · '}
              <span>{selectedBrowser.browser === 'chrome' ? 'Chrome' : 'Internal'}</span>
              {selectedBrowser.email ? (
                <>
                  {' · '}
                  <span data-no-i18n>{selectedBrowser.email}</span>
                </>
              ) : null}
              )
            </span>
          </span>
          {effectiveCandidates.length > 1 && (
            <select
              className="input"
              style={{ width: 'auto', minWidth: 220 }}
              value={selectedBrowser.id}
              onChange={(e) => chooseBrowser(e.target.value)}
              aria-label="Facebook browser for AI"
              data-testid={`fb-page-browser-select-${account.id}`}
            >
              {effectiveCandidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatCandidateOption(c)}
                </option>
              ))}
            </select>
          )}
        </div>

        {otherProductName && (
          <div className="note warn" role="status" data-testid={`fb-page-cross-product-warn-${account.id}`}>
            {`This browser belongs to another product (${otherProductName}). Choose this account’s own browser or connect a personal Facebook login for this product to avoid mixing accounts.`}
          </div>
        )}

        {needsBrowserSignIn ? (
          <div className="stack" data-testid={`fb-page-personal-unsigned-${account.id}`}>
            <Hint>
              Sign in to your personal Facebook account in its browser window first, then press “Check sign-in” to unlock AI Page creation and filling.
            </Hint>
            <div className="row">
              <OpenAccountBrowser
                account={selectedBrowser}
                label="Sign in to personal Facebook"
                open={() => call('accounts.openBrowser', { accountId: selectedBrowser.id, url: FACEBOOK_LOGIN_URL })}
                testId={`fb-page-personal-signin-${account.id}`}
              />
              <Button onClick={() => void checkPersonalLogin()} disabled={checkingPersonalLogin.busy} data-testid={`fb-page-personal-check-${account.id}`}>
                {checkingPersonalLogin.busy ? 'Checking…' : 'Check sign-in'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="stack">
            <div className="row">
              <PageAiButtons pageAccount={account} browserAccount={selectedBrowser} />
              <OpenAccountBrowser
                account={selectedBrowser}
                label="Open “Create a Page”"
                open={() => call('accounts.openBrowser', { accountId: selectedBrowser.id, url: FACEBOOK_CREATE_PAGE_URL })}
                testId={`fb-page-open-${account.id}`}
              />
              <OpenAccountBrowser
                account={selectedBrowser}
                label="Open my Facebook Pages"
                open={() => call('accounts.openBrowser', { accountId: selectedBrowser.id, url: FACEBOOK_YOUR_PAGES_URL })}
                testId={`fb-page-open-list-${account.id}`}
              />
              {selectedBrowser.access === 'api' && (
                <Button onClick={() => void checkPersonalLogin()} disabled={checkingPersonalLogin.busy} data-testid={`fb-page-personal-check-${account.id}`}>
                  {checkingPersonalLogin.busy ? 'Checking…' : 'Check browser sign-in'}
                </Button>
              )}
              {!hasSameProductBrowserLogin && (
                <Button variant="quiet" onClick={() => void connectPersonal()} disabled={connectingPersonal.busy} data-testid={`fb-page-connect-personal-${account.id}`}>
                  {connectingPersonal.busy ? 'Opening…' : 'Connect separate personal Facebook login'}
                </Button>
              )}
            </div>
            {selectedBrowser.access === 'api' && (
              <p className="muted small">
                Uses this account’s own browser session. Make sure you are signed in to your personal Facebook account in this browser before running the AI.
              </p>
            )}
            {activeBrowserCheck && (
              <div className={`note ${activeBrowserCheck.loggedIn ? 'good' : 'warn'}`} role="status" data-testid={`fb-page-browser-check-${account.id}`}>
                {activeBrowserCheck.detail}
              </div>
            )}
          </div>
        )}
      </div>

      <ErrorNote error={savingLogo.error ?? makingLogo.error ?? savingCover.error ?? makingCover.error ?? connectingPersonal.error ?? checkingPersonalLogin.error} />
    </div>
  )
}

function PageAiButtons({ pageAccount, browserAccount }: { pageAccount: Account; browserAccount: Account }) {
  const agent = useQuery('agent.state', { accountId: browserAccount.id }, ['accounts'])
  const canCreate = useQuery(
    'agent.canStart',
    { accountId: browserAccount.id, kind: 'create_page', sourceAccountId: pageAccount.id },
    ['accounts', 'settings', 'products']
  )
  const canFill = useQuery(
    'agent.canStart',
    { accountId: browserAccount.id, kind: 'fill_page', sourceAccountId: pageAccount.id },
    ['accounts', 'settings', 'products']
  )
  const [startCreate, startingCreate] = useAction(() =>
    call('agent.start', { accountId: browserAccount.id, kind: 'create_page', sourceAccountId: pageAccount.id })
  )
  const [startFill, startingFill] = useAction(() =>
    call('agent.start', { accountId: browserAccount.id, kind: 'fill_page', sourceAccountId: pageAccount.id })
  )
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: browserAccount.id }))

  const run = agent.data ?? null
  const working = run?.status === 'running'
  const createReason = canCreate.data && !canCreate.data.ready ? canCreate.data.reason : null
  const fillReason = canFill.data && !canFill.data.ready ? canFill.data.reason : null
  const busy = startingCreate.busy || startingFill.busy || working

  return (
    <>
      <Button
        variant="secondary"
        icon="sparkles"
        onClick={() => void startCreate()}
        disabled={busy || createReason !== null}
        title={createReason ?? undefined}
        data-testid={`fb-page-ai-${pageAccount.id}`}
      >
        {startingCreate.busy ? 'Starting…' : working && run?.kind === 'create_page' ? 'Creating Page…' : 'Create Page with AI'}
      </Button>
      <Button
        variant="secondary"
        icon="sparkles"
        onClick={() => void startFill()}
        disabled={busy || fillReason !== null}
        title={fillReason ?? undefined}
        data-testid={`fb-page-fill-ai-${pageAccount.id}`}
      >
        {startingFill.busy ? 'Starting…' : working && run?.kind === 'fill_page' ? 'Filling Page…' : 'Fill / update Page with AI'}
      </Button>
      {(createReason || fillReason) && !working && (
        <span className="muted small row-note" data-testid={`fb-page-ai-reason-${pageAccount.id}`}>
          {createReason ?? fillReason}
        </span>
      )}
      <ErrorNote error={startingCreate.error ?? startingFill.error ?? stopping.error} />
      {(run?.kind === 'create_page' || run?.kind === 'fill_page') && (
        <div className="fb-page-run">
          <AgentRunPanel run={run} onStop={() => void stop()} stopping={stopping.busy} testId={`fb-page-run-${pageAccount.id}`} />
        </div>
      )}
    </>
  )
}
