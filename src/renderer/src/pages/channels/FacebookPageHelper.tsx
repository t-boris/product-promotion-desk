import type { Account } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import { AgentRunPanel } from './AgentRunPanel'
import { CopyButton } from './CopyButton'
import { OpenAccountBrowser } from './OpenAccountBrowser'

const FACEBOOK_CREATE_PAGE_URL = 'https://www.facebook.com/pages/create'

/**
 * Guided helper for creating a Facebook Page under the owner's existing personal Facebook account:
 * shows ready-to-copy brand details from the Business profile (or product), opens Facebook's
 * Create a Page wizard in the selected personal Facebook browser session, and offers an optional
 * AI browser helper ("Create Page with AI") to fill in the Page form automatically.
 */
export function FacebookPageHelper({
  account,
  browserAccount,
  personalBrowser
}: {
  account: Account
  /** Browser account used to open Facebook's Create a Page wizard (personal Facebook browser when available, else this account). */
  browserAccount: Account
  /** Selected personal Facebook browser account when available (required for "Create Page with AI"). */
  personalBrowser: Account | null
}) {
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const products = useQuery('products.list', undefined, ['products'])
  const profile = account.profileId ? (profiles.data ?? []).find((p) => p.id === account.profileId) ?? null : null
  const productId = profile?.productId ?? account.productId
  const product = productId ? (products.data ?? []).find((p) => p.id === productId) ?? null : null

  const pageName = profile?.displayName.trim() || product?.name.trim() || ''
  const bio = profile?.about.trim() || product?.description?.trim() || ''
  const website = profile?.website.trim() || product?.websiteUrl?.trim() || ''

  const [saveLogo, savingLogo] = useAction(async () => {
    if (!profile) return
    await call('profiles.savePicture', { id: profile.id })
  })

  return (
    <div className="fb-page-helper" data-testid={`fb-page-helper-${account.id}`}>
      <div className="fb-page-helper-head">
        <strong>Need a Facebook Page for this product?</strong>
        <p className="muted small">
          A Facebook Page has no separate email or password — you create and manage it from your existing personal Facebook account. One personal account can manage Pages for all your products.
        </p>
      </div>

      {(pageName || bio || website || profile?.hasPicture) && (
        <dl className="fb-page-fields" data-testid={`fb-page-fields-${account.id}`}>
          {pageName && (
            <>
              <dt>Page name</dt>
              <dd>
                <span>{pageName}</span>
                <CopyButton text={pageName} testId={`fb-page-copy-name-${account.id}`} />
              </dd>
            </>
          )}
          {bio && (
            <>
              <dt>Bio / About</dt>
              <dd>
                <span className="fb-page-field-text">{bio}</span>
                <CopyButton text={bio} testId={`fb-page-copy-bio-${account.id}`} />
              </dd>
            </>
          )}
          {website && (
            <>
              <dt>Website</dt>
              <dd>
                <span>{website}</span>
                <CopyButton text={website} testId={`fb-page-copy-website-${account.id}`} />
              </dd>
            </>
          )}
          {profile?.hasPicture && (
            <>
              <dt>Brand avatar</dt>
              <dd>
                <Button onClick={() => void saveLogo()} disabled={savingLogo.busy} data-testid={`fb-page-save-logo-${account.id}`}>
                  {savingLogo.busy ? 'Saving…' : 'Save avatar file…'}
                </Button>
              </dd>
            </>
          )}
        </dl>
      )}

      <div className="row">
        <OpenAccountBrowser
          account={browserAccount}
          label="Open “Create a Page”"
          open={() => call('accounts.openBrowser', { accountId: browserAccount.id, url: FACEBOOK_CREATE_PAGE_URL })}
          testId={`fb-page-open-${account.id}`}
        />
        {personalBrowser && <CreatePageAiButton pageAccount={account} personalBrowser={personalBrowser} />}
      </div>

      {!personalBrowser && (
        <Hint data-testid={`fb-page-no-personal-${account.id}`}>
          Tip: sign in to your personal Facebook account in Accounts first — then this button opens already signed in and unlocks “Create Page with AI”.
        </Hint>
      )}
      <ErrorNote error={savingLogo.error} />
    </div>
  )
}

function CreatePageAiButton({ pageAccount, personalBrowser }: { pageAccount: Account; personalBrowser: Account }) {
  const agent = useQuery('agent.state', { accountId: personalBrowser.id }, ['accounts'])
  const canStart = useQuery(
    'agent.canStart',
    { accountId: personalBrowser.id, kind: 'create_page', sourceAccountId: pageAccount.id },
    ['accounts', 'settings', 'products']
  )
  const [start, starting] = useAction(() =>
    call('agent.start', { accountId: personalBrowser.id, kind: 'create_page', sourceAccountId: pageAccount.id })
  )
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: personalBrowser.id }))

  const run = agent.data ?? null
  const working = run?.status === 'running'
  const reason = canStart.data && !canStart.data.ready ? canStart.data.reason : null

  return (
    <>
      <Button
        variant="secondary"
        icon="sparkles"
        onClick={() => void start()}
        disabled={starting.busy || working || reason !== null}
        data-testid={`fb-page-ai-${pageAccount.id}`}
      >
        {starting.busy ? 'Starting…' : working && run?.kind === 'create_page' ? 'Creating Page…' : 'Create Page with AI'}
      </Button>
      {reason && !working && (
        <span className="muted small row-note" data-testid={`fb-page-ai-reason-${pageAccount.id}`}>
          {reason}
        </span>
      )}
      <ErrorNote error={starting.error ?? stopping.error} />
      {run?.kind === 'create_page' && (
        <div className="fb-page-run">
          <AgentRunPanel run={run} onStop={() => void stop()} stopping={stopping.busy} testId={`fb-page-run-${pageAccount.id}`} />
        </div>
      )}
    </>
  )
}
