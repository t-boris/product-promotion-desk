import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import type { Product } from '../../shared/types'
import { Icon } from './icons'
import { launchStages, type LaunchStage } from './pages/products/launch-path'
import { LaunchDots, useLaunchCounts } from './pages/products/LaunchPath'
import { productLabels } from './pages/products/product-labels'
import { useCurrentProduct } from './product-context'
import { NEW_PRODUCT_HREF, parseResearchHash, researchHref } from './route'
import { usePopover } from './ui'
import './product-switcher.css'

const ITEMS = '[role="menuitemradio"], [role="menuitem"]'

/** The item a key of the open list moves the focus to; null for a key that does not move it. */
function itemAfterKey(key: string, at: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return (at + 1 + count) % count
    case 'ArrowUp':
      return (at - 1 + count) % count
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/** Opening puts the focus in the list, on the current product. */
function useFocusOnOpen(open: boolean, box: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    if (!open) return
    const items = box.current?.querySelectorAll<HTMLElement>(ITEMS)
    const chosen = box.current?.querySelector<HTMLElement>('[aria-checked="true"]')
    ;(chosen ?? items?.[0])?.focus()
  }, [open, box])
}

function ProductItem({ product, label, chosen, stages, onChoose }: { product: Product; label: string; chosen: boolean; stages: LaunchStage[]; onChoose: () => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={chosen}
      className={`switcher-item${chosen ? ' on' : ''}`}
      title={label}
      onClick={onChoose}
      data-testid={`product-${product.id}`}
    >
      <span className="switcher-name">{label}</span>
      <LaunchDots stages={stages} testId={`launch-dots-${product.id}`} />
    </button>
  )
}

/** The button of the switcher: the current product and its launch path. A press opens or closes the list, Down only opens it. */
function SwitcherTrigger({
  buttonRef,
  label,
  stages,
  open,
  setOpen,
  disabled
}: {
  buttonRef: RefObject<HTMLButtonElement | null>
  label: string
  stages: LaunchStage[] | null
  open: boolean
  setOpen: (open: boolean) => void
  disabled: boolean
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="switcher-trigger"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`Product: ${label}`}
      title={label}
      disabled={disabled}
      onClick={() => setOpen(!open)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' && !open) {
          event.preventDefault()
          setOpen(true)
        }
      }}
      data-testid="product-switcher"
    >
      <span className="switcher-name">{label}</span>
      {stages && <LaunchDots stages={stages} testId="product-switcher-dots" />}
      <Icon name="chevronUpDown" small />
    </button>
  )
}

/** The open list: the products, then "New product". Up, Down, Home and End move through it, Escape closes it. */
function ProductMenu({ onClose, onNewProduct, children }: { onClose: () => void; onNewProduct: () => void; children: ReactNode }) {
  const onListKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(ITEMS))
    const at = items.findIndex((item) => item === document.activeElement)
    const next = itemAfterKey(event.key, at, items.length)
    if (next === null) return
    event.preventDefault()
    items[next]?.focus()
  }

  return (
    <div className="switcher-pop" role="menu" aria-label="Products" onKeyDown={onListKey} data-testid="product-switcher-list">
      {children}
      <a className="switcher-item switcher-new" role="menuitem" href={NEW_PRODUCT_HREF} onClick={onNewProduct} data-testid="new-product">
        <Icon name="plus" small />
        <span>New product</span>
      </a>
    </div>
  )
}

/**
 * The product switcher at the head of the sidebar (DEC-037): the current product with its launch path as dots, and a pop-up with every
 * product and "New product". Every screen but Accounts, Log and Settings shows the product chosen here, so the sidebar is where the
 * owner always sees which one that is. Works from the keyboard: Down opens the list, Up and Down move through it, Escape closes it
 * and gives the focus back to the button.
 */
export function ProductSwitcher() {
  const { products, current, setCurrent, loading } = useCurrentProduct()
  const { countsOf } = useLaunchCounts()
  const { open, setOpen, box } = usePopover()
  const trigger = useRef<HTMLButtonElement>(null)
  const labels = productLabels(products)
  const labelOf = (product: Product): string => labels.get(product.id) ?? product.name
  const stagesOf = (product: Product): LaunchStage[] =>
    launchStages(product.id, { hasSources: true, passportApproved: product.activePassportVersionId !== null, goals: product.goals.length, ...countsOf(product.id) })
  useFocusOnOpen(open, box)

  const close = (): void => {
    setOpen(false)
    trigger.current?.focus()
  }

  const choose = (product: Product): void => {
    const research = parseResearchHash(window.location.hash)
    if (product.id !== current?.id && (research.studyId || research.creating)) window.location.hash = researchHref()
    setCurrent(product.id)
    close()
  }

  const noProduct = loading ? 'Loading…' : 'No product yet'
  const currentLabel = current ? labelOf(current) : noProduct

  return (
    <div className="switcher" ref={box}>
      <SwitcherTrigger buttonRef={trigger} label={currentLabel} stages={current && stagesOf(current)} open={open} setOpen={setOpen} disabled={loading && !current} />
      {open && (
        <ProductMenu onClose={close} onNewProduct={() => setOpen(false)}>
          {products.map((product) => (
            <ProductItem key={product.id} product={product} label={labelOf(product)} chosen={product.id === current?.id} stages={stagesOf(product)} onChoose={() => choose(product)} />
          ))}
          {products.length > 0 && <div className="switcher-sep" role="separator" />}
        </ProductMenu>
      )}
    </div>
  )
}
