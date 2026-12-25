// The renderer has no test runner of its own (vitest excludes src/renderer), so its pure routing rules are
// tested from here. The modules under test import only src/shared, which keeps these plain unit tests.
// This file holds the shell: addresses, events, the menu, the current product and the open forms; the screens have files of their own
// next to it (renderer-logic-*.test.ts).

import { describe, expect, it, vi } from 'vitest'
import type { ApiEvent } from '../shared/api'
import { createFanOut } from '../renderer/src/fan-out'
import { createProductChoiceStore, newestProduct, readLastProduct, resolveCurrentProduct, saveLastProduct, type ProductStorage } from '../renderer/src/current-product'
import { closeForm, mainForm, openForm, type OpenFormIds } from '../renderer/src/open-forms'
import { readMenuOpen, saveMenuOpen, type MenuStorage } from '../renderer/src/menu-state'
import { PAGE_IDS, PRODUCT_TABS, channelsAccountOf, navigateHashOf, parseSetupHash, postsHref, productHref, resolveRoute, setupHref } from '../renderer/src/route'

describe('hash routes (DEC-037)', () => {
  /** What an address resolves to, without the parts a test does not care about. */
  const to = (hash: string) => {
    const route = resolveRoute(hash)
    return { page: route.page, hash: route.hash, productId: route.productId, moved: route.moved }
  }

  it('lists the screens in the order of the sidebar, Log and Settings last', () => {
    expect([...PAGE_IDS]).toEqual(['overview', 'review', 'inbox', 'feed', 'research', 'outreach', 'people', 'studio', 'posts', 'channels', 'accounts', 'setup', 'logs', 'settings'])
  })

  it('reads a current address as it is, with no move', () => {
    for (const id of PAGE_IDS) expect(to(`#/${id}`)).toEqual({ page: id, hash: `#/${id}`, productId: null, moved: false })
    expect(to('#/setup/passport')).toEqual({ page: 'setup', hash: '#/setup/passport', productId: null, moved: false })
    expect(to('#/setup/new')).toEqual({ page: 'setup', hash: '#/setup/new', productId: null, moved: false })
    // The channel pages of a later phase hang off #/channels.
    expect(to('#/channels/c1/plan')).toEqual({ page: 'channels', hash: '#/channels/c1/plan', productId: null, moved: false })
  })

  it('shows the first screen for an address that names none, and does not move it', () => {
    for (const hash of ['', '#', '#/', '#/nothing', '#/products-x']) expect(to(hash)).toEqual({ page: null, hash, productId: null, moved: false })
  })

  it('takes the product out of ?product= and sets it as the current one', () => {
    expect(to('#/inbox?product=p1')).toEqual({ page: 'inbox', hash: '#/inbox', productId: 'p1', moved: true })
    expect(to('#/setup/goal?product=p1')).toEqual({ page: 'setup', hash: '#/setup/goal', productId: 'p1', moved: true })
    expect(to('#/channels?product=p1&account=a1')).toEqual({ page: 'channels', hash: '#/channels?account=a1', productId: 'p1', moved: true })
    expect(to('#/overview?product=a%20b%2Fc')).toMatchObject({ productId: 'a b/c' })
    // A blank product names none, and the address is still cleaned.
    expect(to('#/inbox?product=%20')).toEqual({ page: 'inbox', hash: '#/inbox', productId: null, moved: true })
  })

  it('leaves the ?product= of the Accounts screen alone: it names the product the new-account form was opened from', () => {
    expect(to('#/accounts/new?product=p1')).toEqual({ page: 'accounts', hash: '#/accounts/new?product=p1', productId: null, moved: false })
    expect(to('#/accounts/a1')).toMatchObject({ page: 'accounts', moved: false })
  })

  describe('every address of the old menu lands on the right new screen (DEC-037)', () => {
    it('#/attention goes to the Inbox, #/opportunities to the Feed, #/results to the Overview', () => {
      expect(to('#/attention')).toEqual({ page: 'inbox', hash: '#/inbox', productId: null, moved: true })
      expect(to('#/opportunities')).toEqual({ page: 'feed', hash: '#/feed', productId: null, moved: true })
      expect(to('#/results')).toEqual({ page: 'overview', hash: '#/overview', productId: null, moved: true })
    })

    it('#/publications[/<productId>] goes to Posts and sets the product it names', () => {
      expect(to('#/publications')).toEqual({ page: 'posts', hash: '#/posts', productId: null, moved: true })
      expect(to('#/publications/p1')).toEqual({ page: 'posts', hash: '#/posts', productId: 'p1', moved: true })
      expect(to('#/publications/p%201')).toMatchObject({ page: 'posts', productId: 'p 1' })
    })

    it('#/products[/<productId>] goes to Setup and sets the product it names', () => {
      expect(to('#/products')).toEqual({ page: 'setup', hash: '#/setup', productId: null, moved: true })
      expect(to('#/products/p1')).toEqual({ page: 'setup', hash: '#/setup', productId: 'p1', moved: true })
    })

    it('#/products/<productId>/<tab> keeps the four tabs of Setup', () => {
      for (const tab of ['sources', 'passport', 'analysis', 'goal'] as const) {
        expect(to(`#/products/p1/${tab}`)).toEqual({ page: 'setup', hash: `#/setup/${tab}`, productId: 'p1', moved: true })
      }
      // An unknown tab is no tab.
      expect(to('#/products/p1/billing')).toEqual({ page: 'setup', hash: '#/setup', productId: 'p1', moved: true })
    })

    it('#/products/<productId>/channels goes to Channels and keeps the account the Channels screen should choose', () => {
      expect(to('#/products/p1/channels')).toEqual({ page: 'channels', hash: '#/channels', productId: 'p1', moved: true })
      expect(to('#/products/p1/channels?account=a1')).toEqual({ page: 'channels', hash: '#/channels?account=a1', productId: 'p1', moved: true })
      expect(to('#/products/p1/channels?account=%20')).toEqual({ page: 'channels', hash: '#/channels', productId: 'p1', moved: true })
      expect(to('#/products/p1/channels?other=1')).toMatchObject({ hash: '#/channels' })
    })

    it('#/products/<productId>/results goes to the Overview', () => {
      expect(to('#/products/p1/results')).toEqual({ page: 'overview', hash: '#/overview', productId: 'p1', moved: true })
    })

    it('ignores the leading characters of the hash, as before', () => {
      expect(to('#products')).toEqual({ page: 'setup', hash: '#/setup', productId: null, moved: true })
      expect(to('#attention')).toMatchObject({ page: 'inbox', hash: '#/inbox' })
    })

    it('reads a page and the product after the page name only on the old product pages', () => {
      // `#/opportunities/p1/channels` never named a product: only the old product pages did.
      expect(to('#/opportunities/p1/channels')).toEqual({ page: 'feed', hash: '#/feed', productId: null, moved: true })
    })
  })

  it('builds links to a place of a product, with ?product= naming the product', () => {
    expect(productHref('p1', 'channels')).toBe('#/channels?product=p1')
    expect(productHref('p1')).toBe('#/setup?product=p1')
    expect(productHref('p1', 'passport')).toBe('#/setup/passport?product=p1')
    expect(productHref('p1', 'results')).toBe('#/overview?product=p1')
    // No product: the same place for the current product.
    expect(productHref(null, 'channels')).toBe('#/channels')
    expect(productHref(undefined)).toBe('#/setup')
    expect(productHref(null, 'goal')).toBe('#/setup/goal')
    expect(postsHref('p1')).toBe('#/posts?product=p1')
    expect(postsHref(null)).toBe('#/posts')
    expect(postsHref()).toBe('#/posts')
    expect(setupHref()).toBe('#/setup')
    expect(setupHref('analysis')).toBe('#/setup/analysis')
  })

  it('round-trips a link: the screen and the product come back, and ids that need escaping survive', () => {
    for (const tab of PRODUCT_TABS) {
      const route = resolveRoute(productHref('a b/c&d=1', tab))
      expect(route.productId).toBe('a b/c&d=1')
      expect(route.page).toBe(tab === 'channels' ? 'channels' : tab === 'results' ? 'overview' : 'setup')
      expect(route.hash).not.toContain('product')
    }
    expect(resolveRoute(postsHref('a b/c')).productId).toBe('a b/c')
  })

  it('carries the account a Channels screen should choose in "Connect a channel" (BUG-063)', () => {
    expect(productHref('p1', 'channels', 'a1')).toBe('#/channels?product=p1&account=a1')
    expect(productHref(null, 'channels', 'a1')).toBe('#/channels?account=a1')
    expect(channelsAccountOf(productHref('p1', 'channels', 'a1'))).toBe('a1')
    // The settled address (the product taken out) still names the account, and so does an old link.
    expect(channelsAccountOf(resolveRoute(productHref('p1', 'channels', 'a1')).hash)).toBe('a1')
    expect(channelsAccountOf('#/products/p1/channels?account=a1')).toBe('a1')
    // Ids that need escaping round-trip, in the product and in the account.
    const href = productHref('a b/c', 'channels', 'x y/z&w=1')
    expect(resolveRoute(href).productId).toBe('a b/c')
    expect(channelsAccountOf(href)).toBe('x y/z&w=1')
    // No account, a blank one or another place: the link and no choice.
    expect(productHref('p1', 'channels', '')).toBe('#/channels?product=p1')
    expect(productHref('p1', 'goal', 'a1')).toBe('#/setup/goal?product=p1')
    expect(channelsAccountOf('#/channels')).toBeNull()
    expect(channelsAccountOf('#/channels?account=%20')).toBeNull()
    expect(channelsAccountOf('#/channels?other=1')).toBeNull()
    expect(channelsAccountOf('#/setup/goal?account=a1')).toBeNull()
    expect(channelsAccountOf('#/products/p1?account=a1')).toBeNull()
    expect(channelsAccountOf('#/accounts/p1/channels?account=a1')).toBeNull()
    expect(channelsAccountOf('')).toBeNull()
  })

  it('reads the tab of Setup and the new-product form from the settled address', () => {
    expect(parseSetupHash('#/setup')).toEqual({ tab: 'sources', creating: false })
    expect(parseSetupHash('#/setup/goal')).toEqual({ tab: 'goal', creating: false })
    expect(parseSetupHash('#/setup/goal?product=p1')).toEqual({ tab: 'goal', creating: false })
    expect(parseSetupHash('#/setup/new')).toEqual({ tab: 'sources', creating: true })
    expect(parseSetupHash('#/setup/nothing')).toEqual({ tab: 'sources', creating: false })
    // An old address is read as the screen it became.
    expect(parseSetupHash('#/products/p1/analysis')).toEqual({ tab: 'analysis', creating: false })
    // Other screens have no tab and no form.
    expect(parseSetupHash('#/inbox')).toEqual({ tab: 'sources', creating: false })
    expect(parseSetupHash('')).toEqual({ tab: 'sources', creating: false })
  })
})

describe('the navigate event of the native menu (BUG-048)', () => {
  it('asks for a page only through a navigate event with a hash route', () => {
    expect(navigateHashOf({ type: 'navigate', hash: '#/settings' })).toBe('#/settings')
    // An address of the old menu is still a route: the shell redirects it.
    expect(navigateHashOf({ type: 'navigate', hash: '#/products/p1/channels' })).toBe('#/products/p1/channels')
    expect(navigateHashOf({ type: 'navigate', hash: '#/inbox' })).toBe('#/inbox')
  })

  it('ignores every other event and a hash that is not a route', () => {
    expect(navigateHashOf({ type: 'changed', scope: 'settings' })).toBeNull()
    for (const hash of ['', '#', 'settings', 'https://example.com/#/settings', '#/set tings']) {
      expect(navigateHashOf({ type: 'navigate', hash } satisfies ApiEvent)).toBeNull()
    }
  })

  it('names a page that the shell knows', () => {
    expect(resolveRoute(navigateHashOf({ type: 'navigate', hash: '#/settings' }) ?? '').page).toBe('settings')
  })
})

describe('one bridge subscription for every screen (BUG-061)', () => {
  /** The preload bridge: each onEvent call adds one ipcRenderer listener, which Node warns about from the 11th. */
  const fakeBridge = () => {
    const listeners = new Set<(event: ApiEvent) => void>()
    const remove = vi.fn()
    const onEvent = vi.fn((handler: (event: ApiEvent) => void) => {
      listeners.add(handler)
      return () => {
        remove()
        listeners.delete(handler)
      }
    })
    return { onEvent, remove, listeners, push: (event: ApiEvent) => [...listeners].forEach((listener) => listener(event)) }
  }
  const changed: ApiEvent = { type: 'changed', scope: 'accounts' }
  const paused: ApiEvent = { type: 'changed', scope: 'settings' }

  it('makes one onEvent call for twenty subscribers, so the bridge holds one listener', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    for (let i = 0; i < 20; i++) subscribe(() => undefined)
    expect(bridge.onEvent).toHaveBeenCalledTimes(1)
    expect(bridge.listeners.size).toBe(1)
  })

  it('hands every event to every handler once, in order', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    const handlers = Array.from({ length: 20 }, () => vi.fn())
    handlers.forEach((handler) => subscribe(handler))
    bridge.push(changed)
    bridge.push(paused)
    for (const handler of handlers) {
      expect(handler).toHaveBeenCalledTimes(2)
      expect(handler).toHaveBeenNthCalledWith(1, changed)
      expect(handler).toHaveBeenNthCalledWith(2, paused)
    }
  })

  it('stops only the handler that unsubscribed', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    const [first, second] = [vi.fn(), vi.fn()]
    const stopFirst = subscribe(first)
    subscribe(second)
    stopFirst()
    bridge.push(changed)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(bridge.remove).not.toHaveBeenCalled()
    expect(bridge.listeners.size).toBe(1)
  })

  it('removes the bridge listener when the last handler leaves, and registers again on the next subscribe', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    const stopA = subscribe(() => undefined)
    const stopB = subscribe(() => undefined)
    stopA()
    expect(bridge.remove).not.toHaveBeenCalled()
    stopB()
    expect(bridge.remove).toHaveBeenCalledTimes(1)
    expect(bridge.listeners.size).toBe(0)

    const late = vi.fn()
    subscribe(late)
    expect(bridge.onEvent).toHaveBeenCalledTimes(2)
    bridge.push(changed)
    expect(late).toHaveBeenCalledTimes(1)
  })

  it('treats a second unsubscribe as nothing, and lets a handler leave while an event is being handed out', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    const calls: string[] = []
    let stopB = (): void => undefined
    subscribe(() => {
      calls.push('a')
      stopB()
    })
    stopB = subscribe(() => calls.push('b'))
    const stopC = subscribe(() => calls.push('c'))
    bridge.push(changed)
    // b left during the event, before its turn: it does not get that event.
    expect(calls).toEqual(['a', 'c'])
    stopB()
    stopC()
    stopC()
    expect(bridge.remove).toHaveBeenCalledTimes(0)
    expect(bridge.listeners.size).toBe(1)
  })

  it('removes the bridge listener exactly once however often the last handler is unsubscribed', () => {
    const bridge = fakeBridge()
    const subscribe = createFanOut<ApiEvent>(bridge.onEvent)
    const stop = subscribe(() => undefined)
    stop()
    stop()
    expect(bridge.remove).toHaveBeenCalledTimes(1)
  })
})

describe('the main menu can be hidden and the choice is remembered', () => {
  const memory = (): MenuStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>()
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
  }

  it('is shown until the owner hides it, then stays hidden until shown again', () => {
    const storage = memory()
    expect(readMenuOpen(storage)).toBe(true)
    saveMenuOpen(storage, false)
    expect(readMenuOpen(storage)).toBe(false)
    saveMenuOpen(storage, true)
    expect(readMenuOpen(storage)).toBe(true)
  })

  it('is shown whenever the browser gives no usable storage', () => {
    const broken: MenuStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      }
    }
    expect(readMenuOpen(undefined)).toBe(true)
    expect(readMenuOpen(broken)).toBe(true)
    expect(() => saveMenuOpen(broken, false)).not.toThrow()
    expect(() => saveMenuOpen(undefined, false)).not.toThrow()
  })
})

describe('the current product (DEC-037; BUG-042, BUG-068, BUG-069)', () => {
  const product = (id: string, createdAt: string) => ({ id, createdAt })
  const products = [product('p1', '2026-11-01T00:00:00.000Z'), product('p2', '2026-11-05T00:00:00.000Z'), product('p3', '2026-11-03T00:00:00.000Z')]
  const choice = (wanted: string | null, pending: string | null = null) => ({ wanted, pending })
  const memory = (initial?: Record<string, string>): ProductStorage & { data: Map<string, string> } => {
    const data = new Map(Object.entries(initial ?? {}))
    return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
  }

  it('is the chosen product while the list holds it', () => {
    expect(resolveCurrentProduct(products, choice('p3'))).toBe('p3')
    expect(resolveCurrentProduct(products, choice('p1', 'p9'))).toBe('p1')
  })

  it('falls back to the newest product: nothing chosen, a product that was deleted, a link to one that does not exist', () => {
    expect(resolveCurrentProduct(products, choice(null))).toBe('p2')
    expect(resolveCurrentProduct(products, choice('gone'))).toBe('p2')
    expect(resolveCurrentProduct(products, choice('gone', 'also-gone'))).toBe('p2')
  })

  it('is none when there is no product at all', () => {
    expect(resolveCurrentProduct([], choice(null))).toBeNull()
    expect(resolveCurrentProduct([], choice('p1'))).toBeNull()
  })

  it('a product that was just created is current before the list has loaded it, and only until the list holds it', () => {
    // After "Create product" the choice names the new product while `products.list` still holds the old rows: the screen must not jump back to an older one.
    expect(resolveCurrentProduct(products, choice('p4', 'p4'))).toBe('p4')
    expect(resolveCurrentProduct([], choice('p4', 'p4'))).toBe('p4')
    // Once it is settled the ordinary rule applies, so a later deletion elsewhere falls back to the newest again.
    expect(resolveCurrentProduct(products, choice('p4'))).toBe('p2')
    expect(resolveCurrentProduct([...products, product('p4', '2026-11-10T00:00:00.000Z')], choice('p4'))).toBe('p4')
  })

  it('the newest product is the last one made; the last of equal times wins', () => {
    expect(newestProduct(products)?.id).toBe('p2')
    expect(newestProduct([product('a', 'T'), product('b', 'T')])?.id).toBe('b')
    expect(newestProduct([])).toBeNull()
  })

  it('remembers the choice under ppd.lastProduct and reads what the old Products page stored', () => {
    const storage = memory({ 'ppd.lastProduct': 'p3' })
    expect(readLastProduct(storage)).toBe('p3')
    saveLastProduct(storage, 'p1')
    expect(storage.data.get('ppd.lastProduct')).toBe('p1')
    expect(createProductChoiceStore(storage).snapshot()).toEqual({ wanted: 'p1', pending: null })
  })

  it('works without storage: unreadable, unwritable or missing', () => {
    const broken: ProductStorage = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('full')
      }
    }
    for (const storage of [undefined, broken]) {
      expect(readLastProduct(storage)).toBeNull()
      expect(() => saveLastProduct(storage, 'p1')).not.toThrow()
      const store = createProductChoiceStore(storage)
      expect(store.snapshot()).toEqual({ wanted: null, pending: null })
      // The choice lasts as long as the window does.
      store.choose('p2')
      expect(store.snapshot()).toEqual({ wanted: 'p2', pending: null })
    }
    expect(readLastProduct(memory({ 'ppd.lastProduct': '' }))).toBeNull()
  })

  it('tells its subscribers about a real change only, with the same snapshot until then', () => {
    const storage = memory()
    const store = createProductChoiceStore(storage)
    const heard = vi.fn()
    const stop = store.subscribe(heard)
    const first = store.snapshot()
    store.choose('p1')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(store.snapshot()).not.toBe(first)
    const second = store.snapshot()
    store.choose('p1')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(store.snapshot()).toBe(second)
    stop()
    store.choose('p2')
    expect(heard).toHaveBeenCalledTimes(1)
    expect(storage.data.get('ppd.lastProduct')).toBe('p2')
  })

  it('a created product is chosen and pending until the list holds it, then settles', () => {
    const storage = memory({ 'ppd.lastProduct': 'p1' })
    const store = createProductChoiceStore(storage)
    store.chooseCreated('p4')
    expect(store.snapshot()).toEqual({ wanted: 'p4', pending: 'p4' })
    expect(storage.data.get('ppd.lastProduct')).toBe('p4')
    store.settle()
    expect(store.snapshot()).toEqual({ wanted: 'p4', pending: null })
    // A choice made while a product was pending keeps the pending one until it settles.
    store.chooseCreated('p5')
    store.choose('p1')
    expect(store.snapshot()).toEqual({ wanted: 'p1', pending: 'p5' })
  })
})

describe('the on-demand form that owns the filled button (BUG-040)', () => {
  const open = (...ids: string[]): OpenFormIds => ids.reduce<OpenFormIds>((forms, id) => openForm(forms, id), [])

  it('nobody owns it while no form is open', () => {
    expect(mainForm([])).toBeNull()
  })

  it('the form opened last owns it, and a form opened before it does not', () => {
    expect(mainForm(open('a'))).toBe('a')
    expect(mainForm(open('a', 'b'))).toBe('b')
    expect(mainForm(open('a', 'b', 'c'))).toBe('c')
  })

  it('closing the form that owns it hands it to the one opened before', () => {
    expect(mainForm(closeForm(open('a', 'b', 'c'), 'c'))).toBe('b')
    expect(mainForm(closeForm(closeForm(open('a', 'b', 'c'), 'c'), 'b'))).toBe('a')
    expect(mainForm(closeForm(open('a'), 'a'))).toBeNull()
  })

  it('closing a form that does not own it leaves the owner as it is', () => {
    expect(mainForm(closeForm(open('a', 'b', 'c'), 'a'))).toBe('c')
    expect(mainForm(closeForm(open('a', 'b', 'c'), 'b'))).toBe('c')
  })

  it('registering a form again does not duplicate it and does not take the button from a newer form', () => {
    const forms = open('a', 'b')
    expect(openForm(forms, 'a')).toEqual(['a', 'b'])
    expect(mainForm(openForm(forms, 'a'))).toBe('b')
    expect(openForm(forms, 'b')).toBe(forms)
  })

  it('an id is in the list once, however often it is registered', () => {
    expect(open('a', 'a', 'b', 'a', 'b')).toEqual(['a', 'b'])
  })

  it('closing a form that is not open changes nothing', () => {
    const forms = open('a', 'b')
    expect(closeForm(forms, 'x')).toBe(forms)
  })

  it('a form that was closed and opens again is the newest', () => {
    expect(mainForm(openForm(closeForm(open('a', 'b'), 'a'), 'a'))).toBe('a')
    expect(open('a', 'b').length).toBe(2)
  })
})
