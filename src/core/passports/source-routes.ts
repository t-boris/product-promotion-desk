// The calls about the sources of a product (sources.* of src/shared/api.ts).

import { ApiError, type ApiArgs, type ApiResult } from '../../shared/api'
import { isMirroredSource } from '../../shared/sources'
import type { Id, ProductSource } from '../../shared/types'
import type { Handlers } from '../api/router'
import { tx } from '../db/database'
import type { PassportModule } from './module'
import { requireId } from './product-input'
import { defaultSourceLabel, previewSource, validateSource, type ValidSource } from './sources'
import type { ProductStore } from './store'

/** `changed` is the source being edited: it may keep its own address. */
function refuseDuplicate(store: ProductStore, productId: Id, valid: ValidSource, changed?: ProductSource): void {
  if (store.sources(productId).some((s) => s.id !== changed?.id && s.kind === valid.kind && s.ref === valid.ref)) {
    throw new ApiError('conflict', 'This source is already added to the product.')
  }
}

/** The source as the owner's edit makes it. */
function editedSource(current: ProductSource, args: ApiArgs<'sources.update'>): ValidSource {
  // "Edit" sends back the name it showed. A name the app made from the old address (its host, a file or folder name) is made
  // again from the new one; a name the owner chose stays.
  const keptAutoName = typeof args?.label === 'string' && args.label.trim() === current.label && current.label === defaultSourceLabel(current.kind, current.ref)
  return validateSource({ kind: current.kind, ref: args?.ref, label: keptAutoName ? undefined : args?.label, scope: args?.scope === undefined ? current.scope : args.scope })
}

function addSource(mod: PassportModule, args: ApiArgs<'sources.add'>): ApiResult<'sources.add'> {
  const { core, store } = mod
  const productId = requireId(args?.productId, 'The product')
  const product = store.product(productId)
  const valid = validateSource(args)
  refuseDuplicate(store, productId, valid)
  const source = tx(core.db, () => {
    const added = store.insertSource({ productId, ...valid })
    // The first website or description also becomes the product's own.
    if (valid.kind === 'url' && !product.websiteUrl) store.update(productId, { websiteUrl: valid.ref })
    if (valid.kind === 'text' && !product.description) store.update(productId, { description: valid.ref })
    return added
  })
  core.log.info('passports', `Source added to "${product.name}": ${valid.kind} ${valid.kind === 'text' ? '' : valid.ref}`.trim())
  mod.touch()
  return source
}

function updateSource(mod: PassportModule, args: ApiArgs<'sources.update'>): ApiResult<'sources.update'> {
  const { core, store } = mod
  const current = store.source(requireId(args?.id, 'The source'))
  const product = store.product(current.productId)
  // The mirrors of the website and the description change with Edit details (products.update). The rule is the one the
  // Sources tab uses to mark them "From product details", so the tab never offers "Edit" on a source refused here.
  if (isMirroredSource(current, product)) throw new ApiError('invalid_state', 'This source comes from the product details: change it with Edit details.')
  const valid = editedSource(current, args)
  refuseDuplicate(store, product.id, valid, current)
  tx(core.db, () => {
    store.updateSource(current.id, { ref: valid.ref, label: valid.label, scope: valid.scope })
    // A text the owner added and named becomes the description of a product that had none (sources.add). It stays in step
    // with that description, as removing it clears the description (sources.remove).
    if (current.kind === 'text' && product.description === current.ref) store.update(product.id, { description: valid.ref })
  })
  core.log.info('passports', `Source of "${product.name}" changed: ${valid.kind} ${valid.kind === 'text' ? '' : valid.ref}`.trim())
  mod.touch()
  return store.source(current.id)
}

function removeSource(mod: PassportModule, args: ApiArgs<'sources.remove'>): ApiResult<'sources.remove'> {
  const { core, store } = mod
  const source = store.source(requireId(args?.id, 'The source'))
  const product = store.product(source.productId)
  tx(core.db, () => {
    store.removeSource(source.id)
    if (source.kind === 'url' && product.websiteUrl === source.ref) store.update(product.id, { websiteUrl: null })
    if (source.kind === 'text' && product.description === source.ref) store.update(product.id, { description: null })
  })
  mod.touch()
}

export const sourceRoutes = (mod: PassportModule): Handlers => ({
  'sources.add': (args) => addSource(mod, args),
  'sources.update': (args) => updateSource(mod, args),
  'sources.remove': (args) => removeSource(mod, args),
  'sources.preview': (args) => previewSource(args)
})
