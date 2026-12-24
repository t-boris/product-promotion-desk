import { describe, expect, it } from 'vitest'
import { excludedBy, excludedPlace } from './search-places'

describe('places of a search plan', () => {
  it('stores an excluded place as a site address and refuses words', () => {
    expect(excludedPlace(' https://www.Reddit.com/ ')).toBe('reddit.com')
    expect(excludedPlace('reddit.com/r/Parenting/')).toBe('reddit.com/r/parenting')
    for (const words of ['форумы для мам', 'reddit', '', 'localhost', 'https://user:pw@site.test', 'ftp://site.test', null]) expect(excludedPlace(words)).toBeNull()
  })
  it('covers the site, its subdomains and its other addresses, and nothing that only looks like it', () => {
    const ban = ['reddit.com']
    for (const url of ['https://old.reddit.com/r/a/comments/1/x/', 'https://redd.it/abc', 'https://WWW.reddit.com/?a=1', `https://reddit.com/${'a'.repeat(400)}`]) expect(excludedBy(url, ban)).toBe('reddit.com')
    for (const url of ['https://notreddit.com/a', 'https://reddit.com.evil.test/', 'https://blog.test/reddit.com', 'not an address']) expect(excludedBy(url, ban)).toBeNull()
  })
  it('bans only the named part of a site', () => {
    const ban = ['reddit.com/r/parenting']
    expect(excludedBy('https://www.reddit.com/r/Parenting/comments/1/x', ban)).toBe('reddit.com/r/parenting')
    expect(excludedBy('https://www.reddit.com/r/parentingteens/comments/1/x', ban)).toBeNull()
  })
})
