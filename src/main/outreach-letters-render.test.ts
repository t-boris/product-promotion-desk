// What the requirements promise the owner to see and press about letters, drafts and answers (REQ-029 to REQ-035): the whole screen of a campaign is drawn, a press goes to the core, and
// the screen is drawn again.

// The fixture comes first: it puts the stand-ins in place before the screen is loaded.
import { HOUR, ME, POSTAL, call, clock, english, go, idOf, letter, linked, mail, plain, press, ref, run, shared, submit, type, view } from './outreach-render-fixture'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CampaignView, InboxEvent } from '../shared/outreach'
import { CompaniesList } from '../renderer/src/pages/inbox/CompaniesList'

describe('letters and drafts (REQ-029 to REQ-031)', () => {
  it('shows before the writing what a letter rests on, each fact with its source, and that the notes are the owner’s (029.1)', async () => {
    await letter()
    await call('outreach.letters.remove', { id: (await view()).letters[0]!.id })
    await call('outreach.company.decide', { id: await idOf('alpha'), group: 'first', reason: '' })
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Bravo', domain: 'bravo.test', signal: 'A rumour' } })
    await call('outreach.contact.save', { companyId: v.companies[1]!.id, input: { name: '', role: '', email: 'sam@bravo.test', kind: 'personal', source: 'https://bravo.test' } })
    await call('outreach.company.decide', { id: v.companies[1]!.id, group: 'first', reason: '' })
    const html = (await go('companies')).split('Before the letters are written')[1]! + (await go('companies')).split('Before the letters are written').slice(2).join('')
    for (const words of ['What we can do now', 'One function works', 'What we do not promise', 'No access to code', 'What we ask', 'Name the meeting', 'The selector they built', 'https://alpha.test/work', 'They pitch often', 'Change two values', 'No source', 'These notes are for you.']) expect(html, words).toContain(words)
  })

  it('shows on a letter everything that goes out, lets it be reworded, compared and brought back, and claims no law (029.4, 029.5, 029.10, 031.9)', async () => {
    await letter()
    let html = await go('letters')
    const { brand } = await view()
    for (const words of [ME, 'Ann Bee · ann@alpha.test', 'A prototype', 'Boris B.', POSTAL, brand.optOut, 'https://studio.test/mill', 'Version of the offer', 'KEEPNOTE']) expect(html, words).toContain(words)
    expect(html.split('data-testid="outreach-letter"')[1]!.split('outreach-body')[1]!.split('</div>')[0]).not.toContain('KEEPNOTE')
    html = await press('Approve')
    expect(plain(html)).toContain('Approved')
    expect(plain(html)).not.toMatch(/complies|compliant|legal|lawful|CAN-SPAM/i)
    html = await press('More formal')
    expect(plain(html)).toContain('To approve')
    const diff = html.split('What changed')[1]!.split('</pre>')[0]!
    expect(plain(diff)).toContain('− Hello Ann,')
    expect(plain(diff)).toContain('+ Dear Ann,')
    await press('Edit', 1)
    await type('Text', 'Mine')
    html = await submit()
    expect((await view()).letters[0]!.versions.at(-1)!.body).toBe('Mine')
    expect(plain(html.split('data-testid="outreach-problems"')[1]!.split('</ul>')[0]!).split(' ').length).toBeGreaterThan(8)
    expect([...shared.buttons.keys()].some((b) => /Another wording/.test(b))).toBe(true)
  })

  it('asks before the write with the mailbox, the numbers, the people and who is left out and why (031.5)', async () => {
    await letter()
    await go('letters')
    let html = plain((await press('Save drafts to Gmail…')).split('data-testid="outreach-draft-plan"')[1]!)
    expect(html).toMatch(new RegExp(`Mailbox ${ME} From ${ME} New drafts 0 Replaced drafts 0 Left out 1`))
    expect(html).toMatch(/Alpha ann@alpha\.test Left out This version is not approved\./)
    expect(shared.buttons.get('Save drafts: 0')![0]!.disabled).toBe(true)
    await press('Cancel')
    await press('Approve')
    html = plain((await press('Save drafts to Gmail…')).split('data-testid="outreach-draft-plan"')[1]!)
    expect(html).toMatch(/New drafts 1 Replaced drafts 0 Left out 0/)
    expect(html).toMatch(/Alpha ann@alpha\.test A new draft/)
    expect(mail.drafts()).toEqual([])
    await press('Save drafts: 1')
    expect(mail.drafts()).toHaveLength(1)
  })

  it('leads to the access management of the provider after disconnecting (030.7)', async () => {
    await letter()
    await go('letters')
    await press('Disconnect the mailbox')
    const html = await press('Disconnect the mailbox', shared.buttons.get('Disconnect the mailbox')!.length - 1)
    expect((await view()).mailbox.state).toBe('off')
    expect(html).toContain('https://myaccount.google.com/apppasswords')
    expect(plain(html)).toContain('The letters in Gmail stay where they are.')
  })
})

describe('sent letters and answers (REQ-032 to REQ-035)', () => {
  it('shows where a letter stands in the mailbox and which of its ids are missing, and a word of the owner apart (032.4, 032.5)', async () => {
    await linked(['alpha'], { gmailId: '1855' })
    const id = await idOf('alpha'), send = (await view()).sends[0]!
    let html = await go('companies', id)
    for (const words of [ME, 'person@alpha.test', send.messageId!.replace('<', '&lt;').replace('>', '&gt;'), send.threadId!, 'authuser=me%40studio.test#all/73f', 'Dec 24, 2026']) expect(html, words).toContain(words)
    await linked(['bravo'], { gmailId: null, threadId: null, messageId: null })
    html = (await go('companies', await idOf('bravo'))).split('Where it stands in the mailbox')[1]!
    expect(html.match(/Not known|Not given|—/g)!.length).toBeGreaterThanOrEqual(2)
    const v: CampaignView = await call('outreach.company.save', { id: null, input: { name: 'Zulu', domain: 'zulu.test' } }), own = v.companies.at(-1)!.id
    await call('outreach.sent.owner', { input: { companyId: own, at: '2026-12-24', basis: 'I sent it from the phone' } })
    html = plain(await go('companies', own))
    for (const words of ['Letter sent, by your word', 'I sent it from the phone']) expect(html).toContain(words)
    expect(plain(await go('companies'))).toContain('Sent by your word')
  })

  it('shows what is watched, how and up to when, with checking, pausing and resuming at hand, and the choice about another check (033.1)', async () => {
    await linked()
    await call('outreach.watch', { input: { enabled: true, intervalHours: 2, timezone: 'America/Chicago' } })
    await go('replies')
    let html = plain(await press('Check the mail now'))
    for (const words of [`Mailbox ${ME}`, 'Every 2 h', 'Time zone America/Chicago', 'Last attempt Dec 24, 2026', 'Last complete check Dec 24, 2026', 'Period that was read Dec 24, 2026', 'Next check Dec 24, 2026', 'Another check runs outside of the application', 'The application cannot turn it off. While both run, you may be told twice.']) expect(html).toContain(words)
    html = plain(await press('Pause'))
    expect(html).toMatch(/Next check Not planned/)
    expect((await view()).campaign.state).toBe('paused')
    await press('Resume')
    expect((await view()).campaign.state).toBe('active')
  })

  it('shows the former decision, its day and the reason of a correction in the words of the screen (034.6)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Our client needs a selector.')
    await run('outreach.check')
    await go('replies')
    await press('Confirm or correct')
    await type('What it is', 'auto')
    await type('Why you correct it', 'They only want to look')
    await submit()
    const id = (await view()).events[0]!.id
    await call('outreach.event.link', { id, companyId: null })
    const html = plain(await go('replies')).split('Corrected before')[1]!
    expect(html).toMatch(/alpha · Automatic reply/i)
    expect(html).toMatch(/Dec 24, 2026[^·]*alpha · Message of a person · Gave a task · They only want to look/i)
    expect(html).not.toContain('{')
  })

  it('tells what to do about a request for an example, a task, a refusal and a returned letter, by itself changing nothing (035.3)', async () => {
    const { letters } = await linked(['alpha', 'bravo', 'charlie', 'delta'])
    await call('outreach.brand', { input: { materials: [{ name: 'Mill', kind: 'working', url: 'https://studio.test/mill', note: '' }, { name: 'KEEPLOCAL', kind: 'local', url: '/Users/me/x', note: '' }] } })
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Could you send me an example?')
    mail.reply(letters[1]!, 'Our client needs a selector for a meeting.')
    mail.reply(letters[2]!, 'No, thank you.')
    mail.bounce(letters[3]!, 'failed')
    const v = await run('outreach.check'), refused = v.events.find((e) => e.labels.includes('refusal'))!
    await call('outreach.event.label', { id: refused.id, input: { kind: 'human', labels: ['refusal'], returnAt: null } })
    const html = await go('replies'), note = (id: string): string => html.split(`data-testid="outreach-${id}"`)[1]!.split('role="status"')[0]!
    expect(note('advice-example')).toContain('https://studio.test/mill')
    expect(note('advice-example')).not.toContain('KEEPLOCAL')
    expect(note('advice-example')).toContain('This is no task yet')
    for (const words of ['the one action the client should be able to do, the expected result and the date of the meeting', `/${ref.campaignId}/result`]) expect(note('advice-task')).toContain(words)
    expect(note('ended')).toContain('this attempt is closed')
    expect(note('advice-address')).toContain('The recipient is not changed by itself.')
    expect((await view()).companies.map((c) => c.contacts[0]!.email)).toEqual(v.companies.map((c) => c.contacts[0]!.email))
    await go('result')
    const form = await press('Write down a task')
    for (const label of ['The one action the client should be able to do', 'Expected result', 'Date of the meeting']) expect(form).toContain(label)
  })

  it('shows in the common inbox the campaign, company, time, kind and meaning, with ways to the card and to the thread (035.1)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Could you send me an example? KEEPWORDS', { gmailId: '1855' })
    await run('outreach.check')
    const items: InboxEvent[] = await call('outreach.inbox')
    const html = renderToStaticMarkup(createElement(CompaniesList, { productId: ref.productId, items })), id = await idOf('alpha')
    for (const words of ['Prototype', 'alpha', 'Dec 24, 2026', 'Message of a person', 'Asks for an example', 'By rules', `/${ref.campaignId}/companies?company=${id}`, '#all/73f']) expect(html, words).toContain(words)
    expect(html).not.toContain('KEEPWORDS')
    expect(english(html)).toEqual([])
  })
})
