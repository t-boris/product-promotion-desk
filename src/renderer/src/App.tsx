import { memo, useState } from 'react'
import { peopleOfProduct } from '../../shared/account-scope'
import type { Account, EngineStatus, Product } from '../../shared/types'
import { AssistantPanel } from './assistant/AssistantPanel'
import { useAssistantOpen } from './assistant/open-state'
import { AgentQuestionDialog } from './AgentQuestionDialog'
import { useDomI18n, useLanguage } from './i18n'
import { attentionCountTone } from './pages/attention-tone'
import { CloudAwayScreen } from './pages/cloud/CloudAwayScreen'
import { windowChoice } from './pages/cloud/cloud-view'
import { useAutomation, useEvents, useQuery } from './hooks'
import { answerCardRequest } from './pages/review/quick/store-card'
import { readMenuOpen, saveMenuOpen, type MenuStorage } from './menu-state'
import { PAGES } from './pages'
import { useCurrentProduct } from './product-context'
import { navigateHashOf } from './route'
import { Sidebar, type AttentionBadge } from './Sidebar'
import { TopBar } from './TopBar'
import { useHashRoute } from './use-hash-route'

/** The browser's storage, or undefined where the browser refuses even to hand it out. */
function browserStorage(): MenuStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/**
 * The window. One active computer (the cloud copy, 2026-12-12): while another computer holds the work, the whole window is the cloud copy's
 * screen instead of the application, so the older copy on this computer is never edited (a download would replace what was changed). The
 * choice is `windowChoice`.
 */
export function App() {
  useDomI18n(useLanguage())
  const cloud = useQuery('cloud.state', undefined, ['cloud'])
  const choice = windowChoice(cloud.data, cloud.error)
  if (choice === 'wait') return null
  if (choice !== 'application' && cloud.data) return <CloudAwayScreen view={cloud.data} role={choice} />
  return <Shell />
}

/** Whether the menu is shown; the choice is kept for the next start. */
function useMenuOpen(): [boolean, (open: boolean) => void] {
  const [menuOpen, setMenuOpen] = useState(() => readMenuOpen(browserStorage()))
  const showMenu = (open: boolean): void => {
    setMenuOpen(open)
    saveMenuOpen(browserStorage(), open)
  }
  return [menuOpen, showMenu]
}

/** What waits for the owner and which accounts there are, for the menu and the toolbar. */
function useProductStatus(product: Product | null): { attention: AttentionBadge; accounts: { all: Account[] | undefined; ofProduct: Account[] } } {
  const skip = product === null
  // The number beside Inbox is the open product's, like the Inbox list: what waits for the owner in another product is not counted here.
  const attention = useQuery('attention.list', product ? { productId: product.id } : undefined, ['attention', 'opportunities', 'channels', 'accounts'], { skip })
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  // The count beside "Accounts" is the open product's, like the Accounts screen (lesson 320): its people and their logins.
  const profiles = useQuery('profiles.list', undefined, ['accounts'], { skip })
  const channels = useQuery('channels.list', undefined, ['channels', 'accounts'], { skip })
  const every = accounts.data ?? []
  if (!product) return { attention: { count: 0, tone: null }, accounts: { all: accounts.data, ofProduct: every } }
  const waiting = attention.data ?? []
  return {
    attention: { count: waiting.length, tone: attentionCountTone(waiting.map((item) => item.kind)) },
    accounts: { all: accounts.data, ofProduct: peopleOfProduct(product.id, profiles.data ?? [], every, channels.data ?? []).accounts }
  }
}

/** The AI engine chosen in Settings; undefined while none is, or nothing is loaded yet. */
function useChosenEngine(): EngineStatus | undefined {
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const engines = useQuery('engines.list', undefined, ['settings'])
  return engines.data?.find((e) => e.id === settings.data?.engineId)
}

/** The application: menu, toolbar and the open screen. Memoized: the cloud copy's progress events re-render only the window's choice above. */
const Shell = memo(function Shell() {
  const lang = useLanguage()
  const route = useHashRoute()
  const [menuOpen, showMenu] = useMenuOpen()
  const automation = useAutomation()
  // The native menu's "Settings…" (BUG-048): the main process sends a navigate event to this window, and the hash route does the rest.
  useEvents((event) => {
    const hash = navigateHashOf(event)
    if (hash) window.location.hash = hash
    // The card of a post the core made by itself (a post of a series) is drawn here, whatever screen is open: only a window has a canvas.
    if (event.type === 'card') void answerCardRequest(event)
  })
  const { current: currentProduct } = useCurrentProduct()
  const productId = currentProduct?.id ?? null
  const { attention, accounts } = useProductStatus(currentProduct)
  const info = useQuery('app.info', undefined, [])
  const engine = useChosenEngine()
  const assistantWanted = useAssistantOpen()
  const assistantProduct = assistantWanted ? currentProduct : null
  const Current = (PAGES.find((p) => p.id === route) ?? PAGES[0]).component

  return (
    <div className={`shell ${menuOpen ? '' : 'menu-closed'}${assistantProduct ? ' with-assistant' : ''}`} data-testid="shell">
      {menuOpen && <Sidebar route={route} productId={productId} attention={attention} onHide={() => showMenu(false)} />}
      <div className="main">
        <TopBar
          lang={lang}
          version={info.data?.version}
          menu={{ open: menuOpen, onShow: () => showMenu(true) }}
          attention={attention}
          engine={engine}
          accounts={accounts}
          automation={automation}
          productId={productId}
        />
        <main className="content">
          <Current />
        </main>
      </div>
      {assistantProduct && <AssistantPanel key={assistantProduct.id} product={assistantProduct} page={route} />}
      <AgentQuestionDialog />
    </div>
  )
})
