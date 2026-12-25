import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { newId } from '../db/database'
import { makeTestCore } from '../testing/fakes'
import { addClaim, newProduct } from './passport-fixture'
import { makeFolder, makeHarness, ScriptedEngine } from './testkit'

describe('products and sources (REQ-001)', () => {
  it('creates a product from a website address alone or from a description alone', async () => {
    const h = makeHarness()
    const fromUrl = await h.call('products.create', { name: 'A', websiteUrl: 'example.com' })
    const fromText = await h.call('products.create', { name: 'B', description: 'A tool for astrologers' })
    expect(fromUrl.websiteUrl).toBe('https://example.com/')
    expect(fromText.description).toBe('A tool for astrologers')
    const urlSources = (await h.call('passport.get', { productId: fromUrl.id })).sources
    expect(urlSources.map((s) => [s.kind, s.ref])).toEqual([['url', 'https://example.com/']])
    const textSources = (await h.call('passport.get', { productId: fromText.id })).sources
    expect(textSources.map((s) => s.kind)).toEqual(['text'])
    expect((await h.call('products.list', undefined)).map((p) => p.name)).toEqual(['A', 'B'])
  })

  it('needs a name and at least one source, and refuses non-http addresses', async () => {
    const h = makeHarness()
    await expect(h.call('products.create', { name: '  ', description: 'x' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('products.create', { name: 'A' })).rejects.toMatchObject({ code: 'invalid_input' })
    for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.com']) {
      await expect(h.call('products.create', { name: 'A', websiteUrl: bad }), bad).rejects.toMatchObject({ code: 'invalid_input' })
    }
    expect(await h.call('products.list', undefined)).toEqual([])
  })

  it('updates the product and keeps the mirrored sources in step', async () => {
    const h = makeHarness()
    const product = await h.call('products.create', { name: 'A', websiteUrl: 'https://old.example/', description: 'old text' })
    const updated = await h.call('products.update', { id: product.id, name: 'Renamed', websiteUrl: 'https://new.example/', description: 'new text' })
    expect(updated).toMatchObject({ name: 'Renamed', websiteUrl: 'https://new.example/', description: 'new text' })
    const sources = (await h.call('passport.get', { productId: product.id })).sources
    expect(sources.map((s) => s.ref).sort()).toEqual(['https://new.example/', 'new text'])
    // The product cannot be left without any source of knowledge.
    await expect(h.call('products.update', { id: product.id, websiteUrl: null, description: null })).rejects.toMatchObject({ code: 'invalid_input' })
    expect((await h.call('passport.get', { productId: product.id })).sources).toHaveLength(2)
  })

  it('adds documents, images and code folders, and refuses secret files and unsafe folders', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const dir = makeFolder({ 'brief.md': '# Brief', 'logo.png': Buffer.from([1, 2, 3]), 'manual.pdf': 'pdf', '.env': 'TOKEN=abc12345', 'project/src/a.ts': 'a' })
    const doc = await h.call('sources.add', { productId, kind: 'document', ref: join(dir, 'brief.md') })
    const image = await h.call('sources.add', { productId, kind: 'image', ref: join(dir, 'logo.png') })
    const pdf = await h.call('sources.add', { productId, kind: 'document', ref: join(dir, 'manual.pdf') })
    const code = await h.call('sources.add', { productId, kind: 'code_folder', ref: join(dir, 'project'), scope: { include: ['src', './src/'], exclude: [] } })
    expect([doc.kind, image.kind, pdf.kind, code.kind]).toEqual(['document', 'image', 'document', 'code_folder'])
    expect(code.scope).toEqual({ include: ['src'], exclude: [] })
    await expect(h.call('sources.add', { productId, kind: 'document', ref: join(dir, '.env') })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.add', { productId, kind: 'document', ref: 'relative/file.md' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.add', { productId, kind: 'image', ref: join(dir, 'manual.pdf') })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.add', { productId, kind: 'code_folder', ref: '/' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.add', { productId, kind: 'code_folder', ref: dir, scope: { include: ['../x'], exclude: [] } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.add', { productId, kind: 'document', ref: join(dir, 'brief.md') })).rejects.toMatchObject({ code: 'conflict' })
    await h.call('sources.remove', { id: image.id })
    expect((await h.call('passport.get', { productId })).sources.map((s) => s.kind)).not.toContain('image')
  })

  it('corrects a source in place: same id and date, the same checks as adding, and the statements keep citing it (BUG-034)', async () => {
    const h = makeHarness()
    // A product with its own website and description, so the sources added below are not mirrors of them.
    const productId = (await h.call('products.create', { name: 'Natal Mystic', websiteUrl: 'https://natal.example/', description: 'Natal chart calculator' })).id
    const notes = await h.call('sources.add', { productId, kind: 'text', ref: 'Frist reading is free', label: 'Notes' })
    const site = await h.call('sources.add', { productId, kind: 'url', ref: 'https://docs.example/' })
    const claim = await h.call('passport.claim.save', { productId, claim: { section: 'terms', text: 'The first reading is free', kind: 'fact', sources: [{ sourceId: notes.id, ref: notes.ref, verifiedAt: notes.addedAt }] } })

    const fixed = await h.call('sources.update', { id: notes.id, ref: '  First reading is free  ', label: 'Notes' })
    expect(fixed).toMatchObject({ id: notes.id, kind: 'text', ref: 'First reading is free', label: 'Notes', addedAt: notes.addedAt })
    const moved = await h.call('sources.update', { id: site.id, ref: 'docs.example/help' })
    expect(moved).toMatchObject({ id: site.id, ref: 'https://docs.example/help', addedAt: site.addedAt })
    const view = await h.call('passport.get', { productId })
    expect(view.sources.map((x) => x.id).slice(-2)).toEqual([notes.id, site.id])
    expect(view.claims.find((c) => c.id === claim.id)?.sources[0]?.sourceId).toBe(notes.id)

    // The same checks as adding: an empty or unsafe source, a copy of another one, a source that is gone.
    await expect(h.call('sources.update', { id: notes.id, ref: '   ' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.update', { id: site.id, ref: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('sources.update', { id: notes.id, ref: 'Natal chart calculator' })).rejects.toMatchObject({ code: 'conflict' })
    await expect(h.call('sources.update', { id: 'missing', ref: 'x' })).rejects.toMatchObject({ code: 'not_found' })
    // The website and the description are mirrored from the product details and change only there.
    for (const [ref, next] of [['Natal chart calculator', 'Another text'], ['https://natal.example/', 'https://other.example/']]) {
      const mirror = view.sources.find((x) => x.ref === ref)!
      await expect(h.call('sources.update', { id: mirror.id, ref: next }), ref).rejects.toMatchObject({ code: 'invalid_state' })
      expect((await h.call('passport.get', { productId })).sources.find((x) => x.id === mirror.id)?.ref).toBe(ref)
    }
  })

  it('corrects a named text that became the description and keeps the description in step with it (BUG-034)', async () => {
    const h = makeHarness()
    // A product with a website only: the first text added becomes its description too, under the name the owner gave it.
    const product = await h.call('products.create', { name: 'Natal Mystic', websiteUrl: 'https://natal.example/' })
    const notes = await h.call('sources.add', { productId: product.id, kind: 'text', ref: 'Frist reading is free', label: 'Notes' })
    expect((await h.call('products.list', undefined))[0].description).toBe('Frist reading is free')

    const fixed = await h.call('sources.update', { id: notes.id, ref: 'First reading is free', label: 'Notes' })
    expect(fixed).toMatchObject({ id: notes.id, ref: 'First reading is free', label: 'Notes', addedAt: notes.addedAt })
    expect((await h.call('products.list', undefined))[0].description).toBe('First reading is free')
  })

  it('makes a new automatic name for a new address, and keeps a name the owner chose (BUG-034)', async () => {
    const h = makeHarness()
    const productId = (await h.call('products.create', { name: 'Natal Mystic', websiteUrl: 'https://natal.example/', description: 'Natal chart calculator' })).id
    const docs = await h.call('sources.add', { productId, kind: 'url', ref: 'https://docs.example/' })
    expect(docs.label).toBe('docs.example')
    // "Edit" sends back the name it showed; the app's own name follows the address.
    const moved = await h.call('sources.update', { id: docs.id, ref: 'https://help.other.org/start', label: 'docs.example' })
    expect(moved).toMatchObject({ ref: 'https://help.other.org/start', label: 'help.other.org' })
    const named = await h.call('sources.update', { id: docs.id, ref: 'https://help.other.org/start', label: 'Help centre' })
    const movedAgain = await h.call('sources.update', { id: docs.id, ref: 'https://docs.example/', label: 'Help centre' })
    expect([named.label, movedAgain.label]).toEqual(['Help centre', 'Help centre'])
  })

  it('keeps or replaces the scope of a code folder when it is corrected (BUG-034)', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const dir = makeFolder({ 'project/src/a.ts': 'export const a = 1', 'project/docs/b.md': '# b', 'other/c.ts': 'x' })
    const code = await h.call('sources.add', { productId, kind: 'code_folder', ref: join(dir, 'project'), scope: { include: ['src'], exclude: [] } })
    const kept = await h.call('sources.update', { id: code.id, ref: join(dir, 'project'), label: 'App' })
    expect(kept).toMatchObject({ label: 'App', scope: { include: ['src'], exclude: [] } })
    const cleared = await h.call('sources.update', { id: code.id, ref: join(dir, 'other'), label: 'App', scope: null })
    // No scope means the whole folder, stored as empty lists, the same as when a folder is added without one.
    expect(cleared).toMatchObject({ ref: join(dir, 'other'), scope: { include: [], exclude: [] }, addedAt: code.addedAt })
  })

  it('previews what the AI would see for each kind of source, before anything is analyzed', async () => {
    const h = makeHarness()
    const dir = makeFolder({ 'brief.md': '# Brief', 'logo.png': Buffer.from([1]), 'app/src/a.ts': 'a', 'app/node_modules/x/i.js': 'x', 'app/.env': 'K=1' })
    const doc = await h.call('sources.preview', { kind: 'document', ref: join(dir, 'brief.md') })
    expect(doc.included).toEqual([join(dir, 'brief.md')])
    const image = await h.call('sources.preview', { kind: 'image', ref: join(dir, 'logo.png') })
    expect(image.included).toEqual([])
    expect(image.excluded[0].reason).toMatch(/material only/)
    const code = await h.call('sources.preview', { kind: 'code_folder', ref: join(dir, 'app') })
    expect(code.included).toEqual(['src/a.ts'])
    expect(code.excluded.map((e) => e.path).sort()).toEqual(['.env', 'node_modules/'])
    const url = await h.call('sources.preview', { kind: 'url', ref: 'example.com' })
    expect(url.included).toEqual(['https://example.com/'])
    await expect(h.call('sources.preview', { kind: 'url', ref: 'ftp://example.com' })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('retains several promotion goals and shows them again (REQ-006, DEC-012)', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    expect((await h.call('products.list', undefined))[0].goals).toEqual([])

    const first = await h.call('products.saveGoal', { id: productId, goal: { targetAction: 'Create the first natal chart', successMetrics: ['Charts created', '  ', 'Return visits'], notes: 'Start with Reddit' } })
    expect(first.goals).toHaveLength(1)
    expect(first.goals[0]).toMatchObject({ targetAction: 'Create the first natal chart', successMetrics: ['Charts created', 'Return visits'], notes: 'Start with Reddit' })
    const second = await h.call('products.saveGoal', { id: productId, goal: { targetAction: 'Join the newsletter', successMetrics: [], notes: '' } })
    expect(second.goals.map((g) => g.targetAction)).toEqual(['Create the first natal chart', 'Join the newsletter'])
    expect(new Set(second.goals.map((g) => g.id)).size).toBe(2)

    expect((await h.call('products.list', undefined))[0].goals).toEqual(second.goals)
    expect((await h.call('passport.get', { productId })).product.goals).toEqual(second.goals)
  })

  it('edits a goal in place, removes one, and rejects an empty target action or an unknown goal', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    await h.call('products.saveGoal', { id: productId, goal: { targetAction: 'Create a chart', successMetrics: [], notes: '' } })
    const two = await h.call('products.saveGoal', { id: productId, goal: { targetAction: 'Join the waitlist', successMetrics: [], notes: '' } })
    const [a, b] = two.goals

    const edited = await h.call('products.saveGoal', { id: productId, goal: { id: a.id, targetAction: 'Create a chart and share it', successMetrics: ['shares'], notes: 'week 1' } })
    expect(edited.goals.map((g) => g.id)).toEqual([a.id, b.id])
    expect(edited.goals[0]).toMatchObject({ targetAction: 'Create a chart and share it', successMetrics: ['shares'], notes: 'week 1' })

    await expect(h.call('products.saveGoal', { id: productId, goal: { targetAction: '   ', successMetrics: [], notes: '' } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('products.saveGoal', { id: productId, goal: { id: 'missing', targetAction: 'x', successMetrics: [], notes: '' } })).rejects.toMatchObject({ code: 'not_found' })
    await expect(h.call('products.removeGoal', { id: productId, goalId: 'missing' })).rejects.toMatchObject({ code: 'not_found' })

    const left = await h.call('products.removeGoal', { id: productId, goalId: a.id })
    expect(left.goals.map((g) => g.id)).toEqual([b.id])
    expect((await h.call('products.removeGoal', { id: productId, goalId: b.id })).goals).toEqual([])
  })

  it('writes a log entry when a goal is added, changed or removed, without the goal text (BUG-066)', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const entries = () => h.core.log.list(50).filter((e) => e.source === 'passports' && /^Goal /.test(e.message)).map((e) => e.message).reverse()

    const added = await h.call('products.saveGoal', { id: productId, goal: { targetAction: 'Create the first natal chart', successMetrics: [], notes: 'Start with Reddit' } })
    expect(entries()).toEqual(['Goal added for Natal Mystic'])

    await h.call('products.saveGoal', { id: productId, goal: { id: added.goals[0].id, targetAction: 'Create two charts', successMetrics: [], notes: '' } })
    expect(entries()).toEqual(['Goal added for Natal Mystic', 'Goal changed for Natal Mystic'])

    await h.call('products.removeGoal', { id: productId, goalId: added.goals[0].id })
    expect(entries()).toEqual(['Goal added for Natal Mystic', 'Goal changed for Natal Mystic', 'Goal removed for Natal Mystic'])
    // The log says that the goal changed, not what it says.
    expect(h.core.log.list(50).some((e) => /natal chart|two charts|Reddit/.test(e.message))).toBe(false)
  })

  it('logs nothing for a goal that was refused (BUG-066)', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    await expect(h.call('products.saveGoal', { id: productId, goal: { targetAction: '   ', successMetrics: [], notes: '' } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(h.call('products.saveGoal', { id: productId, goal: { id: 'missing', targetAction: 'x', successMetrics: [], notes: '' } })).rejects.toMatchObject({ code: 'not_found' })
    await expect(h.call('products.removeGoal', { id: productId, goalId: 'missing' })).rejects.toMatchObject({ code: 'not_found' })
    expect(h.core.log.list(50).some((e) => /^Goal /.test(e.message))).toBe(false)
  })

  it('limits the number of goals of one product', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    for (let i = 1; i <= 20; i += 1) await h.call('products.saveGoal', { id: productId, goal: { targetAction: `Goal ${i}`, successMetrics: [], notes: '' } })
    await expect(h.call('products.saveGoal', { id: productId, goal: { targetAction: 'One too many', successMetrics: [], notes: '' } })).rejects.toMatchObject({ code: 'conflict' })
    const all = (await h.call('products.list', undefined))[0].goals
    expect(all).toHaveLength(20)
    // An existing goal can still be edited at the limit.
    expect((await h.call('products.saveGoal', { id: productId, goal: { id: all[0].id, targetAction: 'Renamed', successMetrics: [], notes: '' } })).goals[0].targetAction).toBe('Renamed')
  })
})

describe('manual entry without an AI engine (REQ-006)', () => {
  it('lets the user build and approve a passport by hand, and leaves all data intact when AI is requested', async () => {
    const h = makeHarness()
    h.engine.installed = false
    const productId = await newProduct(h)
    const name = await addClaim(h, productId, 'identity', 'The product is called Natal Mystic', { approve: true })
    await addClaim(h, productId, 'offer', 'Calculates a natal chart from birth data', { approve: true })
    const before = await h.call('passport.get', { productId })

    await expect(h.call('analysis.start', { productId })).rejects.toMatchObject({ code: 'engine_unavailable' })

    h.core.settings.updateApp({ engineId: null })
    await expect(h.call('analysis.start', { productId })).rejects.toMatchObject({ code: 'engine_unavailable' })
    const after = await h.call('passport.get', { productId })
    expect(after.claims).toEqual(before.claims)
    expect(after.product.analysisStatus).toBe('idle')
    expect(h.engine.calls).toEqual([])

    const version = await h.call('passport.approve', { productId })
    expect(version).toMatchObject({ version: 1, status: 'approved' })
    expect(h.core.services.knowledge?.approvedClaims(productId).map((c) => c.id)).toContain(name.id)
  })
})

describe('products with history and persistence', () => {
  it('deletes a product with its sources, versions and claims', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    await addClaim(h, productId, 'offer', 'x', { approve: true })
    await h.call('passport.approve', { productId })
    await h.call('products.delete', { id: productId })
    expect(await h.call('products.list', undefined)).toEqual([])
    const left = h.core.db.prepare('SELECT (SELECT COUNT(*) FROM claims) AS c, (SELECT COUNT(*) FROM passport_versions) AS v, (SELECT COUNT(*) FROM product_sources) AS s').get()
    expect(left).toEqual({ c: 0, v: 0, s: 0 })
    await expect(h.call('passport.get', { productId })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('refuses to delete a product that has channels or publication history', async () => {
    const h = makeHarness()
    const productId = await newProduct(h)
    const now = new Date().toISOString()
    const accountId = newId()
    const channelId = newId()
    h.core.db.prepare("INSERT INTO accounts (id, platform, label, partition, created_at) VALUES (?, 'reddit', 'a', 'p', ?)").run(accountId, now)
    h.core.db
      .prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, settings_json, created_at) VALUES (?, ?, ?, 'reddit', 'reddit', 'r/x', 'u', '{}', ?)")
      .run(channelId, productId, accountId, now)
    await expect(h.call('products.delete', { id: productId })).rejects.toMatchObject({ code: 'conflict', message: expect.stringContaining('still has 1 connected channel. Remove it first.') })
    // A second channel is counted and the sentence is plural, never "channel(s)" (BUG-046).
    h.core.db
      .prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, settings_json, created_at) VALUES (?, ?, ?, 'reddit', 'reddit', 'r/y', 'u2', '{}', ?)")
      .run(newId(), productId, accountId, now)
    const refusal = await h.call('products.delete', { id: productId }).catch((e: Error) => e.message)
    expect(refusal).toContain('still has 2 connected channels. Remove them first.')
    expect(refusal).not.toContain('(s)')
    expect(await h.call('products.list', undefined)).toHaveLength(1)
  })

  it('keeps products, sources, claims, versions and goal across a restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ppd-restart-'))
    const dbPath = join(dir, 'app.sqlite')
    writeFileSync(join(dir, 'note.txt'), 'x')
    const first = makeTestCore({ dbPath })
    const call1 = first.core.router.call.bind(first.core.router)
    const product = await call1('products.create', { name: 'Natal Mystic', description: 'Natal charts' })
    await call1('products.saveGoal', { id: product.id, goal: { targetAction: 'Create a chart', successMetrics: ['charts'], notes: '' } })
    const claim = await call1('passport.claim.save', { productId: product.id, claim: { section: 'offer', text: 'Calculates a natal chart' } })
    await call1('passport.claim.setStatus', { claimId: claim.id, status: 'approved' })
    await call1('passport.approve', { productId: product.id })
    const viewBefore = await call1('passport.get', { productId: product.id })
    await first.core.shutdown()

    const second = makeTestCore({ dbPath })
    const viewAfter = await second.core.router.call('passport.get', { productId: product.id })
    expect(viewAfter).toEqual(viewBefore)
    expect(viewAfter.product.goals.map((g) => g.targetAction)).toEqual(['Create a chart'])
    expect(second.core.services.knowledge?.approvedClaims(product.id).map((c) => c.text)).toEqual(['Calculates a natal chart'])
    await second.core.shutdown()
  })

  it('ignores engine problems entirely: manual data does not need the engine', async () => {
    const h = makeHarness([new ScriptedEngine('claude')])
    h.engine.installed = false
    const productId = await newProduct(h)
    await addClaim(h, productId, 'offer', 'Calculates a natal chart', { approve: true })
    expect((await h.call('passport.approve', { productId })).status).toBe('approved')
  })
})
