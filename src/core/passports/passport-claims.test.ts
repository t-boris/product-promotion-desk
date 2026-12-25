// The statements of a passport: how they are approved, versioned, sent back to review and set against each other.

import { describe, expect, it, vi } from 'vitest'
import { newId } from '../db/database'
import { passportsOf } from './index'
import type { Claim, Id, PassportSection } from '../../shared/types'
import { addClaim, claimsOf, newProduct } from './passport-fixture'
import { makeHarness, type Harness } from './testkit'

describe('claims: kinds, sources and the rules for approval (REQ-001)', () => {
  it('a claim typed by the user is a fact with a source and a verification date', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const claim = await addClaim(h, productId, 'offer', 'Calculates a natal chart')
    expect(claim).toMatchObject({ kind: 'fact', status: 'proposed', verifiedAt: '2026-11-08T12:00:00.000Z' })
    expect(claim.sources).toEqual([{ sourceId: null, ref: 'Entered by the user', verifiedAt: '2026-11-08T12:00:00.000Z' }])
  })

  it('assumptions and unknowns carry no sources and stay what they are when edited', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const assumption = await addClaim(h, productId, 'audience', 'Probably hobby astrologers', { kind: 'assumption' })
    expect(assumption).toMatchObject({ kind: 'assumption', sources: [], verifiedAt: null })
    const edited = await h.call('passport.claim.save', { productId, claim: { id: assumption.id, section: 'audience', text: 'Probably hobby astrologers and tarot readers' } })
    expect(edited).toMatchObject({ kind: 'assumption', sources: [], verifiedAt: null })
    const confirmed = await h.call('passport.claim.save', {
      productId,
      claim: { id: assumption.id, section: 'audience', text: 'Hobby astrologers', sources: [{ sourceId: null, ref: 'Customer interviews', verifiedAt: '2026-10-01T00:00:00.000Z' }] }
    })
    expect(confirmed).toMatchObject({ kind: 'fact', verifiedAt: '2026-10-01T00:00:00.000Z' })
  })

  it('refuses to approve unknowns, contradictions and unsourced price statements', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const unknown = await addClaim(h, productId, 'terms', 'Price is not known yet', { kind: 'unknown' })
    await expect(h.call('passport.claim.setStatus', { claimId: unknown.id, status: 'approved' })).rejects.toMatchObject({ code: 'claim_not_usable' })
    const guess = await addClaim(h, productId, 'terms', 'The first chart is probably free', { kind: 'assumption' })
    await expect(h.call('passport.claim.setStatus', { claimId: guess.id, status: 'approved' })).rejects.toMatchObject({ code: 'claim_not_usable' })
    // The same statement becomes usable once the user stands behind it with a source.
    const verified = await h.call('passport.claim.save', {
      productId,
      claim: { id: guess.id, section: 'terms', text: 'The first chart is free', sources: [{ sourceId: null, ref: 'Pricing page, checked by the owner', verifiedAt: '2026-11-08T00:00:00.000Z' }] }
    })
    expect((await h.call('passport.claim.setStatus', { claimId: verified.id, status: 'approved' })).status).toBe('approved')
    // Prohibiting needs no source: it only restricts.
    expect((await h.call('passport.claim.setStatus', { claimId: unknown.id, status: 'prohibited' })).status).toBe('prohibited')
  })

  it('editing the words of an approved claim returns it to review; prohibition stays', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const claim = await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    const edited = await h.call('passport.claim.save', { productId, claim: { id: claim.id, section: 'offer', text: 'Calculates natal and synastry charts' } })
    expect(edited.status).toBe('proposed')
    const prohibited = await addClaim(h, productId, 'communication', 'Guarantees accurate predictions')
    await h.call('passport.claim.setStatus', { claimId: prohibited.id, status: 'prohibited' })
    const reworded = await h.call('passport.claim.save', { productId, claim: { id: prohibited.id, section: 'communication', text: 'Guarantees exact predictions' } })
    expect(reworded.status).toBe('prohibited')
  })

  it('rejects malformed claim input', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    await expect(h.call('passport.claim.save', { productId, claim: { section: 'pricing' as PassportSection, text: 'x' } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('passport.claim.save', { productId, claim: { section: 'offer', text: '   ' } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('passport.claim.setStatus', { claimId: newId(), status: 'approved' })).rejects.toMatchObject({ code: 'not_found' })
    await expect(h.call('passport.claim.setStatus', { claimId: newId(), status: 'bogus' as never })).rejects.toMatchObject({ code: 'invalid_input' })
  })
})

describe('passport versions: history is preserved (REQ-001)', () => {
  it('editing an approved passport starts a draft copy; the approved version is never changed', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const a = await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    await addClaim(h, productId, 'identity', 'The product is called Natal Mystic', { approve: true })
    const v1 = await h.call('passport.approve', { productId })
    const v1Claims = await claimsOf(h, productId)

    const edited = await h.call('passport.claim.save', { productId, claim: { id: a.id, section: 'offer', text: 'Calculates natal charts instantly' } })
    expect(edited.id).not.toBe(a.id)
    expect(edited.lineageId).toBe(a.lineageId)
    expect(edited.passportVersionId).not.toBe(v1.id)

    const view = await h.call('passport.get', { productId })
    expect(view.version).toMatchObject({ version: 2, status: 'draft' })
    expect(view.claims).toHaveLength(2)
    expect(view.claims.map((c) => c.lineageId).sort()).toEqual(v1Claims.map((c) => c.lineageId).sort())
    // The untouched claim was copied with a new id and the same lineage, status and sources.
    const copy = view.claims.find((c) => c.lineageId !== a.lineageId)
    const original = v1Claims.find((c) => c.lineageId === copy?.lineageId)
    expect(copy?.id).not.toBe(original?.id)
    expect(copy).toMatchObject({ status: 'approved', text: original?.text, sources: original?.sources })

    // The approved version still has exactly what it had.
    const stored = passportsOf(h.core).repo.claims(v1.id)
    const summary = (claims: Claim[]) => claims.map((c) => [c.id, c.text, c.status]).sort()
    expect(summary(stored)).toEqual(summary(v1Claims))
    expect(h.core.services.knowledge?.approvedClaims(productId).find((c) => c.lineageId === a.lineageId)?.text).toBe('Calculates a natal chart')
  })

  it('approving the draft supersedes the previous version without changing it', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const a = await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    const v1 = await h.call('passport.approve', { productId })
    await h.call('passport.claim.save', { productId, claim: { id: a.id, section: 'offer', text: 'Calculates natal charts instantly' } })
    const draftClaim = (await claimsOf(h, productId))[0]
    await h.call('passport.claim.setStatus', { claimId: draftClaim.id, status: 'approved' })
    const v2 = await h.call('passport.approve', { productId })

    const versions = await h.call('passport.versions', { productId })
    expect(versions.map((v) => [v.version, v.status])).toEqual([
      [2, 'approved'],
      [1, 'superseded']
    ])
    expect((await h.call('products.list', undefined))[0].activePassportVersionId).toBe(v2.id)
    expect(passportsOf(h.core).repo.claims(v1.id).map((c) => c.text)).toEqual(['Calculates a natal chart'])
    expect(h.core.services.knowledge?.activeVersionId(productId)).toBe(v2.id)
    expect(h.core.services.knowledge?.approvedClaims(productId).map((c) => c.text)).toEqual(['Calculates natal charts instantly'])
    // The superseded version cannot be edited any more.
    await expect(h.call('passport.claim.setStatus', { claimId: a.id, status: 'rejected' })).rejects.toMatchObject({ code: 'read_only' })
    // And nothing is left to approve.
    await expect(h.call('passport.approve', { productId })).rejects.toMatchObject({ code: 'no_draft' })
  })

  it('cannot approve a passport without any approved claim', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    await addClaim(h, productId, 'offer', 'Calculates a natal chart')
    await expect(h.call('passport.approve', { productId })).rejects.toMatchObject({ code: 'nothing_to_approve' })
  })

  it('exposes only the approved version to the rest of the application, never a draft', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const knowledge = h.core.services.knowledge
    expect(knowledge?.activeVersionId(productId)).toBeNull()
    expect(knowledge?.approvedClaims(productId)).toEqual([])
    const ok = await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    const rejected = await addClaim(h, productId, 'offer', 'Predicts the future')
    await h.call('passport.claim.setStatus', { claimId: rejected.id, status: 'rejected' })
    const banned = await addClaim(h, productId, 'communication', 'Promises medical advice')
    await h.call('passport.claim.setStatus', { claimId: banned.id, status: 'prohibited' })
    await addClaim(h, productId, 'audience', 'Hobby astrologers', { kind: 'assumption' })
    expect(knowledge?.approvedClaims(productId)).toEqual([]) // nothing is visible before the first approval
    await h.call('passport.approve', { productId })
    expect(knowledge?.approvedClaims(productId).map((c) => c.id)).toHaveLength(1)
    expect(knowledge?.approvedClaims(productId)[0].lineageId).toBe(ok.lineageId)
    expect(knowledge?.prohibitedClaims(productId).map((c) => c.text)).toEqual(['Promises medical advice'])
    // A pending edit is invisible until it is approved.
    await h.call('passport.claim.save', { productId, claim: { section: 'offer', text: 'Draft-only claim' } })
    expect(knowledge?.approvedClaims(productId).map((c) => c.text)).not.toContain('Draft-only claim')
    expect(knowledge?.approvedClaims(newId())).toEqual([])
  })
})

describe('changed facts go back to review (REQ-001, SRC-001 section 2)', () => {
  async function approvedPassport(h: Harness) {
    const productId = await newProduct(h)
    const price = await addClaim(h, productId, 'terms', 'The first chart is free', { approve: true })
    const offer = await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    const lang = await addClaim(h, productId, 'geo_languages', 'Available in English', { approve: true })
    const kept = await addClaim(h, productId, 'identity', 'The product is called Natal Mystic', { approve: true })
    await h.call('passport.approve', { productId })
    return { productId, price, offer, lang, kept }
  }

  it('reports exactly the lineages whose text changed or that were rejected, prohibited or deleted', async () => {
    const h = makeHarness()
    const invalidate = vi.fn((_productId: Id, _lineageIds: Id[]) => 3)
    h.core.services.pipeline = { invalidateForChangedFacts: invalidate, reviewAgainForAddress: () => 0 }
    const { productId, price, offer, lang, kept } = await approvedPassport(h)
    expect(invalidate).not.toHaveBeenCalled() // the first approval has no earlier facts to change

    await h.call('passport.claim.save', { productId, claim: { id: price.id, section: 'terms', text: 'The first chart is free of charge' } })
    const draft = await claimsOf(h, productId)
    const draftOf = (lineage: string): Claim => draft.find((c) => c.lineageId === lineage) as Claim
    await h.call('passport.claim.setStatus', { claimId: draftOf(price.lineageId).id, status: 'approved' })
    await h.call('passport.claim.setStatus', { claimId: draftOf(offer.lineageId).id, status: 'rejected' })
    await h.call('passport.claim.setStatus', { claimId: draftOf(lang.lineageId).id, status: 'prohibited' })
    const added = await addClaim(h, productId, 'communication', 'Never promise medical results', { approve: true })
    await h.call('passport.claim.setStatus', { claimId: added.id, status: 'prohibited' })
    await h.call('passport.approve', { productId })

    expect(invalidate).toHaveBeenCalledTimes(1)
    const [calledProduct, lineages] = invalidate.mock.calls[0]
    expect(calledProduct).toBe(productId)
    expect([...lineages].sort()).toEqual([price.lineageId, offer.lineageId, lang.lineageId, added.lineageId].sort())
    expect(lineages).not.toContain(kept.lineageId)
  })

  it('reports a deleted fact, and nothing when only unrelated claims change', async () => {
    const h = makeHarness()
    const invalidate = vi.fn((_productId: Id, _lineageIds: Id[]) => 0)
    h.core.services.pipeline = { invalidateForChangedFacts: invalidate, reviewAgainForAddress: () => 0 }
    const { productId, offer, kept } = await approvedPassport(h)

    await h.call('passport.claim.save', { productId, claim: { section: 'materials', text: 'A demo video exists' } })
    await h.call('passport.approve', { productId })
    expect(invalidate).not.toHaveBeenCalled()

    const draft = await claimsOf(h, productId)
    await h.call('passport.claim.delete', { claimId: (draft.find((c) => c.lineageId === offer.lineageId) as Claim).id })
    await h.call('passport.approve', { productId })
    expect(invalidate).toHaveBeenCalledWith(productId, [offer.lineageId])
    expect(invalidate.mock.calls[0][1]).not.toContain(kept.lineageId)
  })

  it('works without a pipeline module and survives a failing one; the approval stands', async () => {
    const h = makeHarness()
    const { productId, offer } = await approvedPassport(h)
    h.core.services.pipeline = undefined // the flow module may not be there (yet)
    await h.call('passport.claim.setStatus', { claimId: offer.id, status: 'rejected' })
    await expect(h.call('passport.approve', { productId })).resolves.toMatchObject({ version: 2 })

    h.core.services.pipeline = {
      reviewAgainForAddress: () => 0,
      invalidateForChangedFacts: () => {
        throw new Error('review queue exploded')
      }
    }
    const draftClaim = (await claimsOf(h, productId)).find((c) => c.lineageId === offer.lineageId) as Claim
    await h.call('passport.claim.setStatus', { claimId: draftClaim.id, status: 'proposed' })
    const extra = await addClaim(h, productId, 'offer', 'Another capability', { approve: true })
    await h.call('passport.claim.setStatus', { claimId: extra.id, status: 'prohibited' })
    await expect(h.call('passport.approve', { productId })).resolves.toMatchObject({ version: 3, status: 'approved' })
    expect(h.core.log.list(50, 'error').some((e) => /review queue exploded/.test(e.message))).toBe(true)
  })
})

describe('contradictions stay visible until the user resolves them (REQ-001)', () => {
  async function conflicting(h: Harness) {
    const productId = await newProduct(h)
    const a = await addClaim(h, productId, 'identity', 'The product is called Natal Mystic', { approve: true })
    const b = await addClaim(h, productId, 'identity', 'The product is called AstroWeb')
    const mod = passportsOf(h.core)
    const [contradiction] = mod.claims.addContradictions(productId, [{ claimIds: [a.id, b.id], description: 'The name differs between the site title and the metadata' }])
    return { productId, a, b, contradiction, mod }
  }

  it('links the conflicting claims and refuses approval while unresolved; neither version is picked', async () => {
    const h = makeHarness()
    const { productId, a, b, contradiction } = await conflicting(h)
    expect(contradiction).toMatchObject({ kind: 'contradiction', status: 'proposed', conflictsWith: [a.id, b.id] })
    const claims = await claimsOf(h, productId)
    expect(claims.find((c) => c.id === a.id)?.conflictsWith).toEqual([b.id])
    expect(claims.find((c) => c.id === b.id)?.conflictsWith).toEqual([a.id])
    expect(claims.find((c) => c.id === b.id)?.status).toBe('proposed')
    await expect(h.call('passport.approve', { productId })).rejects.toMatchObject({ code: 'unresolved_contradictions' })
    await expect(h.call('passport.claim.setStatus', { claimId: contradiction.id, status: 'approved' })).rejects.toMatchObject({ code: 'claim_not_usable' })
  })

  it('does not record the same conflict twice', async () => {
    const h = makeHarness()
    const { productId, a, b, mod } = await conflicting(h)
    expect(mod.claims.addContradictions(productId, [{ claimIds: [b.id, a.id], description: 'again' }])).toEqual([])
    expect((await claimsOf(h, productId)).filter((c) => c.kind === 'contradiction')).toHaveLength(1)
  })

  it('is resolved by rejecting it, which clears the links', async () => {
    const h = makeHarness()
    const { productId, a, b, contradiction } = await conflicting(h)
    await h.call('passport.claim.setStatus', { claimId: b.id, status: 'rejected' }) // the user picks a version explicitly
    await h.call('passport.claim.setStatus', { claimId: contradiction.id, status: 'rejected' })
    const claims = await claimsOf(h, productId)
    expect(claims.find((c) => c.id === a.id)?.conflictsWith).toEqual([])
    await expect(h.call('passport.approve', { productId })).resolves.toMatchObject({ status: 'approved' })
  })

  it('is resolved by editing it into a fact', async () => {
    const h = makeHarness()
    const { productId, contradiction } = await conflicting(h)
    const resolved = await h.call('passport.claim.save', {
      productId,
      claim: { id: contradiction.id, section: 'identity', text: 'The official name is Natal Mystic (AstroWeb is the old brand)', kind: 'fact' }
    })
    expect(resolved).toMatchObject({ kind: 'fact', conflictsWith: [] })
    expect(resolved.sources[0].ref).toBe('Entered by the user')
    await h.call('passport.claim.setStatus', { claimId: resolved.id, status: 'approved' })
    await expect(h.call('passport.approve', { productId })).resolves.toMatchObject({ status: 'approved' })
  })

  it('is resolved by removing it, or by removing one of the conflicting claims', async () => {
    const h = makeHarness()
    const first = await conflicting(h)
    await h.call('passport.claim.delete', { claimId: first.contradiction.id })
    expect((await claimsOf(h, first.productId)).find((c) => c.id === first.a.id)?.conflictsWith).toEqual([])
    await expect(h.call('passport.approve', { productId: first.productId })).resolves.toBeDefined()

    const second = await conflicting(h)
    await h.call('passport.claim.delete', { claimId: second.b.id })
    const claims = await claimsOf(h, second.productId)
    expect(claims.some((c) => c.kind === 'contradiction')).toBe(false) // nothing conflicts any more
    expect(claims.find((c) => c.id === second.a.id)?.conflictsWith).toEqual([])
  })
})
