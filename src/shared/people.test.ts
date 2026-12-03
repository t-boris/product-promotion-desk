import { describe, expect, it } from 'vitest'
import { emptyPerson, handleKey, namesNobody, personChanged, profileUrlOf, shownPeople, usableTestimonial, type Person } from './people'

const person = (over: Partial<Person>): Person => ({ id: 'p', productId: 'x', ...emptyPerson(), handle: 'someone', origin: 'owner', profileUrl: '', firstSeenAt: null, lastSeenAt: null, lastKind: '', times: 0, follows: false, followedAt: null, names: [], createdAt: '', updatedAt: '', ...over })

describe('people: the plain rules', () => {
  it('filters by what is owed and by testimonials, and searches the notes', () => {
    const people = [person({ id: 'a', handle: 'u/moon_reader', owed: 'Send the guide' }), person({ id: 'b', handle: '@clay', testimonial: 'Loved it', note: 'met at a fair' }), person({ id: 'c' })]
    expect(shownPeople(people, 'all', '').map((p) => p.id)).toEqual(['a', 'b', 'c'])
    expect(shownPeople(people, 'owed', '').map((p) => p.id)).toEqual(['a'])
    expect(shownPeople(people, 'testimonials', '').map((p) => p.id)).toEqual(['b'])
    expect(shownPeople(people, 'all', ' FAIR ').map((p) => p.id)).toEqual(['b'])
  })

  it('calls a testimonial usable only with permission given, and knows an edited form', () => {
    expect(usableTestimonial({ testimonial: 'Loved it', permission: 'asked' })).toBe(false)
    expect(usableTestimonial({ testimonial: 'Loved it', permission: 'given' })).toBe(true)
    expect(usableTestimonial({ testimonial: ' ', permission: 'given' })).toBe(false)
    expect(personChanged({ ...emptyPerson(), handle: ' a ' }, { ...emptyPerson(), handle: 'a' })).toBe(false)
    expect(personChanged({ ...emptyPerson(), handle: 'a', owed: 'x' }, { ...emptyPerson(), handle: 'a' })).toBe(true)
  })

  it('knows one handle in its spellings', () => {
    expect(['u/Moon_Reader', ' /u/moon_reader ', '@MOON_READER', 'moon_reader', 'U/Moon_Reader'].map(handleKey)).toEqual(Array(5).fill('moon_reader'))
    expect(handleKey('Jane Doe')).toBe('jane doe')
    expect(handleKey(' @ ')).toBe('')
  })

  it('makes the address of a profile where the platform and the handle give it, and none otherwise', () => {
    expect(profileUrlOf('instagram', '@clay.pots')).toBe('https://www.instagram.com/clay.pots/')
    expect(profileUrlOf('threads', '@clay.pots')).toBe('https://www.threads.net/@clay.pots')
    expect(profileUrlOf('reddit', 'u/Moon_Reader')).toBe('https://www.reddit.com/user/Moon_Reader')
    expect(profileUrlOf('x', '@clay')).toBe('https://x.com/clay')
    // Facebook shows a name, not a handle; a site that is not listed has no rule; a name with a space is no handle.
    expect(profileUrlOf('facebook', 'Jane Doe')).toBe('')
    expect(profileUrlOf('facebook', 'jane')).toBe('')
    expect(profileUrlOf('fake', 'jane')).toBe('')
    expect(profileUrlOf('instagram', 'Jane Doe')).toBe('')
    expect(profileUrlOf('x', 'a/../b')).toBe('')
    expect(profileUrlOf('reddit', '')).toBe('')
  })

  it('tells an author that names nobody', () => {
    for (const author of ['', '  ', '[deleted]', '[removed]', 'Somebody on Instagram', 'Somebody on Facebook', 'Somebody on Threads', 'Somebody on X', 'someone', 'Anonymous']) expect(namesNobody(author)).toBe(true)
    for (const author of ['@clay', 'Jane Doe', 'somebody_real']) expect(namesNobody(author)).toBe(false)
  })
})

describe('a platform\'s own robot is nobody', () => {
  it('skips AutoModerator, in any case, and no person whose name only resembles it', async () => {
    const { namesNobody } = await import('./people')
    expect(namesNobody('AutoModerator')).toBe(true)
    expect(namesNobody('u/automoderator')).toBe(true)
    expect(namesNobody('AutoModerator_fan')).toBe(false)
    expect(namesNobody('moon_reader')).toBe(false)
  })
})
