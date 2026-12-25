// What the requirements promise the owner to see and press about the campaign and the study (REQ-024, REQ-025): the whole screen of a campaign is drawn, a press goes to the core, and
// the screen is drawn again.

// The fixture comes first: it puts the stand-ins in place before the screen is loaded.
import { call, go, idOf, plain, press, ref, run, save, shared, submit, t, type, view } from './outreach-render-fixture'
import { describe, expect, it } from 'vitest'
import type { CampaignView } from '../shared/outreach'

describe('the campaign and the study (REQ-024, REQ-025)', () => {
  it('puts the two versions of the study side by side before the owner takes one, and keeps the earlier (024.2)', async () => {
    const study = await t.core.router.call('research.create', { productId: ref.productId, question: 'What do they buy?', geography: 'US', hypothesis: 'They pay for speed' } as never) as { id: string }
    ref.campaignId = ((await call('outreach.create', { input: { title: 'From a study', question: 'q', decision: 'd', studyId: study.id } })) as CampaignView).campaign.id
    await t.core.router.call('research.update', { productId: ref.productId, studyId: study.id, version: 1, changes: { question: 'What did they pay for?' } } as never)
    const both = plain(await go('market'))
    for (const words of ['Compare the versions', 'In the campaign', 'What do they buy?', 'In the study now', 'What did they pay for?', 'Letters that were sent keep what they were based on.']) expect(both).toContain(words)
    const after = plain(await press('Take the new version'))
    expect(after).not.toContain('Compare the versions')
    for (const words of ['Version 1', 'What do they buy?', 'What was found and sent before this day rests on it:']) expect(after).toContain(words)
  })

  it.each(['companies', 'letters', 'import'] as const)('says before the mailbox is connected that with the cloud copy on the correspondence leaves the computer: %s (024.15, 030.6, 032.2, 033.2, 036.12)', async (place) => {
    const services = t.core.services as unknown as { desk: unknown }, before = services.desk
    services.desk = { copies: { role: () => 'holds' } }
    try {
      const html = await go(place === 'companies' ? 'letters' : place)
      expect((await view()).mailbox.state).toBe('none')
      const warned = html.indexOf('leave this computer')
      expect(warned).toBeGreaterThan(-1)
      expect(warned).toBeLessThan(html.indexOf('outreach-connect-open'))
      const form = await press('Connect for reading')
      expect(form).toContain('data-testid="outreach-connect"')
      expect(form.indexOf('leave this computer')).toBeLessThan(form.indexOf('outreach-password'))
    } finally { services.desk = before }
    expect(await go('letters')).not.toContain('leave this computer')
  })

  it('shows for a direction its question, query, kinds of source, day and limits, and lets each of them be changed (025.1)', async () => {
    t.engine.on('outreach.plan', () => JSON.stringify({ queries: [{ direction: 'Prototype', question: 'Who pays?', query: 'agency prototype', sourceTypes: ['discussion', 'job'] }] }))
    await run('outreach.plan')
    let html = plain(await go('market'))
    for (const words of ['agency prototype', 'Prototype · Who pays?', 'Discussion', 'Job', 'Waiting', 'a search that finds nothing proves nothing', 'The search publishes nothing and sends nothing.']) expect(html.toLowerCase()).toContain(words.toLowerCase())
    await press('Edit', 1)
    await type('Query', 'agency prototype price')
    html = plain(await submit())
    expect(html).toContain('agency prototype price')
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/a', title: 'A story', sourceType: 'discussion', summary: 'Paid.', facts: ['paid'], stance: 'for', read: 'full' }] }))
    html = plain(await press('Search: 1'))
    expect(html).toContain('Searched Dec 24, 2026')
    await press('Leave out')
    await type('Why it is left out', 'An advertisement')
    html = plain(await submit())
    expect(html).toContain('Left out: An advertisement')
    expect(shared.buttons.has('Repeat')).toBe(true)
    expect(shared.buttons.has('Add a link')).toBe(true)
  })

  it('opens every kind of source apart, with who, when, where and the size of what was counted (025.2, 025.3)', async () => {
    const kinds = ['discussion', 'job', 'client_review', 'portfolio', 'service', 'pricing', 'study']
    await save('query', null, { query: 'q', direction: 'Prototype' })
    const story = { authorRole: 'agency owner', publishedAt: '2026-11-02', region: 'Texas', task: 'A selector', difficulty: 'No developer', before: 'A freelancer', consequence: 'Lost the pitch', payer: 'The agency' }
    const facts = ['refused', 'reduced', 'handed_over', 'hires', 'paid', 'unknown', 'priced']
    let from = 0
    t.engine.on('outreach.search', () => JSON.stringify({ findings: kinds.slice(from, from + 6).map((sourceType, i) => ({ url: `https://s${from + i}.test/x`, title: `Page ${from + i}`, sourceType, summary: 's', facts: [facts[from + i]], stance: 'for', read: 'full', ...story, ...(sourceType === 'study' ? { estimate: { value: '40%', unit: 'agencies', basis: 'a survey', sample: '120', limits: 'US only' } } : {}) })) }))
    const v = await run('outreach.search')
    from = 6
    await run('outreach.search', { queryIds: [v.queries[0]!.id] })
    const all = await go('market')
    const labels = [...all.matchAll(/data-testid="outreach-kinds">(.*?)<\/div>/g)][0]![1]!.match(/>([^<]+)<\/button>/g)!.map((b) => b.slice(1, -9))
    expect(labels).toHaveLength(8)
    expect(new Set(labels).size).toBe(8)
    for (const words of [...Object.values(story).filter((w) => w !== '2026-11-02'), '2026', '40%', 'a survey', '120', 'US only', 'Checked']) expect(plain(all)).toContain(words)
    const rows = (html: string): string[] => ['0', '1', '2', '3', '4', '5', '6'].filter((n) => html.split('data-testid="outreach-findings"')[1]!.includes(`>Page ${n}<`))
    expect(rows(all)).toHaveLength(7)
    for (const [i, label] of labels.slice(1).entries()) expect(rows(await press(label)), label).toEqual([String(i)])
    // Six different outcomes of a story read as six different words.
    const v2 = await view(), said = v2.findings.map((f) => f.facts[0]!)
    expect(new Set(said).size).toBe(7)
  })

  it('leads from the reasons for, against and unclear to their pages, marks what was not read, and warns of cases that may be one (025.4, 025.5)', async () => {
    await save('query', null, { query: 'q', direction: 'Prototype' })
    const pages = [['for', 'full', 'EchoSurge'], ['for', 'full', 'EchoSurge'], ['against', 'partial', ''], ['unclear', 'full', ''], ['for', 'unavailable', '']]
    t.engine.on('outreach.search', () => JSON.stringify({ findings: pages.map(([stance, read, about], i) => ({ url: `https://s${i}.test/x`, title: `Page ${i}`, sourceType: 'discussion', summary: `Words ${i}`, facts: ['paid'], stance, read, about })) }))
    await run('outreach.search')
    const html = await go('market'), grounds = html.split('Where there are grounds for a test')[1]!.split('data-testid="outreach-kinds"')[0]!.split('>Sources<')[0]!
    expect(plain(grounds)).toMatch(/Arguments for 1 .*Arguments against 1 .*Unclear 1 /)
    for (const n of [0, 1, 2, 3]) expect(grounds).toContain(`https://s${n}.test/x`)
    expect(grounds).not.toContain('https://s4.test/x')
    expect(grounds).toContain('Some pages do not say whom they are about')
    for (const words of ['Read in part', 'Not read', 'are not taken for a "no"']) expect(plain(html)).toContain(words)
    await press('Correct')
    await type('Speaks', 'against')
    expect(plain(await submit())).toContain('Corrected by you')
    // Two sources about one agency stand on its one card.
    await call('outreach.company.save', { id: null, input: { name: 'EchoSurge', domain: 'echosurge.test' } })
    const card = await go('companies', await idOf('echo'))
    expect(plain(card)).toContain('What the sources say about it 2')
    for (const n of [0, 1]) expect(card).toContain(`https://s${n}.test/x`)
  })
})
