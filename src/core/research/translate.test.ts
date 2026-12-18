import { expect, it } from 'vitest'
import { closeWorld, makeWorld } from '../pipeline/test-fixture'

it('translates only minimized evidence into the application language without changing its stored record', async () => {
  const world = makeWorld()
  try {
    const { core, engine } = world
    const study = await core.router.call('research.create', { productId: world.product.id, question: 'What did families buy?' })
    const ref = { productId: study.productId, studyId: study.id }
    const [evidenceId] = core.services.researchEvidence!.intake(ref, [{
      origin: 'owner_link', url: 'https://forum.test/t/party', summary: 'A family paid for cleanup.', relevance: 'A payment',
      difficulty: 'Cleanup', situation: '', action: '', outcome: '', spending: ''
    }]).added
    const evidenceRef = { ...ref, evidenceId }
    const before = await core.router.call('research.evidence', ref)
    await core.router.call('app.settings.update', { language: 'ru' })
    engine.on('research.evidence.translate', () => JSON.stringify({
      summary: 'Семья заплатила за уборку. My son Liam.', relevance: 'Оплата Liam', difficulty: 'Уборка, phone 305-555-1234',
      situation: 'A made-up detail', action: '', outcome: '', spending: ''
    }))
    const translated = await core.router.call('research.evidence.translate', evidenceRef)
    expect(engine.calls.at(-1)).toMatchObject({ subject: study.id, prompt: expect.stringContaining('into Russian') })
    expect(translated).toMatchObject({ situation: '', summary: expect.stringContaining('Семья заплатила'), relevance: 'Оплата [name]' })
    expect(JSON.stringify(translated)).not.toMatch(/Liam|305-555-1234/)
    expect(await core.router.call('research.evidence', ref)).toEqual(before)
    const other = world.addProduct()
    await expect(core.router.call('research.evidence.translate', { ...evidenceRef, productId: other.id })).rejects.toMatchObject({ code: 'not_found' })
    // The engine chosen in Settings does the work; with none chosen the translation says so.
    core.settings.updateApp({ engineId: null })
    await expect(core.router.call('research.evidence.translate', evidenceRef)).rejects.toThrow(/No AI engine is selected/)
  } finally {
    await closeWorld(world)
  }
})
