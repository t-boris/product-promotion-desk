import { describe, expect, it } from 'vitest'
import { communityAddress, excludedBy, excludedPlace, maybeExcluded } from './search-places'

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
  it('knows when an address does not tell the part of the site, and reads the community a page names', () => {
    const ban = ['reddit.com/r/parenting', 'forum.test/parents']
    for (const url of ['https://reddit.com/comments/1', 'https://redd.it/1', 'https://forum.test/threads/1']) expect(maybeExcluded(url, ban), url).toBe(true)
    for (const url of ['https://reddit.com/r/miami/comments/1', 'https://other.test/comments/1']) expect(maybeExcluded(url, ban), url).toBe(false)
    expect(maybeExcluded('https://reddit.com/Parenting', ban, true)).toBe(true)
    expect(maybeExcluded('https://forum.test/news', ban, true)).toBe(false)
    const page = 'https://www.reddit.com/comments/1'
    for (const name of ['r/Parenting', '/r/Parenting', 'reddit.com/r/Parenting', 'https://old.reddit.com/r/Parenting/']) expect(excludedBy(communityAddress(name, page)!, ban), name).toBe('reddit.com/r/parenting')
    for (const name of [null, '', 'a group for parents', 'https://reddit.com/', 'https://other.test/r/parenting']) expect(communityAddress(name, page)).toBeNull()
  })
})
