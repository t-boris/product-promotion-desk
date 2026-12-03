// The people the AI may record from a list: each by the link of their profile, and only a link a snapshot of the mission showed.
import { describe, expect, it } from 'vitest'
import { handleKey } from '../../shared/people'
import { PEOPLE_MAX_PER_CALL, profilesOn, readPeopleItems, type ShownProfile } from './audience'

const HOSTS = ['instagram.com']
const link = (name: string, href: string) => ({ ref: 'e1', role: 'link', name, href })

function shownFrom(platform: string, hosts: string[], elements: { role: string; name: string; href?: string }[]): Map<string, ShownProfile> {
  const shown = new Map<string, ShownProfile>()
  for (const profile of profilesOn(platform, hosts, elements)) if (!shown.has(handleKey(profile.handle))) shown.set(handleKey(profile.handle), profile)
  return shown
}

describe('profilesOn', () => {
  it('keeps the links of the channel\'s own site that stand for one person, and nothing else', () => {
    const found = profilesOn('instagram', HOSTS, [
      link('moon.reader', 'https://www.instagram.com/moon.reader/'),
      link('A post', 'https://www.instagram.com/p/Abc123/'),
      link('Elsewhere', 'https://evil.example/clay/'),
      { role: 'button', name: 'Follow', href: 'https://www.instagram.com/clay/' },
      link('Log out', 'https://www.instagram.com/accounts/logout/'),
      { role: 'link', name: 'No address' }
    ])
    expect(found).toEqual([{ handle: 'moon.reader', href: 'https://www.instagram.com/moon.reader/', name: 'moon.reader' }])
  })
})

describe('readPeopleItems', () => {
  const shown = shownFrom('instagram', HOSTS, [link('moon.reader', 'https://www.instagram.com/moon.reader/'), link('Clay', 'https://www.instagram.com/clay_9/')])

  it('takes a person by the link that was shown: the handle comes from the link, never from the name the AI typed', () => {
    const read = readPeopleItems([{ name: 'Totally Somebody Else', profileUrl: 'https://www.instagram.com/moon.reader/?hl=en' }], shown, 'instagram', HOSTS)
    expect(read).toEqual({ people: [{ handle: 'moon.reader', profileUrl: 'https://www.instagram.com/moon.reader/' }], refused: [] })
  })

  it('refuses a person whose link no snapshot showed, however real the address looks', () => {
    const read = readPeopleItems([{ name: 'ghost', profileUrl: 'https://www.instagram.com/ghost_user/' }, { name: 'clay', profileUrl: 'https://www.instagram.com/clay_9' }], shown, 'instagram', HOSTS)
    expect(read).toMatchObject({ people: [{ handle: 'clay_9' }], refused: [expect.stringContaining('Person 1: no browser_snapshot of this mission listed a link to that profile')] })
  })

  it('refuses another site, an address that is no profile, a missing address and what is not an object', () => {
    const read = readPeopleItems(
      [{ name: 'x', profileUrl: 'https://evil.example/moon.reader/' }, { name: 'x', profileUrl: 'https://www.instagram.com/p/Abc123/' }, { name: 'x' }, 'moon.reader', { name: 'x', profileUrl: 'javascript:alert(1)' }],
      shown,
      'instagram',
      HOSTS
    )
    expect(read).toMatchObject({ people: [] })
    const refused = 'refused' in read ? read.refused : []
    expect(refused).toHaveLength(5)
    expect(refused[0]).toContain('must be a profile on instagram.com')
    expect(refused[1]).toContain('not the page of one person')
    expect(refused[2]).toContain('profileUrl is missing')
    expect(refused[3]).toContain('not an object')
  })

  it('counts a person named twice in one call once', () => {
    const read = readPeopleItems([{ profileUrl: 'https://www.instagram.com/clay_9/' }, { profileUrl: 'https://www.instagram.com/Clay_9' }], shown, 'instagram', HOSTS)
    expect(read).toMatchObject({ people: [{ handle: 'clay_9' }], refused: [] })
  })

  it('takes an empty list (the end of a list is said with one), at most forty people in a call, and nothing that is not a list', () => {
    expect(readPeopleItems([], shown, 'instagram', HOSTS)).toEqual({ people: [], refused: [] })
    expect(readPeopleItems(Array.from({ length: PEOPLE_MAX_PER_CALL + 1 }, () => ({ profileUrl: 'https://www.instagram.com/clay_9/' })), shown, 'instagram', HOSTS)).toMatchObject({ error: expect.stringContaining('At most 40 people') })
    expect(readPeopleItems('moon.reader', shown, 'instagram', HOSTS)).toMatchObject({ error: expect.stringContaining('people must be a list') })
  })

  it('names a Facebook person by the text the page gave their link, and keeps the link', () => {
    const fb = shownFrom('facebook', ['facebook.com'], [{ role: 'link', name: '', href: 'https://www.facebook.com/profile.php?id=100012345678901' }, { role: 'link', name: 'Anna Smith', href: 'https://www.facebook.com/anna.smith.12' }])
    const read = readPeopleItems([{ name: 'Made Up', profileUrl: 'https://www.facebook.com/anna.smith.12' }, { name: 'Typed Name', profileUrl: 'https://www.facebook.com/profile.php?id=100012345678901' }], fb, 'facebook', ['facebook.com'])
    expect(read).toEqual({
      people: [
        { handle: 'Anna Smith', profileUrl: 'https://www.facebook.com/anna.smith.12' },
        // A link with no text: the number of the address, never the name the AI typed.
        { handle: '100012345678901', profileUrl: 'https://www.facebook.com/profile.php?id=100012345678901' }
      ],
      refused: []
    })
  })
})
