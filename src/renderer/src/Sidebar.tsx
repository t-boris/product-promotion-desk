import { FeedCount } from './FeedCount'
import { Icon, type IconName } from './icons'
import { PAGES, type PageDef } from './pages'
import type { attentionCountTone } from './pages/attention-tone'
import { ProductSwitcher } from './ProductSwitcher'
import type { PageId } from './route'
import { IconButton } from './ui'

/** What waits for the owner in the open product: how many things, and the colour of the number (null when nothing waits). */
export interface AttentionBadge {
  count: number
  tone: ReturnType<typeof attentionCountTone>
}

/** One glyph per main area; the ids are the ones of `PAGES`. */
const NAV_ICONS: Record<PageId, IconName> = {
  overview: 'overview',
  review: 'review',
  inbox: 'inbox',
  feed: 'feed',
  research: 'research',
  outreach: 'outreach',
  people: 'people',
  studio: 'studio',
  posts: 'posts',
  channels: 'channels',
  accounts: 'accounts',
  setup: 'setup',
  logs: 'logs',
  settings: 'settings'
}
/** Log and Settings are pinned to the bottom of the sidebar; the order of the others does not change. */
const FOOT_PAGES = new Set<PageId>(['logs', 'settings'])

interface SidebarProps {
  route: PageId
  productId: string | null
  attention: AttentionBadge
  onHide: () => void
}

function NavItem({ page, route, productId, attention }: { page: PageDef } & Omit<SidebarProps, 'onHide'>) {
  const active = page.id === route
  return (
    <a
      href={`#/${page.id}`}
      className={`nav-item ${active ? 'active' : ''}`}
      aria-current={active ? 'page' : undefined}
      onClick={(e) => {
        // Already here: keep the open product and tab instead of resetting the hash to the bare page.
        if (active) e.preventDefault()
      }}
      data-testid={`nav-${page.id}`}
    >
      <Icon name={NAV_ICONS[page.id]} />
      <span>{page.label}</span>
      {page.id === 'feed' && productId !== null && <FeedCount key={productId} productId={productId} />}
      {page.id === 'inbox' && attention.tone && (
        <span className={`count ${attention.tone}`} data-testid="attention-count">
          {attention.count}
        </span>
      )}
    </a>
  )
}

/** The main menu: the name of the application, the product switcher and the work areas. */
export function Sidebar({ onHide, ...nav }: SidebarProps) {
  const navItem = (page: PageDef) => <NavItem key={page.id} page={page} {...nav} />
  return (
    <aside className="sidebar" data-testid="sidebar">
      {/* The band is as high as the toolbar: the window buttons are drawn by macOS at its left, the toggle sits at its right. */}
      <div className="sidebar-band">
        <IconButton icon="sidebar" label="Hide menu" onClick={onHide} data-testid="menu-hide" />
      </div>
      <div className="brand">
        {/* The launch glyph: three rising bars in the accent tile, drawn in CSS (BUG-036). */}
        <span className="brand-mark" aria-hidden="true" data-testid="brand-mark">
          <span />
          <span />
          <span />
        </span>
        <span>Promotion Desk</span>
      </div>
      <ProductSwitcher />
      <nav aria-label="Work areas">
        <div className="nav-group">{PAGES.filter((page) => !FOOT_PAGES.has(page.id)).map(navItem)}</div>
        <div className="nav-group nav-foot">{PAGES.filter((page) => FOOT_PAGES.has(page.id)).map(navItem)}</div>
      </nav>
    </aside>
  )
}
