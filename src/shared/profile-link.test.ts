// Who an address of a profile stands for: the people the AI reads off a list are named by the link of their profile, never by what the AI typed.
import { describe, expect, it } from 'vitest'
import { handleFromProfileUrl } from './people'

describe('handleFromProfileUrl', () => {
  it('reads an Instagram profile, and no other page of Instagram', () => {
    expect(handleFromProfileUrl('instagram', 'https://www.instagram.com/moon.reader/')).toBe('moon.reader')
    expect(handleFromProfileUrl('instagram', 'https://instagram.com/Clay_9?hl=en')).toBe('Clay_9')
    for (const other of ['https://www.instagram.com/p/Abc123/', 'https://www.instagram.com/explore/', 'https://www.instagram.com/moon.reader/followers/', 'https://www.instagram.com/', 'https://evil.example/moon.reader/', 'javascript:alert(1)', 'not an address']) {
      expect(handleFromProfileUrl('instagram', other)).toBeNull()
    }
  })

  it('reads a Threads profile by its @name', () => {
    expect(handleFromProfileUrl('threads', 'https://www.threads.net/@moon.reader')).toBe('moon.reader')
    expect(handleFromProfileUrl('threads', 'https://www.threads.com/@clay/')).toBe('clay')
    expect(handleFromProfileUrl('threads', 'https://www.threads.net/@clay/post/Abc')).toBeNull()
    expect(handleFromProfileUrl('threads', 'https://www.threads.net/search')).toBeNull()
  })

  it('reads a Facebook profile by its name in the address or by the number of profile.php', () => {
    expect(handleFromProfileUrl('facebook', 'https://www.facebook.com/anna.smith.12')).toBe('anna.smith.12')
    expect(handleFromProfileUrl('facebook', 'https://www.facebook.com/profile.php?id=100012345678901&sk=about')).toBe('100012345678901')
    for (const other of ['https://www.facebook.com/groups/astro', 'https://www.facebook.com/profile.php', 'https://www.facebook.com/profile.php?id=abc', 'https://www.facebook.com/watch', 'https://www.facebook.com/anna/posts/1', 'https://www.facebook.com/story.php']) {
      expect(handleFromProfileUrl('facebook', other)).toBeNull()
    }
  })

  it('reads an X profile, a Reddit user and a Pinterest profile', () => {
    expect(handleFromProfileUrl('x', 'https://x.com/moon_reader')).toBe('moon_reader')
    expect(handleFromProfileUrl('x', 'https://twitter.com/moon_reader')).toBe('moon_reader')
    expect(handleFromProfileUrl('x', 'https://x.com/home')).toBeNull()
    expect(handleFromProfileUrl('x', 'https://x.com/moon_reader/status/1')).toBeNull()
    expect(handleFromProfileUrl('reddit', 'https://www.reddit.com/user/Moon_Reader/')).toBe('Moon_Reader')
    expect(handleFromProfileUrl('reddit', 'https://old.reddit.com/u/Moon_Reader')).toBe('Moon_Reader')
    expect(handleFromProfileUrl('reddit', 'https://www.reddit.com/r/astrology')).toBeNull()
    expect(handleFromProfileUrl('pinterest', 'https://www.pinterest.com/natalmystic/')).toBe('natalmystic')
    expect(handleFromProfileUrl('pinterest', 'https://www.pinterest.co.uk/natalmystic')).toBe('natalmystic')
    expect(handleFromProfileUrl('pinterest', 'https://www.pinterest.com/pin/123/')).toBeNull()
    expect(handleFromProfileUrl('pinterest', 'https://www.pinterest.com/natalmystic/natal-charts/')).toBeNull()
  })

  it('takes the last part of the path on a site it has no rule for', () => {
    expect(handleFromProfileUrl('forum', 'https://forum.example/members/ann-lee')).toBe('ann-lee')
    expect(handleFromProfileUrl('forum', 'https://forum.example/@ann')).toBe('ann')
    expect(handleFromProfileUrl('forum', 'https://forum.example/')).toBeNull()
    expect(handleFromProfileUrl('forum', 'https://forum.example/a/b/c/d')).toBeNull()
    expect(handleFromProfileUrl('forum', 'https://forum.example/login')).toBeNull()
  })
})
