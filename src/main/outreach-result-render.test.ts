// What the requirements promise the owner to see and press about the result (REQ-036, REQ-037): the whole screen of a campaign is drawn, a press goes to the core, and
// the screen is drawn again.

// The fixture comes first: it puts the stand-ins in place before the screen is loaded.
import { DAY, HOUR, call, clock, go, idOf, letter, linked, mail, plain, press, run, save, shared, submit, t, type, view } from './outreach-render-fixture'
import { describe, expect, it } from 'vitest'


describe('the result (REQ-036, REQ-037)', () => {
  it('opens every number of the path to its records, counts answers over the letters of the chosen days, and says "no data" for none (036.2, 036.3, 036.4)', async () => {
    const { letters } = await linked()
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Sounds interesting.', { subject: 'Re: hello' })
    await run('outreach.check')
    const id = await idOf('alpha')
    await save('trial', id, { action: 'Change two values', meetingAt: '2026-12-30', confirmed: true })
    await save('step', id, { kind: 'shown', at: '2026-12-24', source: 'A call' })
    for (const [title, project] of [['One', 'Mill'], ['Two', 'Mill'], ['Three', 'Lathe']]) {
      const v = await save('order', id, { title, payer: 'Alpha', project, kind: 'paid', at: title === 'One' ? '2026-12-22' : '2026-12-24', deliveredAt: '2026-12-22' })
      await save('payment', null, { orderId: v.orders.find((o) => o.title === title)!.id, amount: 100, at: '2026-12-24' })
    }
    let html = await go('result')
    const funnel = html.split('data-testid="outreach-funnel"')[1]!.split('</table>')[0]!, rows = funnel.split('<tr>').slice(2).map(plain)
    expect(rows).toHaveLength(6)
    for (const [i, words] of [['To alpha', 'To bravo', 'To charlie'], ['Re: hello', 'Message of a person'], ['Change two values'], ['A call'], ['One · Mill', 'Three · Lathe'], ['Two · Mill', 'Three · Lathe']].entries()) for (const w of words) expect(rows[i], w).toContain(w)
    expect(rows[5]).not.toContain('One ·')
    expect(plain(html)).toContain('Companies that answered, of those written to: 1 / 3 (33%)')
    for (const words of ['The same project again', 'Another project of the same payer', 'no company has 30 full days behind it yet', 'Their 30 days are not over yet:', 'Delivery and opening of a letter are not known']) expect(plain(html)).toContain(words)
    html = await type('Letters sent from', '2026-12-25')
    expect(plain(html)).toContain('of those written to: No data')
  })

  it('shows what is left before and after the owner’s own time, tasks with and without a person, and the unknown as unknown (036.20)', async () => {
    const f = (value: number, basis = 'fact'): object => ({ value, basis }), minutes = Object.fromEntries(['acquisition', 'onboarding', 'clarification', 'review', 'rework'].map((p) => [p, f(12, 'estimate')]))
    await save('cost', null, { task: 'Selector', currency: 'USD', revenue: f(100), machine: f(2), fixes: f(3), minutes, hourRate: 60, human: true })
    await save('cost', null, { task: 'Alone', currency: 'USD', revenue: f(10), machine: { value: null, basis: 'unknown' }, fixes: f(0), minutes, hourRate: 60, human: false })
    const html = await go('result'), cost = plain(html.split('Cost of one task').slice(1).join(' '))
    expect(cost).toContain('95')
    expect(cost).toContain('35')
    expect(cost).toMatch(/Estimate/i)
    expect(cost).toMatch(/Not known/)
    expect(cost).toMatch(/Tasks with a person 1 By the machine alone 1/)
    const form = await press('Count a task')
    for (const label of ['Currency', 'Known', 'Estimate', 'Not known']) expect(form).toContain(label)
  })

  it('shows public pages, answers, actions and payments of a conclusion apart, with its objections, sources, gaps and versions (037.1)', async () => {
    mail.missing = ['spam']
    await letter()
    await linked(['bravo'])
    await save('query', null, { query: 'q' })
    t.engine.on('outreach.search', () => JSON.stringify({ findings: [{ url: 'https://forum.test/for', title: 'A', sourceType: 'discussion', summary: 'They pay.', facts: ['paid'], stance: 'for', read: 'full' }, { url: 'https://forum.test/no', title: 'B', sourceType: 'discussion', summary: 'They do not.', facts: ['refused'], stance: 'against', read: 'full' }] }))
    await run('outreach.search')
    await run('outreach.check')
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'Too early', next: 'Wait', factor: '' } })
    const html = await go('result'), based = plain(html.split('What it was based on')[1]!)
    for (const words of ['Saved on Dec 24, 2026', 'Mail that was read Dec 24, 2026', 'Cannot be read', 'Segment', 'Versions of the offer', 'Versions of the letters that were sent', 'Groups', 'Reserve', 'Left out', 'Criterion', 'Messages of people 0', 'Tasks 0', 'Showings 0', 'Payments 0', 'Public observations 2', 'They pay.', 'They do not.', 'not a control group']) expect(based, words).toContain(words)
    for (const url of ['https://forum.test/for', 'https://forum.test/no']) expect(html).toContain(url)
    for (const words of ['Too early', 'Other explanations', 'delivery is not known']) expect(plain(html)).toContain(words)
  })

  it('names what to check when nobody answered, asks for what is missing when there is only interest, and one factor with a group (037.5)', async () => {
    const { letters } = await linked()
    await run('outreach.check')
    const silence = plain((await go('result')).split('data-testid="outreach-silence"')[1]!)
    for (const words of ['Was the mail read completely', 'Are the addresses right', 'Was it a good time', 'Is the offer clear', 'Does the letter speak about them', 'Change one of these for the next test, not all of them.']) expect(silence).toContain(words)
    await press('Write down a decision')
    await type('Decision', 'change')
    await type('Grounds', 'Nobody answered')
    let html = await type('What happens next, or why it ends here', 'Five more')
    for (const words of ['The one thing to change', 'Companies the next test is compared with']) expect(html).toContain(words)
    expect(shared.fields.get('The one thing to change')).toHaveLength(1)
    await submit()
    expect((await view()).snapshots).toEqual([])
    await type('Companies the next test is compared with', 'Agencies in Texas')
    await submit()
    expect((await view()).snapshots[0]!.decision).toMatchObject({ kind: 'change', factor: 'The type of company', group: 'Agencies in Texas' })
    clock.advance(HOUR)
    mail.reply(letters[0]!, 'Sounds interesting.')
    await run('outreach.check')
    html = plain(await go('result'))
    expect(html).toContain('Ask what they still need to show it to their client')
    expect(html).toContain('one case shows no cause')
    expect(html).not.toContain('Nobody answered: what to check')
  })

  it('marks a conclusion out of date with what differs, and keeps the earlier ones and the decision in sight (037.7)', async () => {
    const { letters } = await linked()
    await run('outreach.check')
    await call('outreach.snapshot', { decision: { kind: 'continue', grounds: 'Too early to tell', next: 'Wait', factor: '' } })
    expect(await go('result')).not.toContain('outreach-stale')
    clock.advance(DAY)
    mail.reply(letters[0]!, 'Sounds interesting.')
    await run('outreach.check')
    let html = await go('result')
    const stale = plain(html.split('data-testid="outreach-stale"')[1]!.split('</table>')[0]!)
    expect(stale).toContain('The earlier one and your decision are kept as they were.')
    expect(stale).toMatch(/Then Now .*Companies that answered 0 1/)
    html = await press('Save the new conclusion')
    expect(html).not.toContain('outreach-stale')
    expect((await view()).snapshots).toHaveLength(2)
    expect(plain(html)).toContain('Too early to tell')
  })

  it('shows the whole export before it is saved, and says where it was saved only when a file was chosen (037.15)', async () => {
    let chosen: string | null = null
    Object.assign(t.core, { mediaTools: { save: async () => chosen } })
    await linked()
    await go('result')
    const shown = await press('Show what is exported'), { text } = await call('outreach.export.text') as { text: string }
    expect(plain(shown.split('data-testid="outreach-export-shown">')[1]!.split('</pre>')[0]!).trim()).toBe(plain(text).trim())
    expect(plain(shown)).toContain('This is all the file will hold.')
    expect(plain(await press('Export without personal data'))).not.toContain('Saved to')
    chosen = '/brand/campaign.md'
    expect(plain(await press('Export without personal data'))).toContain('Saved to /brand/campaign.md')
  })
})
