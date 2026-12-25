// API handlers: products.*, sources.*, analysis.*, passport.* (src/shared/api.ts).

import { ApiError, type ApiArgs, type ApiResult } from '../../shared/api'
import type { Id } from '../../shared/types'
import type { Handlers } from '../api/router'
import type { Core } from '../core'
import { isClaimStatus } from './claim-input'
import type { PassportModule } from './module'
import { requireId } from './product-input'
import { productRoutes } from './product-routes'
import { sourceRoutes } from './source-routes'

/**
 * Content already prepared with the old facts goes back to review. The approval itself stays valid even if
 * the pipeline fails to process the notification.
 */
function sendBackForReview(core: Core, productId: Id, changedLineageIds: Id[]): void {
  try {
    const affected = core.services.pipeline?.invalidateForChangedFacts(productId, changedLineageIds)
    if (affected) core.log.info('passports', `${affected} pending item(s) sent back to review because facts changed`)
  } catch (error) {
    core.log.error('passports', `Could not send changed facts to the review queue: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function approvePassport(mod: PassportModule, args: ApiArgs<'passport.approve'>): ApiResult<'passport.approve'> {
  const { core, store, versions } = mod
  const productId = requireId(args?.productId, 'The product')
  const product = store.product(productId)
  const { version, changedLineageIds } = versions.approve(productId)
  core.log.info('passports', `Passport of "${product.name}" approved as version ${version.version}`)
  mod.touch()
  if (changedLineageIds.length > 0) sendBackForReview(core, productId, changedLineageIds)
  return version
}

const analysisRoutes = (mod: PassportModule): Handlers => ({
  'analysis.start': async (args) => {
    const productId = requireId(args?.productId, 'The product')
    await mod.analysis.start(productId)
    return mod.view(productId)
  },

  'analysis.stop': async (args) => {
    const productId = requireId(args?.productId, 'The product')
    mod.store.product(productId)
    await mod.analysis.stop(productId)
    return mod.view(productId)
  }
})

const passportRoutes = (mod: PassportModule): Handlers => ({
  'passport.get': (args) => mod.view(requireId(args?.productId, 'The product')),

  'passport.versions': (args) => {
    const productId = requireId(args?.productId, 'The product')
    mod.store.product(productId)
    return mod.repo.versions(productId)
  },

  'passport.claim.save': (args) => {
    const productId = requireId(args?.productId, 'The product')
    mod.store.product(productId)
    const claim = mod.claims.save(productId, args.claim)
    mod.touch()
    return claim
  },

  'passport.claim.setStatus': (args) => {
    if (!isClaimStatus(args?.status)) throw new ApiError('invalid_input', `Unknown claim status: ${String(args?.status)}`)
    const claim = mod.claims.setStatus(requireId(args.claimId, 'The claim'), args.status)
    mod.touch()
    return claim
  },

  'passport.claim.delete': (args) => {
    mod.claims.remove(requireId(args?.claimId, 'The claim'))
    mod.touch()
  },

  'passport.approve': (args) => approvePassport(mod, args)
})

export function registerHandlers(core: Core, mod: PassportModule): void {
  for (const routes of [productRoutes, sourceRoutes, analysisRoutes, passportRoutes]) core.router.register(routes(mod))
}
