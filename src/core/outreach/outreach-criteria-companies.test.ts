// What the requirements promise about a campaign before any letter is sent (REQ-026 to REQ-028): the offer, the companies, and the name, the site and
// the brand. Every case states the promise in all its parts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_SITE_BRIEF, OPTION_FIELDS, siteBriefFrom, type Brand, type CampaignView } from '../../shared/outreach'
import { call, clock, connect, mail, ME, ref, run, sent, t, view, workWith, HOUR, DAY, save } from './outreach-fixture'
import { add, dns, EIGHT, finds, letter, link, make, pages, person, startCampaign, writes } from './outreach-criteria-fixture'

beforeEach(startCampaign)
afterEach(async () => { await t.core.shutdown().catch(() => undefined) })

describe('the offer (REQ-026)', () => {
  const THREE = ['A change to an existing site', 'An integration', 'A prototype for a presentation']
  it('compares ten things of each option and leaves empty what is not known, with why (1)', async () => {
    t.engine.on('outreach.options', () => JSON.stringify({ options: [{ name: THREE[2], values: { ...Object.fromEntries(OPTION_FIELDS.map((f) => [f, `known ${f}`])), costs: null, repeat: 'unknown' }, gaps: 'No source names a price', arguments: 'a', against: 'b', returnWhen: 'c' }] }))
    const { values, gaps } = (await run('outreach.options')).options[0]!
    expect(Object.keys(values)).toEqual(['customer', 'trigger', 'frequency', 'alternative', 'costs', 'handover', 'access', 'manualTime', 'risk', 'repeat'])
    expect(values).toMatchObject({ customer: 'known customer', costs: '', repeat: '', risk: 'known risk' })
    expect(gaps).toBe('No source names a price')
    expect(t.engine.calls.at(-1)!.prompt).toContain('Fill a field only from the evidence or the product')
  })

  it('keeps three options apart with their objections, the way back and why one was chosen (2)', async () => {
    t.engine.on('outreach.options', () => JSON.stringify({ options: THREE.map((name, i) => ({ name, values: { access: i === 0 ? 'Their site' : i === 1 ? 'Their systems' : 'Nothing of theirs' }, gaps: '', arguments: 'for', against: `against ${i}`, returnWhen: `when ${i}` })) }))
    let v = await run('outreach.options')
    expect(v.options.map((o) => [o.name, o.values.access, o.against, o.returnWhen])).toEqual([[THREE[0], 'Their site', 'against 0', 'when 0'], [THREE[1], 'Their systems', 'against 1', 'when 1'], [THREE[2], 'Nothing of theirs', 'against 2', 'when 2']])
    await expect(call('outreach.choose', { id: v.options[2]!.id, reason: ' ' })).rejects.toMatchObject({ code: 'invalid_input' })
    await call('outreach.choose', { id: v.options[2]!.id, reason: 'It asks for no access' })
    // Comparing again keeps the choice and its reason, and does not make a second option of it.
    v = await run('outreach.options')
    expect(v.options.map((o) => o.name).sort()).toEqual([...THREE].sort())
    expect(v.options.filter((o) => o.chosen)).toMatchObject([{ name: THREE[2], reason: 'It asks for no access' }])
  })

  it('sets the event, the count, the window and three actions before contact, and tells five events apart (4)', async () => {
    const v: CampaignView = await call('outreach.criterion', { input: { event: 'task_and_meeting', threshold: 1, windowDays: 14, success: 'Write to the reserve', weak: 'Change the text', insufficient: 'Read the mail again' } })
    expect(v.campaign.criterion).toMatchObject({ event: 'task_and_meeting', threshold: 1, windowDays: 14, success: 'Write to the reserve', weak: 'Change the text', insufficient: 'Read the mail again', afterSending: false, setAt: clock.now().toISOString() })
    const letterOne = sent('ann@alpha.test')
    await connect()
    const company = (await link(['alpha.test'])).companies[0]!.id
    clock.set('2027-01-02T12:00:00.000Z')
    mail.reply(letterOne, 'Sounds interesting.')
    let w = await run('outreach.check')
    const stages = (): number[] => w.numbers.funnel.slice(1, 5).map((r) => r.companies.length)
    expect(stages()).toEqual([1, 0, 0, 0])
    w = await save('trial', company, { action: 'Change two values', meetingAt: '2027-01-02', confirmed: true })
    expect(stages()).toEqual([1, 1, 0, 0])
    w = await save('step', company, { kind: 'shown', at: '2027-01-02', source: 'A call' })
    expect(stages()).toEqual([1, 1, 1, 0])
    w = await save('order', company, { title: 'Work', payer: 'Alpha', kind: 'paid', at: '2027-01-02' })
    expect(stages()).toEqual([1, 1, 1, 0])
    w = await save('payment', null, { orderId: w.orders[0]!.id, amount: 100, at: '2027-01-02' })
    expect(stages()).toEqual([1, 1, 1, 1])
    expect(w.numbers.funnel[5]!.companies).toEqual([])
  })

  it('makes a new version of changed terms, leaves a letter with its own, and gives the writer no internal or other option’s terms (7)', async () => {
    await save('option', null, { name: 'An integration', values: { costs: 'The multiplier is 7.5', risk: 'KEEPOUT risk' } })
    await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting', test: 'One function, free', internal: 'Our floor is $6 and the trial balance is $13' } })
    const { id } = await letter()
    await run('outreach.drafts.save', { letterIds: [id] })
    mail.sendDraft(mail.drafts()[0]!)
    await link(['alpha.test'])
    const old = (await view()).sends[0]!.offerVersion
    const prompt = t.engine.calls.filter((c) => c.label === 'outreach.letters').map((c) => c.prompt).join('\n')
    expect(prompt).toContain('One function, free')
    expect(prompt).not.toMatch(/7\.5|KEEPOUT|\$6|\$13/)
    let v: CampaignView = await call('outreach.offer', { input: { paid: 'Later $300 per function' } })
    expect(v.offers.map((o) => [o.version, o.paid])).toEqual([[1, ''], [2, 'Later $300 per function']])
    expect(v.offers[1]!.test).toBe('One function, free')
    expect([v.sends[0]!.offerVersion, old]).toEqual([1, 1])
    v = await call('outreach.offer', { input: { paid: 'Later $300 per function' } })
    expect(v.offers).toHaveLength(2)
  })
})

describe('companies (REQ-027)', () => {
  const found = (companies: object[]): void => void t.engine.on('outreach.companies', () => JSON.stringify({ companies }))
  it('looks for the profile and role the owner set, takes a contact only from the company’s own page, and adds one by hand (1)', async () => {
    await call('outreach.update', { input: { companyType: 'Web agencies', buyerRole: 'Owner', geography: 'Texas' } })
    found([{ name: 'Alpha Studio', domain: 'https://www.alpha.test/', signal: 'A selector', signalUrl: 'https://alpha.test/work', contacts: [
      { name: 'Ann Bee', role: 'Owner', email: 'ann@alpha.test', kind: 'personal', source: 'https://alpha.test/team' }, { name: 'web_wizard', role: '', email: 'wizard@mail.test', kind: 'personal', source: 'https://forum.test/u/web_wizard' }, { name: 'No Address', role: 'CTO', email: '', kind: 'personal', source: 'https://alpha.test/team' }
    ] }])
    let v = await run('outreach.companies.find')
    const { prompt } = t.engine.calls.at(-1)!
    for (const words of ['Web agencies', 'Owner', 'Texas', 'own pages of services, cases, team', 'never take a nickname of a forum', 'Never build an address from a pattern', 'a gender']) expect(prompt).toContain(words)
    expect(v.companies).toMatchObject([{ name: 'Alpha Studio', domain: 'alpha.test', group: 'proposed', contacts: [{ name: 'Ann Bee', email: 'ann@alpha.test', confirmedAt: null }] }])
    await add({ name: 'By hand', domain: 'hand.test' })
    // A story about an agency makes no company and no contact of its author.
    await save('query', null, { query: 'q' })
    finds({ url: 'https://forum.test/a', authorRole: 'agency owner', about: 'Some Agency', summary: 'Write to me at owner@some.test about it.' })
    v = await run('outreach.search')
    expect(v.companies.map((c) => c.name)).toEqual(['Alpha Studio', 'By hand'])
    expect(v.findings[0]!.summary).not.toContain('@')
    expect(t.engine.calls.at(-1)!.prompt).toContain('No nicknames, personal names, contacts')
  })

  it('has every part of a card, the source of the address apart from the source of the reason, until the cleanup (2)', async () => {
    const input = { name: 'Alpha Studio', domain: 'www.alpha.test', otherDomains: ['alphalabs.test'], segment: 'Web', signal: 'A selector', signalUrl: 'https://alpha.test/work', feature: 'Change two values', why: 'They pitch', risk: 'Their own team', unknown: 'The budget' }
    const id = await add(input)
    let v = await person(id, 'ann@alpha.test', { name: 'Ann Bee', role: 'Owner', source: 'https://alphalabs.test/contact' })
    v = await call('outreach.contact', { companyId: id, contactId: v.companies[0]!.contactId, action: 'confirm' })
    expect(v.companies[0]).toMatchObject({ ...input, domain: 'alpha.test', sources: ['https://alpha.test/work'], contacts: [{ name: 'Ann Bee', role: 'Owner', email: 'ann@alpha.test', source: 'https://alphalabs.test/contact', confirmedAt: clock.now().toISOString() }] })
    await call('outreach.close')
    clock.advance(90 * DAY - HOUR)
    expect((await view()).companies[0]!.contacts[0]!.email).toBe('ann@alpha.test')
    clock.advance(2 * HOUR)
    expect((await view()).companies).toEqual([])
  })

  it('addresses a team when nobody is known, guesses nothing, and lets no unchecked address into a draft (3)', async () => {
    writes()
    await connect()
    await call('outreach.offer', { input: { promise: 'A prototype', action: 'Name the meeting' } })
    await call('outreach.brand', { input: { signature: 'Boris', postal: '100 Example Street' } })
    await call('outreach.mailbox.drafts', { enabled: true })
    const team = await add({ name: 'Fuze', domain: 'fuze.test' })
    let v = await person(team, 'hello@fuze.test', { kind: 'shared' })
    expect(v.companies[0]!.contacts[0]).toMatchObject({ kind: 'shared', name: '', role: '' })
    v = await run('outreach.letters.write', { companyIds: [team] })
    const { prompt } = t.engine.calls.find((c) => c.label === 'outreach.letters')!
    expect(prompt).toContain('address the team')
    expect(prompt).toContain('Do not guess a title or a gender')
    expect(v.letters[0]!.problems.map((p) => p.code)).toEqual(['contact'])
    await expect(call('outreach.letters.approve', { letterIds: [v.letters[0]!.id] })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(call('outreach.drafts.save', { letterIds: [v.letters[0]!.id] })).rejects.toMatchObject({ code: 'invalid_state' })
    v = await call('outreach.contact', { companyId: team, contactId: v.companies[0]!.contactId, action: 'confirm' })
    expect(v.letters[0]!.problems).toEqual([])
    // An address that changes, or whose source changes, has to be compared again; one without a source cannot be confirmed at all.
    const contact = v.companies[0]!.contacts[0]!
    v = await person(team, 'team@fuze.test', { id: contact.id, kind: 'shared' })
    expect(v.companies[0]!.contacts[0]!.confirmedAt).toBeNull()
    await person(team, 'team@fuze.test', { id: contact.id, kind: 'shared', source: '' })
    await expect(call('outreach.contact', { companyId: team, contactId: contact.id, action: 'confirm' })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(mail.calls.addDraft).toBe(0)
  })

  it('has four groups that can be looked at again, and a group is no letter sent (4)', async () => {
    const id = await add({ name: 'Alpha Studio', domain: 'alpha.test', why: 'They pitch', risk: 'Their own team', unknown: 'The budget' })
    const decide = (group: string, reason = ''): Promise<CampaignView> => call('outreach.company.decide', { id, group, reason })
    for (const group of ['first', 'reserve', 'later']) expect((await decide(group)).companies[0]!.group).toBe(group)
    await expect(decide('excluded')).rejects.toMatchObject({ code: 'invalid_input' })
    let v = await decide('excluded', 'Too small')
    expect(v.companies[0]).toMatchObject({ group: 'excluded', excludeReason: 'Too small' })
    v = await decide('first', 'They grew')
    expect(v.companies[0]).toMatchObject({ group: 'first', excludeReason: '' })
    expect(v.companies[0]!.history.map((h) => h.what)).toEqual(['Added by you', 'Group: first', 'Group: reserve', 'Group: later', 'Group: excluded', 'Group: first'])
    expect(v.companies[0]!.history.map((h) => h.detail)).toContain('Too small')
    expect(v.numbers).toMatchObject({ letters: 0, ownerSaid: 0, repliedOf: { sent: [] } })
  })

  it('finds a repeated address, company, former letter and refusal before a company is chosen and before a draft (5)', async () => {
    const { id, company } = await letter()
    const v = await person(company, 'zoe@alpha.test')
    // Two addresses of one company give one recipient, the one that was chosen first.
    expect(v.companies[0]!.contacts).toHaveLength(2)
    expect(v.companies[0]!.contactId).toBe(v.companies[0]!.contacts[0]!.id)
    await expect(add({ name: 'Alpha again', domain: 'https://alpha.test/work' })).rejects.toMatchObject({ code: 'conflict' })
    const other = await add({ name: 'One at Gmail', domain: '' })
    await expect(person(other, 'ann@alpha.test')).rejects.toMatchObject({ code: 'conflict' })
    // A provider many people share makes nobody a colleague.
    await person(other, 'one@gmail.com')
    const third = await add({ name: 'Two at Gmail', domain: '' })
    await person(third, 'two@gmail.com')
    expect((await view()).companies).toHaveLength(3)
    // The letter was sent by hand meanwhile: neither another letter nor a draft.
    sent('ann@alpha.test')
    await link(['alpha.test'])
    await expect(call('outreach.letters.write', { companyIds: [company] })).rejects.toThrow('sent already')
    const [row] = await call('outreach.drafts.plan', { letterIds: [id] }) as { action: string; reason: string }[]
    expect(row).toMatchObject({ action: 'skip', reason: 'A letter to this company was sent already.' })
    await call('outreach.block', { address: 'one@gmail.com' })
    await expect(call('outreach.company.decide', { id: other, group: 'first', reason: '' })).rejects.toThrow('asked not to be written to')
    expect(mail.calls.addDraft).toBe(0)
  })

  it('shows eight agencies, three and five, with eight letters sent, and one EchoSurge for two sources (18)', async () => {
    for (const a of EIGHT) sent(`person@${a.domain}`)
    await connect()
    let v = await link(EIGHT.map((a) => a.domain), Object.fromEntries(EIGHT.map((a) => [`person@${a.domain}`, a.name])))
    expect(v.companies.map((c) => c.name).sort()).toEqual(EIGHT.map((a) => a.name).sort())
    expect(['first', 'reserve'].map((g) => v.companies.filter((c) => c.group === g).length)).toEqual([3, 5])
    expect(v.numbers).toMatchObject({ companies: 8, letters: 8 })
    await save('query', null, { query: 'q' })
    finds({ url: 'https://echosurge.test/about', about: 'EchoSurge' }, { url: 'https://echosurge.test/work/esco', about: 'EchoSurge' })
    await run('outreach.search')
    found([{ name: 'EchoSurge', domain: 'echosurge.test', signalUrl: 'https://echosurge.test/work/esco' }, { name: 'Echo Surge', domain: 'www.echosurge.test' }, { name: 'Ninth', domain: 'ninth.test' }])
    v = await run('outreach.companies.find')
    expect(v.findings).toHaveLength(2)
    expect(v.companies.filter((c) => /echo/i.test(c.name))).toHaveLength(1)
    expect(v.companies).toHaveLength(9)
  })
})

describe('the name, the site and the brand (REQ-028)', () => {
  const brand = (input: object): Promise<Brand> => call('outreach.brand', { input })
  const LONG = '<p>We build prototypes of selectors for agencies of every size and kind.</p>'

  it('compares names with their risk, source, day and prices, tells five states apart, and buys nothing (1)', async () => {
    const domains = [
      { domain: 'fairbuild.dev', state: 'rejected', risk: 'A service of this name exists', source: 'registrar.test', checkedAt: '2026-12-20', firstYear: '$12', renewal: '$15' },
      { domain: 'fairbuildstudio.com', state: 'connected', risk: '', source: 'registrar.test', checkedAt: '2026-12-21', firstYear: '$10', renewal: '$20' },
      ...['proposed', 'free', 'bought'].map((state) => ({ domain: `${state}.test`, state, risk: '', source: '', checkedAt: '', firstYear: '', renewal: '' }))
    ]
    expect((await brand({ domains, site: 'https://fairbuildstudio.com' })).domains).toEqual(domains)
    expect(t.engine.calls).toHaveLength(0)
    expect(mail.calls.open).toBe(0)
  })

  it('keeps each part of the card, and leaves the passport of the product as it is (2)', async () => {
    const product = JSON.stringify(t.core.repos.product(ref.productId)), passport = (): string => JSON.stringify(t.core.db.prepare('SELECT * FROM passport_versions').all()), before = passport()
    const input = { publicName: 'FairBuild Studio', founder: 'Boris, 25 years of experience', description: 'Prototypes', language: 'English', signature: 'Sincerely,\nBoris', sender: ME, postal: '100 Example Street', site: 'https://studio.test', materials: [{ name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }] }
    expect(await brand(input)).toMatchObject({ ...input, descriptionVersion: 1 })
    expect(await brand({ description: 'Prototypes for agencies' })).toMatchObject({ descriptionVersion: 2 })
    expect(JSON.stringify(t.core.repos.product(ref.productId))).toBe(product)
    expect(passport()).toBe(before)
  })

  it('has no postal address until the owner chooses one, and writes no draft without it (3)', async () => {
    const { id } = await letter()
    await brand({ postal: '', signature: 'Boris, 1 Signature Road' })
    const v = await view()
    expect(v.brand.postal).toBe('')
    expect(v.letters[0]!.problems.map((p) => p.code)).toContain('no_postal')
    await expect(call('outreach.drafts.save', { letterIds: [id] })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(mail.calls.addDraft).toBe(0)
  })

  it('asks for the address and the wording in every letter of every campaign and country, after every change, and names what is missing (4, 5)', async () => {
    await call('outreach.update', { input: { geography: 'Japan' } })
    const { id } = await letter()
    await run('outreach.drafts.save', { letterIds: [id] })
    const writtenOnce = mail.calls.addDraft, { optOut } = (await view()).brand, whole = (await view()).letters[0]!.versions.at(-1)!
    const edit = (body: string): Promise<CampaignView> => call('outreach.letters.edit', { id, input: { subject: whole.subject, body } })
    const codes = (v: CampaignView): string[] => v.letters[0]!.problems.map((p) => p.code)
    for (const [body, missing] of [[whole.body.replace('100 Example Street', ''), ['postal_missing']], [whole.body.replace(optOut, ''), ['opt_out_missing']], [whole.body.replace('100 Example Street', '').replace(optOut, ''), ['postal_missing', 'opt_out_missing']]] as [string, string[]][]) {
      expect(codes(await edit(body))).toEqual(missing)
      await expect(call('outreach.letters.approve', { letterIds: [id] })).rejects.toMatchObject({ code: 'invalid_state' })
      const [row] = await call('outreach.drafts.plan', { letterIds: [id] }) as { action: string; problems: { code: string }[] }[]
      expect([row!.action, row!.problems.map((p) => p.code)]).toEqual(['skip', missing])
      await expect(call('outreach.drafts.save', { letterIds: [id] })).rejects.toMatchObject({ code: 'invalid_state' })
    }
    // A changed tone and another wording put both back; a version from before they were lost holds them as well.
    for (const how of ['formal', 'another']) expect(codes(await run('outreach.letters.rewrite', { letterIds: [id], how }))).toEqual([])
    expect(codes(await call('outreach.letters.restore', { id, version: 2 }))).toEqual(['postal_missing'])
    expect(mail.calls.addDraft).toBe(writtenOnce)
    // No field of a campaign, a brand or a letter turns the rule off.
    await expect(brand({ optOut: '' })).rejects.toMatchObject({ code: 'invalid_input' })
    workWith(await make(ref.productId, 'Second', { geography: 'Germany' }))
    await brand({ postal: '' })
    const second = await add({ name: 'Bravo', domain: 'bravo.test' })
    await person(second, 'sam@bravo.test')
    expect(codes(await run('outreach.letters.write', { companyIds: [second] }))).toContain('no_postal')
  })

  it('makes a brief of the site from the campaign and the offer, with a local material apart from a public address (8)', async () => {
    const v: CampaignView = await call('outreach.update', { input: { companyType: 'Web agencies', buyerRole: 'Owner' } })
    await call('outreach.offer', { input: { promise: 'One working function', action: 'Name the meeting', test: 'One function, free', excludes: 'No access to code' } })
    const materials = [{ name: 'Draft page', kind: 'local', url: '/Users/me/page.html', note: '' }, { name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }]
    const b = await brand({ sender: ME, materials })
    const drawn = siteBriefFrom(v.campaign, (await view()).offers.at(-1)!, b)
    expect(drawn).toEqual({ audience: 'Web agencies, Owner', firstScreen: 'One working function', example: 'Mill: https://studio.test/mill', trial: 'One function, free', limits: 'No access to code', contact: ME })
    expect(Object.keys(drawn)).toEqual(Object.keys(EMPTY_SITE_BRIEF))
    expect((await brand({ brief: { ...drawn, firstScreen: 'Mine' } })).brief.firstScreen).toBe('Mine')
    await expect(brand({ materials: [{ name: 'Local', kind: 'working', url: 'http://localhost:3000', note: '' }] })).rejects.toThrow('is not public')
  })

  it('looks at the address, www and where they lead, keeps both checks, and takes a "Coming soon" for no site (9)', async () => {
    await brand({ site: 'https://studio.test', siteText: 'prototypes of selectors' })
    pages.set('https://studio.test/', { finalUrl: 'https://studio.test/home', html: `<title>Studio</title>${LONG}<form action="mailto:hello@studio.test"></form>` })
    pages.set('https://www.studio.test/', { html: '<title>Coming Soon</title><p>Our new page is under way, please come back a little later.</p>' })
    let b: Brand = await call('outreach.site')
    expect(b.checks).toMatchObject([
      { url: 'https://studio.test/', finalUrl: 'https://studio.test/home', at: clock.now().toISOString(), https: true, status: 200, result: 'ok', forms: ['hello@studio.test'] },
      { url: 'https://www.studio.test/', status: 200, result: 'placeholder' }
    ])
    const first = clock.now().toISOString()
    clock.advance(HOUR)
    pages.set('https://studio.test/', { finalUrl: 'http://parked.test/', html: `<p>Another firm altogether that has nothing to do with it at all.</p>` })
    b = await call('outreach.site')
    expect(b.checks.filter((c) => c.url === 'https://studio.test/').map((c) => [c.at, c.result, c.https])).toEqual([[clock.now().toISOString(), 'different', false], [first, 'ok', true]])
    expect(mail.calls.open).toBe(0)
  })

  it('tells what the mail records say, what is not known, and a real test of an answer apart, and sends nothing (10)', async () => {
    dns.records = async (name, type) => { if (name.startsWith('_dmarc')) throw new Error('timeout'); return type === 'MX' ? ['1 smtp.google.com'] : [] }
    pages.set('https://studio.test/', { html: LONG })
    await brand({ site: 'https://studio.test', sender: 'boris@mail.studio.test' })
    const b: Brand = await call('outreach.site')
    expect(b.dns).toEqual({ at: clock.now().toISOString(), domain: 'mail.studio.test', mx: 'found', spf: 'absent', dkim: 'unknown', dmarc: 'unknown' })
    // Records and an open form are no answer received: only the owner's own test says that.
    expect(b.replyTested).toBe('')
    expect((await brand({ replyTested: 'Wrote from another mailbox on Dec 24, it came' })).replyTested).toContain('Dec 24')
    expect(mail.calls).toEqual({ open: 0, find: 0, addDraft: 0, removeDraft: 0 })
  })

  it('knows a simulation, a working example and a local one, and lets none of the wrong ones into a letter (11)', async () => {
    const { id } = await letter()
    const materials = [{ name: 'Software mill', kind: 'simulation', url: 'https://studio.test/mill', note: '' }, { name: 'Selector', kind: 'working', url: 'https://studio.test/selector', note: '' }, { name: 'Archive', kind: 'local', url: '/Users/me/old/index.html', note: '' }]
    await brand({ materials })
    for (const m of ['mill', 'selector', '']) pages.set(`https://studio.test/${m}`, { html: LONG })
    const b: Brand = await call('outreach.site')
    expect(b.materials.map((m) => m.kind)).toEqual(['simulation', 'working', 'local'])
    const { subject, body } = (await view()).letters[0]!.versions.at(-1)!
    const codes = async (text: string): Promise<string[]> => ((await call('outreach.letters.edit', { id, input: { subject, body: body.replace('Which meeting', `${text}\n\nWhich meeting`) } })) as CampaignView).letters[0]!.problems.map((p) => p.code)
    expect(await codes('Try the working demo: https://studio.test/mill')).toContain('demo')
    expect(await codes('An illustration: https://studio.test/mill')).toEqual([])
    expect(await codes('Try the working demo: https://studio.test/selector')).toEqual([])
    for (const bad of ['/Users/me/old/index.html', 'http://localhost:3000/x', 'https://docs.google.com/document/d/abc', 'https://studio.test/selector?token=abc']) expect(await codes(`See ${bad}`), bad).toContain('link')
  })

  it('names the letters and the checks a change makes out of date, and lets the texts be prepared meanwhile (12)', async () => {
    const { id, company } = await letter()
    pages.set('https://studio.test/', { html: LONG })
    await call('outreach.site')
    await brand({ postal: '200 New Street', signature: 'Boris B.' })
    let v = await view()
    expect(v.letters[0]!.problems).toEqual(expect.arrayContaining([{ code: 'outdated', text: '100 Example Street' }, { code: 'postal_missing', text: '' }]))
    expect((await brand({ site: 'https://other.test' })).checks).toEqual([])
    await expect(call('outreach.drafts.save', { letterIds: [id] })).rejects.toMatchObject({ code: 'invalid_state' })
    v = await run('outreach.letters.write', { companyIds: [company] })
    expect(v.letters[0]!.versions.at(-1)!.body).toContain('200 New Street')
    expect((await run('outreach.letters.rewrite', { letterIds: [id], how: 'formal' })).jobError).toBeNull()
    expect(mail.calls.addDraft).toBe(0)
  })
})
