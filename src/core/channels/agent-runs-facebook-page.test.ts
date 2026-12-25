// The AI agent on an account: creating and filling a Facebook Page in the browser.

import { describe, expect, it } from 'vitest'
import { UniversalConnector } from '../../connectors/universal/connector'
import { makeReadyWorld } from './test-helpers'

describe('creating a Facebook Page through a signed-in personal Facebook browser (0.110.0)', () => {
  it('refuses non-facebook or unsigned-in accounts, and runs create_page using brand details from the Business profile without overwriting the new Page tab', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    // Non-facebook account is refused cleanly.
    expect(await w.call('agent.canStart', { accountId: w.account.id, kind: 'create_page' })).toMatchObject({ ready: false, reason: expect.stringContaining('personal Facebook browser account') })

    // Create a personal Facebook browser account (not signed in yet) + a Business profile with brand info + a Facebook Page API account.
    const fbPersonal = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Boris On Facebook', access: 'browser', kind: 'profile' })
    const biz = await w.call('profiles.create', { kind: 'business', label: 'Natal Mystic', productId: w.productId, platforms: ['facebook'] })
    await w.call('profiles.save', {
      id: biz.id,
      kind: 'business',
      profile: {
        firstName: '',
        lastName: '',
        displayName: 'Natal Mystic',
        username: 'natalmystic.official',
        birthDate: '',
        gender: 'other',
        place: 'Austin, TX',
        about: 'Clear natal chart readings and practical sky guides.',
        website: 'https://natal.example',
        pictureIdea: 'Golden crescent emblem'
      }
    })
    const fbPage = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Natal Mystic · Facebook', profileId: biz.id, access: 'browser' })

    // Unsigned-in personal Facebook is refused.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })).toMatchObject({ ready: false, reason: expect.stringContaining('not signed in') })

    // Mark personal Facebook as signed in -> ready!
    w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'Boris Velnarov' WHERE id = ?").run(fbPersonal.id)
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })).toEqual({ ready: true, reason: null })

    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Created Facebook Page Natal Mystic at https://www.facebook.com/natalmystic' })
      return 'Page created.'
    })

    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: fbPage.id })
    let run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({
      kind: 'create_page',
      status: 'done',
      summary: 'Created Facebook Page Natal Mystic at https://www.facebook.com/natalmystic'
    })
    const prompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(prompt).toContain('https://www.facebook.com/pages/create')
    expect(prompt).toContain('Page name to enter: Natal Mystic')
    expect(prompt).toContain('Clear natal chart readings and practical sky guides.')
    expect(prompt).toContain('Website: https://natal.example')
  })

  it('creates and fills a Personal Founder Facebook Page (Entrepreneur / Public Figure) with avatar and cover files', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    const fbPersonal = await w.call('accounts.create', { productId: w.productId, platform: 'facebook', label: 'Personal Facebook', access: 'browser', kind: 'profile' })
    w.core.db.prepare("UPDATE accounts SET status = 'ready', identity = 'Boris Tsekinovsky' WHERE id = ?").run(fbPersonal.id)

    const founder = await w.call('profiles.create', {
      kind: 'personal',
      label: 'Boris Tsekinovsky',
      productId: w.productId,
      platforms: ['facebook'],
      purpose: 'Co-founder public page for Vivaa'
    })
    await w.call('profiles.save', {
      id: founder.id,
      kind: 'personal',
      profile: {
        firstName: 'Boris',
        lastName: 'Tsekinovsky',
        displayName: 'Boris Tsekinovsky',
        username: 'boris.vivaa',
        birthDate: '1984-05-10',
        gender: 'male',
        place: 'Chicago, USA',
        about: 'Co-founder of Vivaa. Sharing how we build it and what we learn from users.',
        website: 'https://vivaa.example',
        pictureIdea: 'Natural founder portrait',
        coverIdea: 'Warm calm desk workspace at sunrise'
      }
    })
    const founderFbPage = await w.call('accounts.create', {
      productId: w.productId,
      platform: 'facebook',
      label: 'Boris Tsekinovsky · Facebook',
      profileId: founder.id,
      access: 'browser',
      kind: 'page'
    })

    // 1. create_page on a Personal profile uses founder displayName + Entrepreneur/Public Figure guidance.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: founderFbPage.id })).toEqual({ ready: true, reason: null })
    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Created founder Page Boris Tsekinovsky' })
      return 'done'
    })
    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'create_page', sourceAccountId: founderFbPage.id })
    let run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({ kind: 'create_page', status: 'done' })
    const createPrompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(createPrompt).toContain('Page name to enter: Boris Tsekinovsky')
    expect(createPrompt).toContain('Entrepreneur')
    expect(createPrompt).toContain('Public Figure')

    // 2. fill_page opens the Pages list (or connected Page URL) and updates bio, website and media.
    expect(await w.call('agent.canStart', { accountId: fbPersonal.id, kind: 'fill_page', sourceAccountId: founderFbPage.id })).toEqual({ ready: true, reason: null })
    w.t.engine.on('agent.fill_page', async () => {
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Updated Page bio, avatar and cover' })
      return 'done'
    })
    await w.call('agent.start', { accountId: fbPersonal.id, kind: 'fill_page', sourceAccountId: founderFbPage.id })
    run = await w.call('agent.state', { accountId: fbPersonal.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: fbPersonal.id })
    }
    expect(run).toMatchObject({ kind: 'fill_page', status: 'done', summary: 'Updated Page bio, avatar and cover' })
    const fillPrompt = w.t.engine.calls.find((c) => c.label === 'agent.fill_page')?.prompt ?? ''
    expect(fillPrompt).toContain('https://www.facebook.com/pages/?category=your_pages')
    expect(fillPrompt).toContain('Boris Tsekinovsky')
    expect(fillPrompt).toContain('Co-founder of Vivaa. Sharing how we build it and what we learn from users.')
    expect(fillPrompt).toContain('Signed-in Facebook')
    expect(fillPrompt).toContain('never edit a different Page')
  })

  it('runs create_page and fill_page directly in an API Facebook account’s own companion browser with strict identity verification', async () => {
    const w = await makeReadyWorld({ extra: [new UniversalConnector() as never] })
    const founder = await w.call('profiles.create', {
      kind: 'personal',
      label: 'Boris CoFounder',
      productId: w.productId,
      platforms: ['facebook'],
      purpose: 'Co-founder of Vivaa'
    })
    await w.call('profiles.save', {
      id: founder.id,
      kind: 'personal',
      profile: {
        firstName: 'Boris',
        lastName: 'Marenko',
        displayName: 'Boris Marenko',
        username: 'boris.marenko',
        birthDate: '1978-03-15',
        gender: 'male',
        place: 'Miami, FL',
        about: 'Co-founder and developer of Vivaa.',
        website: 'https://vivaa.ai/',
        pictureIdea: 'Founder headshot'
      }
    })
    const personalApiFb = await w.call('accounts.create', {
      productId: w.productId,
      platform: 'facebook',
      label: 'Personal Boris',
      profileId: founder.id,
      email: 't.boris@gmail.com',
      access: 'browser'
    })
    // Simulate a Facebook API account (e.g. before or after saving a Page token) using Chrome as its companion browser.
    w.core.db.prepare("UPDATE accounts SET access = 'api', browser = 'chrome', status = 'login_required' WHERE id = ?").run(personalApiFb.id)

    expect(await w.call('agent.canStart', { accountId: personalApiFb.id, kind: 'create_page', sourceAccountId: personalApiFb.id })).toEqual({ ready: true, reason: null })
    expect(await w.call('agent.canStart', { accountId: personalApiFb.id, kind: 'fill_page', sourceAccountId: personalApiFb.id })).toEqual({ ready: true, reason: null })

    w.t.engine.on('agent.create_page', async () => {
      await w.t.bridge.host.call('note_value', { label: 'Signed-in Facebook', value: 'Boris Marenko' })
      await w.t.bridge.host.call('report_result', { status: 'done', reason: 'Verified signed-in account and created Boris Marenko Page' })
      return 'done'
    })
    await w.call('agent.start', { accountId: personalApiFb.id, kind: 'create_page', sourceAccountId: personalApiFb.id })
    let run = await w.call('agent.state', { accountId: personalApiFb.id })
    for (let i = 0; i < 60 && run?.status === 'running'; i += 1) {
      await new Promise((r) => setTimeout(r, 10))
      run = await w.call('agent.state', { accountId: personalApiFb.id })
    }
    expect(run).toMatchObject({ kind: 'create_page', status: 'done' })
    expect(run?.typed).toContainEqual({ label: 'Signed-in Facebook', value: 'Boris Marenko' })
    const prompt = w.t.engine.calls.find((c) => c.label === 'agent.create_page')?.prompt ?? ''
    expect(prompt).toContain('Personal Boris')
    expect(prompt).toContain('Google Chrome')
    expect(prompt).toContain('t.boris@gmail.com')
    expect(prompt).toContain('Signed-in Facebook')
    expect(prompt).toContain('STOP immediately without creating anything')
  })
})
