// What research may keep or show of a stranger's words (DEC-066; REQ-019 criterion 6, REQ-021 criterion 6).

import { describe, expect, it } from 'vitest'
import { EVIDENCE_LIMITS } from '../../shared/research'
import { CONTACT, DATE, LINK, NAME, PLACE, childNames, isResearchTask, researchExcerpt, scrubDiagnostic, scrubText } from './scrub'

const clean = (text: string, names: string[] = []): string => scrubText(text, 500, { names })

describe('children\'s names', () => {
  it.each([
    ['my daughter (Sophia) paid for a package', `my daughter (${NAME}) paid for a package`],
    ['My son Will turned 5 and Will liked it', `My son ${NAME} turned 5 and ${NAME} liked it`],
    ['Mi hija Sofía eligió un salón', `Mi hija ${NAME} eligió un salón`],
    ['mi hijo pequeño se llama Mateo', `mi hijo pequeño se llama ${NAME}`],
    ['My son Liam wanted a bounce house', `My son ${NAME} wanted a bounce house`],
    ['our daughter, Emma-Rose, cried', `our daughter, ${NAME}, cried`],
    ['Our 5yo Mia loved it', `Our 5yo ${NAME} loved it`],
    ['a 6 year old named Noah', `a 6 year old named ${NAME}`],
    ['my 5yo son Liam', `my 5yo son ${NAME}`],
    ['my 5 y.o. son Liam', `my 5 y.o. son ${NAME}`],
    ['my 5 year old son Liam', `my 5 year old son ${NAME}`],
    ['my 5-year-old daughter Emma', `my 5-year-old daughter ${NAME}`],
    ['our newborn son Leo', `our newborn son ${NAME}`],
    ['twin boys Liam and Noah', `twin boys ${NAME} and ${NAME}`],
    ['baby girl Mia', `baby girl ${NAME}`],
    ['Liam, our son, hated the clown', `${NAME}, our son, hated the clown`],
    ['We planned Emma\'s 5th birthday at home', `We planned ${NAME}'s 5th birthday at home`],
    ['Zoe turned 7 last spring', `${NAME} turned 7 last spring`],
    ['the twins, who are called Ava and Ben', `the twins, who are called ${NAME} and ${NAME}`],
    ['my son liam wanted to play with Liam', `my son ${NAME} wanted to play with ${NAME}`],
    ['our triplets, zoe, Ava, and BEN, joined in', `our triplets, ${NAME}, ${NAME}, and ${NAME}, joined in`],
    ['Сына зовут Миша, ему пять', `Сына зовут ${NAME}, ему пять`],
    ['наша дочка Аня плакала', `наша дочка ${NAME} плакала`]
  ])('%s', (text, expected) => expect(clean(text)).toBe(expected))

  it('removes a name everywhere once the text gives it away, and the names the reader noticed', () => {
    expect(clean('My son Liam is shy. Liam hid, and LIAM cried.')).toBe(`My son ${NAME} is shy. ${NAME} hid, and ${NAME} cried.`)
    expect(clean('Will came late and we will rebook', ['will'])).toBe(`${NAME} came late and we will rebook`)
    expect(childNames('My kid And I went. Mom\'s birthday was fun. the boy was happy')).toEqual([])
    expect(clean('Offer kids dance classes and kids menu. Ask if kids enjoy parties.')).toBe('Offer kids dance classes and kids menu. Ask if kids enjoy parties.')
    expect(clean('Test a baby shower package with kids activities. Offer child care and baby toys.')).toBe('Test a baby shower package with kids activities. Offer child care and baby toys.')
  })
})

describe('contacts, addresses and dates', () => {
  it.each([
    ['DM me on Instagram partyplanner', `${CONTACT}`],
    ['call 305-555-1212 305-555-1111', `call ${CONTACT} ${CONTACT}`],
    ['write to maria at gmail dot com or maria arroba gmail punto com', `write to ${CONTACT} or ${CONTACT}`],
    ['vive en calle Serrano 17, piso 3', `vive en ${PLACE}`],
    ['mail me at Jane.Doe+party@example.co.uk please', `mail me at ${CONTACT} please`],
    ['send to jane (at) gmail.com or party [at] mail [dot] net', `send to ${CONTACT} or ${CONTACT}`],
    ['call 305-555-1234 or (305) 555 1234 or +1 305.555.1234', `call ${CONTACT} or ${CONTACT} or ${CONTACT}`],
    ['local number 555-1234', `local number ${CONTACT}`],
    ['phones 5551234, 9123 4567 and 123-45-67', `phones ${CONTACT}, ${CONTACT} and ${CONTACT}`],
    ['DM @party_mom or u/miami-dad on r/Miami', `DM ${CONTACT} or ${CONTACT} on r/Miami`],
    ['DM @jane-doe, IG: jane_doe or Discord jane#1234', `DM ${CONTACT}, ${CONTACT} or ${CONTACT}`],
    ['my Instagram is jane_doe, Telegram username party_jane, or my handle: jane_mom', `my ${CONTACT}, ${CONTACT}, or ${CONTACT}`],
    ['find me on Instagram as jane.doe', `find me on ${CONTACT}`],
    ['DM me on IG jane_doe', `DM me on ${CONTACT}`],
    ['see https://facebook.com/jane.doe?x=1 and www.janes-parties.com.', `see ${LINK} and ${LINK}`],
    ['see instagram.com/jane_doe, t.me/jane, or facebook.com/jane', `see ${LINK} ${LINK} or ${LINK}`],
    ['we live at 1250 NW 5th St, Apt 4B in Miami', `we live at ${PLACE} in Miami`],
    ['come to 77 Ocean Drive', `come to ${PLACE}`],
    ['deliver to 123 main st apt 4', `deliver to ${PLACE}`],
    ['живём на ул. Ленина, д. 5, кв. 12', `живём на ${PLACE}`],
    ['born 03/15/2019, party on 2024-03-16 and 15.03.24', `born ${DATE}, party on ${DATE} and ${DATE}`],
    ['born 2019/03/15, 2019.03.15 or 15-Mar-2019', `born ${DATE}, ${DATE} or ${DATE}`],
    ['nacida 15 de marzo de 2019, fiesta el 4 de abril', `nacida ${DATE}, fiesta el ${DATE}`],
    ['born March 15, 2019; party on the 16th of March', `born ${DATE}; party on the ${DATE}`],
    ['родилась 15 марта 2019 года', `родилась ${DATE}`]
  ])('%s', (text, expected) => expect(clean(text)).toBe(expected))

  it('retains a package price range but still removes an eight-digit local telephone number', () => {
    expect(clean('Offer Liam a package for 1500-2000 and ask if kids enjoy parties.', ['Liam']))
      .toBe(`Offer ${NAME} a package for 1500-2000 and ask if kids enjoy parties.`)
    expect(clean('Call 5555-1234 for a quote.')).toBe(`Call ${CONTACT} for a quote.`)
  })

  it('keeps what is not personal: money, counts, spans of years, a month with a year, a community', () => {
    const kept = 'We paid $1,200 for 25 kids in March 2024, 3 hours each way, between 2019-2024, 5 stars on r/Miami; it cost 1500 and took 2.5 hours; Paid 1500-2000'
    expect(clean(kept)).toBe(kept)
  })
})

describe('the form of what is kept', () => {
  it('is one plain bounded line, and running the rules again changes nothing', () => {
    const raw = `**My son Liam** (born 03/15/2019)\n\n> call 305-555-1234 <b>now</b> [site](https://x.test/a) ${'word '.repeat(200)}`
    const once = scrubText(raw, 200)
    expect(once.length).toBeLessThanOrEqual(200)
    expect(once).not.toMatch(/[\n*<>]|Liam|2019|555|x\.test/)
    expect(scrubText(once, 200)).toBe(once)
    expect(scrubText(null, 200)).toBe('')
  })

  it('never leaves half of a contact at the cut', () => {
    const text = `${'a'.repeat(190)} jane.doe@example.com`
    expect(scrubText(text, 200)).not.toMatch(/jane|@/)
  })

  it('omits generic copies and bounds a diagnostic line, keeping only the source link asked for', () => {
    expect(researchExcerpt(`My daughter Emma said ${'x '.repeat(400)}`)).toBe('[source text omitted]')
    expect(researchExcerpt('y'.repeat(900))).toBe('[source text omitted]')
    expect(researchExcerpt('We booked a small venue.')).toBe('[source text omitted]')
    expect(researchExcerpt(researchExcerpt('We booked a small venue.'))).toBe('[source text omitted]')
    const source = 'https://reddit.com/comments/1abc234567890'
    const line = scrubDiagnostic(`Could not read ${source}: "my son Liam, call 305 555 1234, see https://facebook.com/jane"`, { keepLinks: [source] })
    expect(line).toBe(`Could not read ${source}: "my son ${NAME}, call ${CONTACT}, see ${LINK}"`)
    expect(scrubDiagnostic(new Error('x'.repeat(900)).message).length).toBeLessThanOrEqual(EVIDENCE_LIMITS.diagnostic)
    expect([isResearchTask('research.extract'), isResearchTask('agent.research')]).toEqual([true, false])
  })
})
