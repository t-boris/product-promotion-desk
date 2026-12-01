import type { Account } from '../../../../shared/types'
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
 * or a Personal Founder / Public Figure Page) using the owner's single real personal Facebook browser login:
 * - Displays copy-ready Page name, suggested Category, Bio/About, Website, Avatar, and wide Cover banner.
 * - Lets the owner generate Avatar and Cover banner images with AI directly when missing.
 * - Offers 1-click connection/sign-in of the personal Facebook login so there are no dead ends.
 * - Runs AI browser assistants to create the Page (`create_page`) or fill/update an existing Page (`fill_page`).
 */
export function FacebookPageHelper({
  account,
  browserAccount,
  personalBrowser,
  onOpenAccount
}: {
  account: Account
  /** Browser account used to open Facebook's Create a Page wizard (personal Facebook browser when available, else this account). */
  browserAccount: Account
  /** Selected personal Facebook browser account when available (required for AI Page creation and filling). */
  personalBrowser: Account | null
  /** Opens another account (e.g. after creating the owner's personal Facebook login). */
  onOpenAccount?: (accountId: string) => void
}) {
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const products = useQuery('products.list', undefined, ['products'])
  const profile = account.profileId ? ((profiles.data ?? []).find((p) => p.id === account.profileId) ?? null) : null
  const productId = profile?.productId ?? account.productId
  const product = productId ? ((products.data ?? []).find((p) => p.id === productId) ?? null) : null
  const isPersonalFounder = profile?.kind === 'personal'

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
      label: 'Personal Facebook',
      access: 'browser',
      kind: 'profile'
    })
    await call('accounts.openBrowser', { accountId: created.id, url: FACEBOOK_LOGIN_URL })
    onOpenAccount?.(created.id)
  })
  const [checkPersonalLogin, checkingPersonalLogin] = useAction(async () => {
    if (!personalBrowser) return
    await call('accounts.checkLogin', { accountId: personalBrowser.id })
  })

  const personalReady = personalBrowser?.status === 'ready'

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

      {!personalBrowser && (
        <div className="stack" data-testid={`fb-page-no-personal-${account.id}`}>
          <Hint>
            Connect your real personal Facebook login once in the app browser — then the AI can create and fill Pages for both your products and your founder profile.
          </Hint>
          <div className="row">
            <Button variant="secondary" onClick={() => void connectPersonal()} disabled={connectingPersonal.busy} data-testid={`fb-page-connect-personal-${account.id}`}>
              {connectingPersonal.busy ? 'Opening…' : 'Connect personal Facebook login'}
            </Button>
            <OpenAccountBrowser
              account={browserAccount}
              label="Open “Create a Page”"
              open={() => call('accounts.openBrowser', { accountId: browserAccount.id, url: FACEBOOK_CREATE_PAGE_URL })}
              testId={`fb-page-open-${account.id}`}
            />
          </div>
        </div>
      )}

      {personalBrowser && !personalReady && (
        <div className="stack" data-testid={`fb-page-personal-unsigned-${account.id}`}>
          <Hint>
            Sign in to your personal Facebook account in its browser window first, then press “Check sign-in” to unlock AI Page creation and filling.
          </Hint>
          <div className="row">
            <OpenAccountBrowser
              account={personalBrowser}
              label="Sign in to personal Facebook"
              open={() => call('accounts.openBrowser', { accountId: personalBrowser.id, url: FACEBOOK_LOGIN_URL })}
              testId={`fb-page-personal-signin-${account.id}`}
            />
            <Button onClick={() => void checkPersonalLogin()} disabled={checkingPersonalLogin.busy} data-testid={`fb-page-personal-check-${account.id}`}>
              {checkingPersonalLogin.busy ? 'Checking…' : 'Check sign-in'}
            </Button>
          </div>
        </div>
      )}

      {personalBrowser && personalReady && (
        <div className="stack">
          <div className="row">
            <PageAiButtons pageAccount={account} personalBrowser={personalBrowser} />
            <OpenAccountBrowser
              account={personalBrowser}
              label="Open “Create a Page”"
              open={() => call('accounts.openBrowser', { accountId: personalBrowser.id, url: FACEBOOK_CREATE_PAGE_URL })}
              testId={`fb-page-open-${account.id}`}
            />
            <OpenAccountBrowser
              account={personalBrowser}
              label="Open my Facebook Pages"
              open={() => call('accounts.openBrowser', { accountId: personalBrowser.id, url: FACEBOOK_YOUR_PAGES_URL })}
              testId={`fb-page-open-list-${account.id}`}
            />
          </div>
        </div>
      )}

      <ErrorNote error={savingLogo.error ?? makingLogo.error ?? savingCover.error ?? makingCover.error ?? connectingPersonal.error ?? checkingPersonalLogin.error} />
    </div>
  )
}

function PageAiButtons({ pageAccount, personalBrowser }: { pageAccount: Account; personalBrowser: Account }) {
  const agent = useQuery('agent.state', { accountId: personalBrowser.id }, ['accounts'])
  const canCreate = useQuery(
    'agent.canStart',
    { accountId: personalBrowser.id, kind: 'create_page', sourceAccountId: pageAccount.id },
    ['accounts', 'settings', 'products']
  )
  const canFill = useQuery(
    'agent.canStart',
    { accountId: personalBrowser.id, kind: 'fill_page', sourceAccountId: pageAccount.id },
    ['accounts', 'settings', 'products']
  )
  const [startCreate, startingCreate] = useAction(() =>
    call('agent.start', { accountId: personalBrowser.id, kind: 'create_page', sourceAccountId: pageAccount.id })
  )
  const [startFill, startingFill] = useAction(() =>
    call('agent.start', { accountId: personalBrowser.id, kind: 'fill_page', sourceAccountId: pageAccount.id })
  )
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: personalBrowser.id }))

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
