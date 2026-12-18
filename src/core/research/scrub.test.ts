// What research may keep or show of a stranger's words (DEC-066; REQ-019 criterion 6, REQ-021 criterion 6).

import { describe, expect, it } from 'vitest'
import { EVIDENCE_LIMITS } from '../../shared/research'
import { CONTACT, DATE, LINK, NAME, PLACE, childNames, isResearchTask, researchExcerpt, scrubDiagnostic, scrubOwnText, scrubText, unresolvedCue } from './scrub'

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
    ['Our daughter Emma and her brother Jack', `Our daughter ${NAME} and her brother ${NAME}`],
    ['my son Liam and his little sister Zoe came', `my son ${NAME} and his little sister ${NAME} came`],
    ['my twins Ava and Ben and their brother Max', `my twins ${NAME} and ${NAME} and their brother ${NAME}`],
    ['mi hija Sofía y su hermano Mateo', `mi hija ${NAME} y su hermano ${NAME}`],
    ['Liam, our son, hated the clown', `${NAME}, our son, hated the clown`],
    ['We planned Emma\'s 5th birthday at home', `We planned ${NAME}'s 5th birthday at home`],
    ['Zoe turned 7 last spring', `${NAME} turned 7 last spring`],
    ['the twins, who are called Ava and Ben', `the twins, who are called ${NAME} and ${NAME}`],
    ['my son liam wanted to play with Liam', `my son ${NAME} wanted to play with ${NAME}`],
    ['our triplets, zoe, Ava, and BEN, joined in', `our triplets, ${NAME}, ${NAME}, and ${NAME}, joined in`],
    ['Сына зовут Миша, ему пять', `Сына зовут ${NAME}, ему пять`],
    ['наша дочка Аня плакала', `наша дочка ${NAME} плакала`],
    // R110: a lower-case name the closed list knows, directly after a possessive and a word for a child, in a line whose capitals mean something
    ['My son liam loved it', `My son ${NAME} loved it`],
    ['Our daughter emma loves the pool', `Our daughter ${NAME} loves the pool`],
    ['I paid for it. My 5yo son noah wanted a bounce house', `I paid for it. My 5yo son ${NAME} wanted a bounce house`],
    ['Mi hijo mateo eligió el salón', `Mi hijo ${NAME} eligió el salón`],
    ['Мой сын миша выбрал клоуна', `Мой сын ${NAME} выбрал клоуна`],
    ['Нашей дочке маше понравилось', `Нашей дочке ${NAME} понравилось`],
    ['My twins liam and noah had fun', `My twins ${NAME} and ${NAME} had fun`],
    ["We booked it. My son don't mind, my daughter drew a picture", "We booked it. My son don't mind, my daughter drew a picture"],
    // R148: a given name that is also a month, directly after a word for a child or a naming word, with no day or year after it
    ['My daughter June turned 5', `My daughter ${NAME} turned 5`],
    ['my son (August) paid for a package', `my son (${NAME}) paid for a package`],
    ['We named her April', `We named her ${NAME}`],
    ['We booked it and named her april', `We booked it and named her ${NAME}`],
    ['Our daughter May loved the clown', `Our daughter ${NAME} loved the clown`],
    ['my daughter June and my son Liam', `my daughter ${NAME} and my son ${NAME}`],
    ['My daughter June turned 5. We booked it in June, and June was hot.', `My daughter ${NAME} turned 5. We booked it in June, and ${NAME} was hot.`]
  ])('%s', (text, expected) => expect(clean(text)).toBe(expected))

  it('keeps a month where it is a month, and what only looks like a name beside a word for a child (R148, R110)', () => {
    // A month with a day or a year after it is a date, not a name: the date goes, the sentence is not given a name.
    expect(clean('Our daughter June 5th birthday is booked')).toBe(`Our daughter ${DATE} birthday is booked`)
    expect(clean('My daughter, May 12 was her day')).toBe(`My daughter, ${DATE} was her day`)
    for (const kept of [
      'Our kids June through August camp', 'my son June to September', 'We had it in June, my daughter loved it', 'My son will go to the party', 'My son may come late',
      'My son loved it', 'My daughter really wanted a castle', 'my son max out the card', 'My son mark the date', 'My daughter drew a picture', 'My son rose to the occasion',
      'Our daughter turned 5 in March 2024 and we paid $300'
    ]) expect(clean(kept)).toBe(kept)
  })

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
    ['call 5555-1234 5555-5678', `call ${CONTACT} ${CONTACT}`],
    ['my numbers: 5555-1234 5555-5678 5555-9012', `my numbers: ${CONTACT} ${CONTACT} ${CONTACT}`],
    ['text 9123 4567 9123 4568 after 6', `text ${CONTACT} ${CONTACT} after 6`],
    ['9123 4567 9123 4568', `${CONTACT} ${CONTACT}`],
    ['reach me on +44 20 7946 0958 5555-1234', `reach me on ${CONTACT} ${CONTACT}`],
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

  // R29: a bare local number in two groups of four, with no word beside it, was kept to spare price ranges.
  it('removes a local number written in two groups of four, and keeps a range beside a word for money and two years', () => {
    expect(clean('9123 4567')).toBe(CONTACT)
    expect(clean('9123.4567')).toBe(CONTACT)
    expect(clean('It cost 9123 4567 in total')).toBe(`It cost ${CONTACT} in total`)
    expect(clean('Reach the planner on 9123 4567 after 6')).toBe(`Reach the planner on ${CONTACT} after 6`)
    for (const kept of ['Paid 1500 2000 for the venue', 'budget 1500 2000', 'between 2019 2024', 'Paid 1500-2000', 'cost about 1500000']) expect(clean(kept)).toBe(kept)
  })

  it('reads numbers written one after another one by one (R149)', () => {
    // No telephone number has more than fifteen digits: a longer run is cut between its numbers and each number judged alone.
    expect(clean('call 5555-1234 5555-5678')).toBe(`call ${CONTACT} ${CONTACT}`)
    expect(clean('call 305-555-1212 305-555-1111')).toBe(`call ${CONTACT} ${CONTACT}`)
    expect(clean('9123 4567 9123 4568')).toBe(`${CONTACT} ${CONTACT}`)
    // Two ranges or two spans of years in a row are still not telephone numbers.
    for (const kept of ['between 2019 2024 2020 2021', 'paid 1500-2000 and then 2500-3000', 'Paid 1500-2000 2500-3000']) expect(clean(kept)).toBe(kept)
    expect(scrubText('reach 5555-1234 5555-5678', 500)).not.toMatch(/\d{4}/)
    expect(clean(`${'9'.repeat(30)}`)).toBe('9'.repeat(30))
    // A list of prices after one word for money stays a list.
    expect(clean('It cost 1500 2000 2500 3000')).toBe('It cost 1500 2000 2500 3000')
    expect(clean('Reach us at 5555 1234 or 5555 5678')).toBe(`Reach us at ${CONTACT} or ${CONTACT}`)
  })

  it('does not take the sibling of an adult, or a brother-in-law, for a child', () => {
    for (const kept of ['my wife and her brother Tom came to the party', 'my husband and his sister Anna paid', 'Our venue and her brother Jack']) expect(clean(kept)).toBe(kept)
    expect(clean('my son Liam and his brother-in-law Tom came')).toBe(`my son ${NAME} and his brother-in-law Tom came`)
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

// The reproductions of the review findings R48-R50 and R110-R112, sentence by sentence.
describe('a name is removed on positive evidence, in every place a name stands', () => {
  it.each([
    ['my 5yo son Liam loved it', `my 5yo son ${NAME} loved it`],
    ['my 5-year-old daughter Emma cried', `my 5-year-old daughter ${NAME} cried`],
    ['our newborn son Leo was colicky', `our newborn son ${NAME} was colicky`],
    ['my daughter Rose and son Will', `my daughter ${NAME} and son ${NAME}`],
    ['my eldest Sophie', `my eldest ${NAME}`],
    ['my youngest Emma', `my youngest ${NAME}`],
    ['my DD Emma', `my DD ${NAME}`],
    ['our LO Ben', `our LO ${NAME}`],
    ['Liam (my son)', `${NAME} (my son)`],
    ['Liam — my son — cried', `${NAME} — my son — cried`],
    ['my son (Liam)', `my son (${NAME})`],
    ['Liam is my son', `${NAME} is my son`],
    ['we named her Emma', `we named her ${NAME}`],
    ['We named our daughter Lily', `We named our daughter ${NAME}`],
    ['my daughter Mary Jane', `my daughter ${NAME} ${NAME}`],
    ['Liam (5) and Noah (3) came too', `${NAME} (5) and ${NAME} (3) came too`],
    ['Jane (age 6) came', `${NAME} (age 6) came`],
    ['Emma, 5, loved it', `${NAME}, 5, loved it`],
    ['A mother says Emma, who is five, enjoyed an inflatable', `A mother says ${NAME}, who is five, enjoyed an inflatable`],
    ['the boy, Max, cried', `the boy, ${NAME}, cried`],
    ['kids named Liam and noah', `kids named ${NAME} and ${NAME}`],
    ['mi hijo Mateo', `mi hijo ${NAME}`],
    ['mi hija Sofía', `mi hija ${NAME}`],
    ['Sofía, de 5 años, lloró', `${NAME}, de 5 años, lloró`],
    ['la fiesta de Mateo fue cara', `la fiesta de ${NAME} fue cara`],
    ['день рождения Миши', `день рождения ${NAME}`],
    ['Мише исполнилось 5, Миша рад', `${NAME} исполнилось 5, ${NAME} рад`]
  ])('%s', (text, expected) => expect(clean(text)).toBe(expected))

  it.each([
    'kids menu was needed', 'my kids love pizza', "This year's birthday cost more than last year", 'Paid 1500-2000 per party', 'Reddit is full of ads',
    'all 12 may come', 'сын очень рад', 'kids activities were expensive', 'we planned a baby shower', 'kids love this', 'girls night out',
    'Kids love magicians; kids activities are the main cost.', 'The kids menu decided it', 'Parents of kids aged 5-10 pay $300',
    'Honestly, my son hated it', 'Yesterday my son went to a party', 'Pizza, my kids love', "Today is my son's birthday", "Saturday's party was loud",
    'Kids Birthday Party Ideas In Miami', 'Baby Shower Ideas', 'The kids Christmas party was at home', 'we had 15 guests all the way',
    '2 houses down the street', '2 visits to the dr', 'a 5 star place', 'a year ago 12 kids came', 'you may first want to ask',
    'I called 3 venues and paid 1500-2000', 'заплатили 1 500 000 рублей за праздник', 'Paid 1500-2000 3 times', 'Instagram: great for ads',
    'my Instagram feed is full of ideas', 'the ig post was nice', 'text me at work', 'Reddit 2024 trends', 'Facebook account was hacked',
    'the venue is 5 years old', 'birthday party on the 2nd floor', '3/4 of the kids came', 'her birthday was the first time we hired help',
    'birthday party for 12 kids', 'born in 2019', 'The birthday party cost 400', 'They never called me back', 'kids aged 3-5 and 6-8',
    'my son turned 5 in May', 'He is 5 years old', 'сыну 5 лет, день рождения дома', 'my daughter and I went', 'cost about 1500000'
  ])('leaves an ordinary sentence as it is: %s', (text) => {
    expect(clean(text)).toBe(text)
    expect(unresolvedCue(text, 'field')).toBe(false)
  })

  it('removes a word from the other fields only when it was a name', () => {
    expect(childNames('my kids love pizza')).toEqual([])
    expect(childNames('kids menu was needed')).toEqual([])
    expect(childNames('My son Will loved it')).toEqual(['Will'])
    expect(clean('we will come and Will will too', ['Will'])).toBe(`we will come and ${NAME} will too`)
  })
})

describe('contacts, addresses and birthdays in the forms the reviews listed', () => {
  it.each([
    ['find me on insta: mia_mom22', `find me on ${CONTACT}`],
    ['my insta is mia_mom22', `my ${CONTACT}`],
    ['snap me: coolmom', CONTACT],
    ['tg: anna_k', CONTACT],
    ['tg: janedoe', CONTACT],
    ['ig janedoe', CONTACT],
    ['email john dot doe at gmail dot com', `email ${CONTACT}`],
    ['contact given as jane at gmail dot com and insta: jane_doe', `contact given as ${CONTACT} and ${CONTACT}`],
    ['linktr.ee/janedoe', LINK],
    ['mi número es 5551234', `mi número es ${CONTACT}`],
    ['PO Box 1234, Miami', `${PLACE}, Miami`],
    ['our address: 45 Ocean Dr Miami FL 33139', `our address: ${PLACE}`],
    ['123 Calle Ocho', PLACE],
    ['улица Ленина 5', PLACE],
    ['she was born March 2019 on the 3rd', `she was born March 2019 on ${DATE}`],
    ['his birthday is March third', `his birthday is ${DATE}`],
    ['his birthday is the 14th', `his birthday is ${DATE}`],
    ['born March fourteenth 2019', `born ${DATE}`],
    ['born 3/14', `born ${DATE}`],
    ['birthday 3/14', `birthday ${DATE}`],
    ['su cumpleaños es el 14', `su cumpleaños es ${DATE}`],
    ['родился 14-го', `родился ${DATE}`]
  ])('%s', (text, expected) => expect(clean(text)).toBe(expected))
})

describe('what the rules cannot decide is reported, not guessed', () => {
  it.each([
    ['my insta is the same as my name', 'field'], ['my number is five five five', 'field'], ['my email is jane at gmail', 'field'],
    ['my son liam loved it', 'quote'], ['MY SON LIAM LOVED IT', 'quote'], ['My Son Liam Turned Five', 'title'], ['her name is ava', 'quote'], ['liam (5) came too', 'quote']
  ] as const)('%s', (text, part) => expect(unresolvedCue(clean(text), part)).toBe(true))

  it('reports a lower-case word where a child\'s name stands after "my son" in a stranger\'s own words, when no list knows it and it is no ordinary word (R110)', () => {
    for (const text of ['My son kaedyn loved it', 'Our daughter zuzanna had fun', 'We loved it. My son jaxxon asked for more', 'My eldest kaedyn hated the clown', 'my DD zaylee cried']) {
      expect(clean(text)).toBe(text)
      expect(unresolvedCue(clean(text), 'quote')).toBe(true)
      expect(unresolvedCue(clean(text), 'title')).toBe(true)
      // The reader's own words are not judged by this rule: a summary or a field keeps what the reader wrote.
      expect(unresolvedCue(clean(text), 'field')).toBe(false)
    }
  })

  it('does not report the ordinary words of a sentence about a child, or a name that was removed (R110)', () => {
    for (const text of [
      'My son loved it', 'My daughter really wanted a castle', 'My son will go to the party', 'My son goes to school and my daughter enjoys it', "My son didn't like the clown",
      'The venue was great. My daughter attends dance class', 'My son and I booked it', 'My son is 5 and my daughter turned 3', 'My daughter said yes', 'My son who is shy hid',
      'My son liam loved it', 'My daughter June turned 5'
    ]) {
      expect(unresolvedCue(clean(text), 'quote')).toBe(false)
      expect(unresolvedCue(clean(text), 'title')).toBe(false)
    }
    // A line in lower case only keeps the rule it already had: any word in a name's place is a suspicion.
    expect(unresolvedCue(clean('my son loved it'), 'quote')).toBe(true)
  })

  it('leaves a value from which the personal data was removed, and an ordinary lower-case quote', () => {
    for (const text of ['my insta is mia_mom22', 'find me on Instagram as jane.doe', 'my son Liam loved it', 'born 3/14', 'kids menu was needed', 'my kids love pizza', 'we booked a small venue']) {
      expect(unresolvedCue(clean(text), 'quote')).toBe(false)
    }
  })
})

describe('the owner\'s own plan', () => {
  it('is kept as typed, except the name of a child the words themselves identify', () => {
    const plan = 'Call venue at 305-555-1234 on March 14 and post in r/Miami via u/our_brand'
    expect(scrubOwnText(plan, 2000)).toBe(plan)
    for (const line of ['Offer a kids menu package; my kids love pizza so start there', 'Parents of kids aged 5-10 pay $300', 'The kids menu decided it']) expect(scrubOwnText(line, 2000)).toBe(line)
    expect(scrubOwnText('My son Toby asked for kids dance classes.', 2000)).toBe(`My son ${NAME} asked for kids dance classes.`)
    expect(scrubOwnText('Ask Toby again on March 14', 2000, { names: ['Toby'] })).toBe(`Ask ${NAME} again on March 14`)
    expect(scrubOwnText(null, 10)).toBe('')
  })
})
