// What the requirements promise the owner to see and press about the offer, the companies and the brand (REQ-026 to REQ-028): the whole screen of a campaign is drawn, a press goes to the core, and
// the screen is drawn again.

// The fixture comes first: it puts the stand-ins in place before the screen is loaded.
import { ME, POSTAL, call, clock, go, idOf, letter, mail, plain, press, ref, run, save, setCore, setRef, submit, t, type, view } from './outreach-render-fixture'
import { describe, expect, it } from 'vitest'
import type { CampaignView } from '../shared/outreach'
import { seedProduct } from '../core/pipeline/scheduler-seed'
import { makeTestCore } from '../core/testing/fakes'

describe('the offer, the companies and the brand (REQ-026 to REQ-028)', () => {
  it('compares the options in one table with what is not known, the objections, the way back and the reason of the choice (026.1, 026.2)', async () => {
    const names = ['A change to an existing site', 'An integration', 'A prototype for a presentation']
    for (const [i, name] of names.entries()) await save('option', null, { name, values: i === 0 ? { customer: 'Agencies', costs: '$300' } : {}, gaps: i === 0 ? '' : `Nobody was asked ${i}`, arguments: `for ${i}`, against: `against ${i}`, returnWhen: `when ${i}` })
    const html = await go('offer'), table = html.split('data-testid="outreach-options-table"')[1]!.split('</table>')[0]!
    expect([...table.matchAll(/<th scope="row">/g)].length).toBeGreaterThanOrEqual(15)
    for (const name of names) expect(table).toContain(name)
    for (const i of [0, 1, 2]) for (const words of [`for ${i}`, `against ${i}`, `when ${i}`]) expect(table).toContain(words)
    // Ten questions of three options: two are answered, the others say so.
    expect(table.match(/Not known/g)).toHaveLength(28)
    expect(table).toContain('Nobody was asked 1')
    await press('Choose', 2)
    await type('Why this one', 'It asks for no access')
    expect(plain(await submit())).toContain('Why it was chosen: It asks for no access')
  })

  it('has a whole card of a company, and takes from a finding its link and what it says of the business alone (027.1, 027.2)', async () => {
    await letter()
    await save('query', null, { query: 'q' })
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A story', sourceType: 'discussion', summary: 'They built it in a week.', facts: ['paid'], stance: 'for', read: 'full', about: 'Alpha', authorRole: 'KEEPAUTHOR web_wizard' }] }))
    await run('outreach.search')
    const id = await idOf('alpha')
    await call('outreach.company.save', { id, input: { name: 'Alpha', domain: 'alpha.test', otherDomains: ['alphalabs.test'], segment: 'Web', signal: 'The selector they built', signalUrl: 'https://alpha.test/work', feature: 'Change two values', why: 'They pitch often', risk: 'Their own team', unknown: 'The budget' } })
    const html = await go('companies', id)
    for (const words of ['Alpha', 'alpha.test', 'alphalabs.test', 'Web', 'Owner', 'Ann Bee', 'ann@alpha.test', 'https://alpha.test/team', 'Address checked', 'Dec 24, 2026', 'The selector they built', 'https://alpha.test/work', 'Their own team', 'They pitch often', 'Change two values', 'The budget', 'https://forum.test/a', 'They built it in a week.']) expect(html, words).toContain(words)
    expect(html).not.toContain('KEEPAUTHOR')
    expect((await view()).companies[0]!.contacts).toHaveLength(1)
  })

  it('shows for a choice what speaks for a company, what is not known and its page, and why one is left without a letter (027.4, 027.5)', async () => {
    await letter()
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Bravo', domain: 'bravo.test', signal: 'A calculator', signalUrl: 'https://bravo.test/work', why: 'A new client', risk: 'Their own team', unknown: 'The budget' } }), id = v.companies[1]!.id
    let html = await go('companies', id)
    for (const words of ['A new client', 'Their own team', 'The budget', 'https://bravo.test/work', 'First group', 'Reserve']) expect(html, words).toContain(words)
    await press('Leave out…')
    await type('Why it is left out', 'Too small')
    expect(plain(await submit())).toContain('Too small')
    html = await press('First group')
    expect(plain(html)).not.toMatch(/Letter sent/)
    const list = plain(await go('companies'))
    for (const words of ['Why it may be useful', 'What is not known', 'A new client', 'The budget', 'No recipient', 'No letter now']) expect(list).toContain(words)
  })

  it('compares domains by risk, source, day and both prices, with five states (028.1)', async () => {
    await call('outreach.brand', { input: { site: 'https://fairbuildstudio.com', domains: [
      { domain: 'fairbuild.dev', state: 'rejected', risk: 'A service of this name exists', source: 'registrar.test', checkedAt: '2026-12-20', firstYear: '$12', renewal: '$15' }, ...['proposed', 'free', 'bought', 'connected'].map((state) => ({ domain: `${state}.test`, state, risk: '', source: '', checkedAt: '2026-12-21', firstYear: '', renewal: '' }))
    ] } })
    const html = await go('offer'), of = (domain: string): string => plain(html.split(`${domain}`)[1]!.split('</li>')[0]!)
    for (const words of ['A service of this name exists', 'registrar.test', 'Dec 20, 2026', '$12', '$15']) expect(of('fairbuild.dev')).toContain(words)
    const badge = (domain: string): string => html.split(domain)[1]!.split('</li>')[0]!.match(/class="badge[^>]*>([^<]+)/)![1]!
    expect(new Set(['fairbuild.dev', 'proposed.test', 'free.test', 'bought.test', 'connected.test'].map(badge)).size).toBe(5)
  })

  it('says that no address is chosen and drafts are blocked by it, and warns while it is chosen who will see it (028.3, 028.7)', async () => {
    let html = plain(await go('offer'))
    expect(html).toContain('No draft can be written to Gmail: every letter must hold a postal address.')
    expect(html).toMatch(/Postal address Not known/)
    html = plain(await press('Choose the postal address'))
    expect(html).toContain('Everybody who gets a letter sees this address. The application never fills it in itself.')
    await type('Postal address to publish', POSTAL)
    html = plain(await submit())
    expect(html).toContain(POSTAL)
    expect(html).not.toContain('No draft can be written')
    expect(html).toContain('Only their presence is checked, not whether the letter follows the law.')
  })

  it('fills the brief from the campaign and the offer and leaves the owner’s words (028.8)', async () => {
    await call('outreach.update', { input: { companyType: 'Web agencies', buyerRole: 'Owner' } })
    await call('outreach.offer', { input: { promise: 'One working function', action: 'a', test: 'One function, free', excludes: 'No access to code' } })
    await call('outreach.brand', { input: { sender: ME, materials: [{ name: 'Draft page', kind: 'local', url: '/Users/me/page.html', note: '' }, { name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }], brief: { firstScreen: 'My own words' } } })
    await go('offer')
    await press('Change', 1)
    await press('Fill what is empty from the campaign')
    const html = await submit()
    expect((await view()).brand.brief).toMatchObject({ audience: 'Web agencies, Owner', firstScreen: 'My own words', example: 'Mill: https://studio.test/mill', trial: 'One function, free', limits: 'No access to code', contact: ME })
    expect(html).toContain('Draft page')
    expect(html).not.toContain('href="/Users/me/page.html"')
  })

  it('shows both checks of a site, no "Coming soon" as good, the unknown of the mail records, and the test of an answer (028.9, 028.10, 028.11, 028.12)', async () => {
    const pages: Record<string, string> = { 'https://studio.test/': '<title>Studio</title><p>We build prototypes of selectors for agencies of every kind.</p>', 'https://www.studio.test/': '<title>Coming Soon</title><p>Our page is on its way, come back later please.</p>' }
    await t.core.shutdown()
    setCore(makeTestCore({ clock, outreachMail: mail, siteProbe: { open: async (url) => { if (!pages[url]) throw new Error('no'); return { status: 200, finalUrl: url, html: pages[url] } }, records: async (name, type) => { if (name.startsWith('_dmarc')) throw new Error('timeout'); return type === 'MX' ? ['1 mx.test'] : [] } } }))
    setRef({ productId: seedProduct(t.core, { name: 'FairBuild' }), campaignId: '' })
    ref.campaignId = ((await call('outreach.create', { input: { title: 'x', question: 'q', decision: 'd' } })) as CampaignView).campaign.id
    await letter()
    await call('outreach.brand', { input: { siteText: 'prototypes of selectors', replyTested: 'Wrote from another mailbox', materials: [{ name: 'Software mill', kind: 'simulation', url: 'https://studio.test/', note: '' }, { name: 'Selector', kind: 'working', url: 'https://studio.test/', note: '' }, { name: 'Archive', kind: 'local', url: '/Users/me/old', note: '' }] } })
    await go('offer')
    let html = await press('Check the site')
    const line = (url: string): string => html.split(`>${url}<`)[1]!.split('</tr>')[0]!
    expect(line('https://studio.test/')).toContain('badge-good')
    expect(line('https://www.studio.test/')).not.toContain('badge-good')
    const dns = plain(html.split('data-testid="outreach-dns"')[1]!.split('</dl>')[0]!)
    expect(new Set(dns.match(/(?<=MX |SPF |DMARC ).+?(?= SPF| DKIM| DMARC| $)/g)).size).toBe(3)
    for (const words of ['whether a letter reaches the inbox is not known from them', 'Wrote from another mailbox']) expect(plain(html)).toContain(words)
    const kind = (name: string): string => html.split(`>${name}<`)[1]!.split('</li>')[0]!.match(/class="badge[^>]*>([^<]+)/)![1]!
    expect(new Set(['Software mill', 'Selector', 'Archive'].map(kind)).size).toBe(3)
    // Another signature and address: the letter says which of its words are out of date.
    await call('outreach.brand', { input: { postal: '200 New Street' } })
    html = await go('letters')
    expect(html.split('data-testid="outreach-problems"')[1]!.split('</ul>')[0]).toContain(POSTAL)
    expect(html).toContain(`<mark>${POSTAL}</mark>`)
  })
})
