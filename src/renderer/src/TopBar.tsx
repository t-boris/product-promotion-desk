import type { UiLanguage } from '../../shared/language'
import type { Account, AutomationState, EngineStatus } from '../../shared/types'
import { AiPill } from './AiProgress'
import { AssistantToggle } from './assistant/AssistantPanel'
import { LanguageSwitcher } from './LanguageSwitcher'
import type { AttentionBadge } from './Sidebar'
import { NO_ACCOUNTS, NO_ENGINE, accountsGroupName, accountsSummary, automationText, engineGroupName } from './status-labels'
import type { Tone } from './tone'
import { Badge, Button, IconButton } from './ui'

/** The colour of a status dot for a tone: grey for neutral and informational. */
function dotTone(tone: Tone): string {
  return tone === 'good' || tone === 'warn' || tone === 'bad' ? tone : ''
}

// Each label and its value are one named group, so a screen reader or a test tool reads "AI engine: Codex" and
// "Accounts: None connected", not two loose texts.

function EngineGroup({ engine, lang }: { engine: EngineStatus | undefined; lang: UiLanguage }) {
  return (
    <span className="status-group" role="group" aria-label={engineGroupName(engine, lang)}>
      <span className="topbar-label">AI engine</span>
      {engine ? (
        <span className="tb-value">
          <span className={`dot ${engine.ready ? 'good' : 'warn'}`} aria-hidden="true" />
          {engine.label}
        </span>
      ) : (
        <a className="tb-value" href="#/settings" title="Choose an AI engine in Settings">
          <span className="dot warn" aria-hidden="true" />
          {NO_ENGINE}
        </a>
      )}
    </span>
  )
}

/** The badge counts the open product's accounts; the name of the group lists every account of the application. */
function AccountsGroup({ all, ofProduct, lang }: { all: Account[] | undefined; ofProduct: Account[]; lang: UiLanguage }) {
  const badge = accountsSummary(ofProduct, lang)
  return (
    <span className="status-group" role="group" aria-label={accountsGroupName(all, lang)}>
      <span className="topbar-label">Accounts</span>
      {badge ? (
        <a className="tb-value" href="#/accounts" title={badge.title} data-testid="accounts-summary">
          <span className={`dot ${dotTone(badge.tone)}`} aria-hidden="true" />
          {badge.text}
        </a>
      ) : (
        <a className="tb-value" href="#/accounts/new" title="Connect an account: nothing can run without one" data-testid="connect-account-link">
          <span className="dot warn" aria-hidden="true" />
          {NO_ACCOUNTS}
        </a>
      )}
    </span>
  )
}

/** The dot gives the state a colour (amber while paused) so it does not read as a grey caption; none while the state has not arrived. */
function automationDot(state: AutomationState | undefined): string {
  if (!state) return ''
  return state.paused ? 'warn' : 'good'
}

function AutomationPill({ state, lang }: { state: AutomationState | undefined; lang: UiLanguage }) {
  // One text, not "Automation " and "running" as two nodes: the state reads as one statement in the accessibility tree.
  return (
    <span className="status-pill" title={automationText(state, lang)} data-testid="automation-state-pill">
      <span className={`dot ${automationDot(state)}`} aria-hidden="true" />
      <span className="status-words" data-testid="automation-state">
        {automationText(state, lang)}
      </span>
    </span>
  )
}

function PauseButton({ state, setPaused, noAccounts }: { state: AutomationState | undefined; setPaused: (paused: boolean) => Promise<void>; noAccounts: boolean }) {
  const paused = state?.paused
  // Never the filled button: the page's own main action keeps that, and a paused app must stay resumable.
  return (
    <Button
      variant="ghost"
      className="btn-toolbar"
      icon={paused ? 'play' : 'pause'}
      onClick={() => void setPaused(!paused)}
      disabled={!state}
      title={paused && noAccounts ? 'Nothing would run yet: no account is connected.' : undefined}
      data-testid="pause-toggle"
    >
      {paused ? 'Resume automation' : 'Pause automation'}
    </Button>
  )
}

interface TopBarProps {
  lang: UiLanguage
  /** The version of the application; undefined until the core has said it. */
  version: string | undefined
  menu: { open: boolean; onShow: () => void }
  attention: AttentionBadge
  engine: EngineStatus | undefined
  /** Every account (undefined until they are loaded), and those of the open product's people. */
  accounts: { all: Account[] | undefined; ofProduct: Account[] }
  automation: { state: AutomationState | undefined; setPaused: (paused: boolean) => Promise<void> }
  productId: string | null
}

/** The toolbar: what the application stands on (version, engine, accounts) at the left, what it is doing at the right. */
export function TopBar({ lang, version, menu, attention, engine, accounts, automation, productId }: TopBarProps) {
  const { state, setPaused } = automation
  const waiting = attention.count > 0 ? ` · ${attention.count}` : ''
  return (
    <header className="topbar" data-testid="topbar">
      <div className="tb-lead">
        {!menu.open && <IconButton icon="sidebar" label={`Menu${waiting}`} title="Show the menu" count={attention.count} countTone={attention.tone} onClick={menu.onShow} data-testid="menu-show" />}
        <span title="Version of this application" data-testid="app-version-header">
          <Badge>{version === undefined ? 'v…' : `v${version}`}</Badge>
        </span>
        <EngineGroup engine={engine} lang={lang} />
        <AccountsGroup all={accounts.all} ofProduct={accounts.ofProduct} lang={lang} />
      </div>
      <div className="tb-trail">
        <AiPill />
        {state?.background && <Badge tone="info">Background</Badge>}
        <AutomationPill state={state} lang={lang} />
        <PauseButton state={state} setPaused={setPaused} noAccounts={accounts.all?.length === 0} />
        {productId !== null && <AssistantToggle key={productId} productId={productId} />}
        <LanguageSwitcher />
      </div>
    </header>
  )
}
