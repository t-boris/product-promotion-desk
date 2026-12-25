// The calls about products and their goals (products.* of src/shared/api.ts).

import { ApiError, type ApiArgs, type ApiResult } from '../../shared/api'
import type { Id, Product } from '../../shared/types'
import type { Handlers } from '../api/router'
import { tx } from '../db/database'
import type { PassportModule } from './module'
import { parseGoal, parseName, parseOptionalDescription, parseOptionalLocation, parseOptionalUrl, requireId } from './product-input'
import { defaultSourceLabel } from './sources'
import type { ProductStore } from './store'

/** A product can have several goals, but not an unbounded number: the Results tab shows them all. */
const MAX_GOALS = 20

/** Brings the source that mirrors one of the product's own details in step with it. `after` undefined = the detail was not given. */
function mirrorDetail(store: ProductStore, productId: Id, kind: 'url' | 'text', { before, after }: { before: string | null; after: string | null | undefined }): void {
  if (after === undefined || after === before) return
  const existing = store.sources(productId).find((s) => s.kind === kind && s.ref === before)
  if (after === null) {
    if (existing) store.removeSource(existing.id)
  } else if (existing) {
    store.updateSource(existing.id, { ref: after, label: defaultSourceLabel(kind, after) })
  } else {
    store.insertSource({ productId, kind, ref: after, label: defaultSourceLabel(kind, after), scope: null })
  }
}

/** The primary website and description are mirrored as sources so that the analysis only reads sources. */
function syncPrimary(store: ProductStore, product: Product, next: { websiteUrl?: string | null; description?: string | null }): void {
  mirrorDetail(store, product.id, 'url', { before: product.websiteUrl, after: next.websiteUrl })
  mirrorDetail(store, product.id, 'text', { before: product.description, after: next.description })
}

function createProduct(mod: PassportModule, args: ApiArgs<'products.create'>): ApiResult<'products.create'> {
  const { core, store } = mod
  const name = parseName(args?.name)
  const websiteUrl = parseOptionalUrl(args?.websiteUrl) ?? null
  const description = parseOptionalDescription(args?.description) ?? null
  if (!websiteUrl && !description) {
    throw new ApiError('invalid_input', 'Add a website address or a short description: one source is enough to start.')
  }
  const product = tx(core.db, () => {
    const created = store.insert({ name, websiteUrl, description })
    if (websiteUrl) store.insertSource({ productId: created.id, kind: 'url', ref: websiteUrl, label: new URL(websiteUrl).hostname, scope: null })
    if (description) store.insertSource({ productId: created.id, kind: 'text', ref: description, label: 'Description', scope: null })
    return created
  })
  core.log.info('passports', `Product created: ${product.name}`)
  mod.touch()
  return product
}

function updateProduct(mod: PassportModule, args: ApiArgs<'products.update'>): ApiResult<'products.update'> {
  const { core, store } = mod
  const id = requireId(args?.id, 'The product')
  const current = store.product(id)
  const name = args.name === undefined ? undefined : parseName(args.name)
  const websiteUrl = parseOptionalUrl(args.websiteUrl)
  const description = parseOptionalDescription(args.description)
  if (args.addSiteLink !== undefined && typeof args.addSiteLink !== 'boolean') throw new ApiError('invalid_input', 'The setting for the site\'s address must be on or off.')
  if (args.tagSiteLink !== undefined && typeof args.tagSiteLink !== 'boolean') throw new ApiError('invalid_input', 'The setting for the tags of the site\'s address must be on or off.')
  const location = parseOptionalLocation(args.location)
  const product = tx(core.db, () => {
    syncPrimary(store, current, { websiteUrl, description })
    const updated = store.update(id, { name, websiteUrl, description, addSiteLink: args.addSiteLink, tagSiteLink: args.tagSiteLink, location })
    if (!updated.websiteUrl && !updated.description && store.sources(id).length === 0) {
      throw new ApiError('invalid_input', 'A product needs at least a website address or a description.')
    }
    return updated
  })
  mod.touch()
  return product
}

async function deleteProduct(mod: PassportModule, args: ApiArgs<'products.delete'>): Promise<ApiResult<'products.delete'>> {
  const { core, store, analysis } = mod
  const id = requireId(args?.id, 'The product')
  const product = store.product(id)
  const dependents = store.dependents(id)
  if (dependents.sendActions > 0) {
    throw new ApiError('conflict', `"${product.name}" has publication history, which must be kept. Products with publications cannot be deleted.`)
  }
  if (dependents.channels > 0) {
    const one = dependents.channels === 1
    throw new ApiError('conflict', `"${product.name}" still has ${dependents.channels} connected ${one ? 'channel. Remove it' : 'channels. Remove them'} first.`)
  }
  // The data of companies leaves only through the cleanup, which reaches every copy of the database (REQ-030).
  core.services.outreach?.releaseProduct(id)
  await analysis.stop(id)
  store.remove(id)
  core.log.info('passports', `Product deleted: ${product.name}`)
  mod.touch()
}

function saveGoal(mod: PassportModule, args: ApiArgs<'products.saveGoal'>): ApiResult<'products.saveGoal'> {
  const { core, store } = mod
  const id = requireId(args?.id, 'The product')
  const goal = parseGoal(args.goal)
  if (goal.id === undefined && store.product(id).goals.length >= MAX_GOALS) {
    throw new ApiError('conflict', `A product can have at most ${MAX_GOALS} goals. Remove one before adding another.`)
  }
  const product = store.saveGoal(id, goal)
  // The log says that the goal changed, not what it says (BUG-066).
  core.log.info('passports', `Goal ${goal.id === undefined ? 'added' : 'changed'} for ${product.name}`)
  mod.touch()
  return product
}

function removeGoal(mod: PassportModule, args: ApiArgs<'products.removeGoal'>): ApiResult<'products.removeGoal'> {
  const { core, store } = mod
  const id = requireId(args?.id, 'The product')
  const product = store.removeGoal(id, requireId(args?.goalId, 'The goal'))
  core.log.info('passports', `Goal removed for ${product.name}`)
  mod.touch()
  return product
}

export const productRoutes = (mod: PassportModule): Handlers => ({
  'products.list': () => mod.store.list(),
  'products.create': (args) => createProduct(mod, args),
  'products.update': (args) => updateProduct(mod, args),
  'products.delete': (args) => deleteProduct(mod, args),
  'products.saveGoal': (args) => saveGoal(mod, args),
  'products.removeGoal': (args) => removeGoal(mod, args)
})
