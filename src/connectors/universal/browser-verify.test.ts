import { describe, expect, it } from 'vitest'
import {
  browserFeedVerifyScript,
  browserScrollScript,
  hasOlderDateMarker,
  instagramPostVerifyScript,
  instagramProfileLinksScript,
  normalizeVerifyText,
  parseExactTimestampMs,
  parseLabelTimestampMs,
  parseRelativeAgeSeconds,
  pickFreshBrowserPost,
  postNeedles
} from './browser-verify'

describe('browser-verify helpers', () => {
  it('generates syntactically valid read-only scripts that never read form .value', () => {
    const scripts = [
      browserFeedVerifyScript(['already dark? five oclock']),
      browserScrollScript(600),
      instagramProfileLinksScript(),
      instagramPostVerifyScript(['already dark?'])
    ]
    for (const script of scripts) {
      expect(() => new Function(`return ${script}`)).not.toThrow()
      expect(script).not.toMatch(/\.value\b/)
    }
  })

  it('normalizes text and extracts distinctive needles while rejecting empty/short captions', () => {
    expect(normalizeVerifyText('**Already dark?**\n\nCheck https://natalmystic.com/ — it\u2019s 5pm!')).toBe("already dark? check - it's 5pm!")
    const needles = postNeedles({
      title: 'Already dark?',
      text: "Already dark?\nFive o'clock and the streetlights are already on in Chicago.\nhttps://natalmystic.com/"
    })
    expect(needles.length).toBeGreaterThanOrEqual(2)
    expect(needles[0]).toContain('already dark?')
    expect(postNeedles({ title: null, text: 'Hi' })).toEqual([])
    expect(postNeedles({ title: null, text: 'https://natalmystic.com/' })).toEqual([])
  })

  it('parses relative age strings, absolute date+time labels, and distinguishes old calendar dates from today', () => {
    expect(parseRelativeAgeSeconds('Just now')).toBe(15)
    expect(parseRelativeAgeSeconds('2m')).toBe(120)
    expect(parseRelativeAgeSeconds('15 mins ago')).toBe(900)
    expect(parseRelativeAgeSeconds('1h')).toBe(3600)
    expect(parseRelativeAgeSeconds('Yesterday')).toBe(86400)
    expect(parseRelativeAgeSeconds('3d')).toBe(3 * 86400)
    expect(parseRelativeAgeSeconds('Boris Velnarov')).toBeNull()

    const now = new Date(2026, 10, 29, 8, 30, 0, 0) // Nov 29, 2026 08:30 local
    expect(parseLabelTimestampMs('November 29 at 2:24 AM', now)).toBe(new Date(2026, 10, 29, 2, 24, 0, 0).getTime())
    expect(parseLabelTimestampMs('29 November at 14:24', now)).toBe(new Date(2026, 10, 29, 14, 24, 0, 0).getTime())
    expect(parseLabelTimestampMs('Today at 2:24 AM', now)).toBe(new Date(2026, 10, 29, 2, 24, 0, 0).getTime())
    expect(parseLabelTimestampMs('Yesterday at 11:15 PM', now)).toBe(new Date(2026, 10, 28, 23, 15, 0, 0).getTime())
    expect(parseLabelTimestampMs('November 29, 2025 at 2:24 AM', now)).toBe(new Date(2025, 10, 29, 2, 24, 0, 0).getTime())
    expect(parseLabelTimestampMs('Boris Velnarov', now)).toBeNull()

    expect(hasOlderDateMarker(['Nov 29 at 2:24 AM'], now)).toBe(false)
    expect(hasOlderDateMarker(['November 28'], now)).toBe(false)
    expect(hasOlderDateMarker(['2m'], now)).toBe(false)
    expect(hasOlderDateMarker(['Yesterday at 5:10 PM'], now)).toBe(true)
    expect(hasOlderDateMarker(['2d'], now)).toBe(true)
    expect(hasOlderDateMarker(['Nov 20 at 3:00 PM'], now)).toBe(true)
    expect(hasOlderDateMarker(['20 November at 14:00'], now)).toBe(true)
    expect(hasOlderDateMarker(['November 29, 2025'], now)).toBe(true)
  })

  it('parses ISO and Unix timestamps', () => {
    expect(parseExactTimestampMs('2026-11-29T08:27:00Z')).toBe(Date.parse('2026-11-29T08:27:00Z'))
    expect(parseExactTimestampMs('1795940820')).toBe(1795940820 * 1000)
    expect(parseExactTimestampMs('not-a-time')).toBeNull()
  })

  it('picks fresh matches, strips tracking query params, handles date+time labels and obfuscated Facebook timestamps, and rejects older posts', () => {
    const floorMs = new Date(2026, 10, 29, 2, 19, 0, 0).getTime()
    const nowMs = new Date(2026, 10, 29, 2, 30, 0, 0).getTime()
    const dest = 'https://www.facebook.com/profile.php?id=61597241061873'

    const fresh = pickFreshBrowserPost(
      [
        {
          index: 0,
          matchedNeedle: 'dark at five and the streetlights are on',
          isoTimes: [new Date(2026, 10, 29, 2, 25, 0, 0).toISOString()],
          timeLabels: ['5m'],
          permalink: 'https://www.facebook.com/permalink.php?story_fbid=pfbid01&id=61597241061873&__cft__[0]=abc&__tn__=xyz'
        }
      ],
      floorMs,
      nowMs,
      dest,
      'facebook.com'
    )
    expect(fresh).toEqual({
      url: 'https://www.facebook.com/permalink.php?story_fbid=pfbid01&id=61597241061873',
      externalId: 'https://www.facebook.com/permalink.php?story_fbid=pfbid01&id=61597241061873'
    })

    // Facebook "November 29 at 2:24 AM" checked 4 hours later -> still confirmed!
    const fourHoursLater = new Date(2026, 10, 29, 6, 30, 0, 0).getTime()
    const labelConfirmed = pickFreshBrowserPost(
      [
        {
          index: 0,
          matchedNeedle: 'dark at five and the streetlights are on',
          isoTimes: [],
          timeLabels: ['November 29 at 2:24 AM'],
          permalink: 'https://www.facebook.com/permalink.php?story_fbid=pfbid02&id=61597241061873'
        }
      ],
      floorMs,
      fourHoursLater,
      dest,
      'facebook.com'
    )
    expect(labelConfirmed).toMatchObject({ url: 'https://www.facebook.com/permalink.php?story_fbid=pfbid02&id=61597241061873' })

    // Threads redirects threads.net -> threads.com: permalinks on threads.com are accepted when destination is threads.net.
    const threadsPost = pickFreshBrowserPost(
      [
        {
          index: 0,
          matchedNeedle: 'when english astrology terms sound',
          isoTimes: [new Date(2026, 10, 29, 2, 25, 0, 0).toISOString()],
          timeLabels: ['5m'],
          permalink: 'https://www.threads.com/@boris_chart_notebook/post/DgVM123'
        }
      ],
      floorMs,
      nowMs,
      'https://www.threads.net/@boris_chart_notebook',
      'threads.net'
    )
    expect(threadsPost).toEqual({
      url: 'https://www.threads.com/@boris_chart_notebook/post/DgVM123',
      externalId: 'https://www.threads.com/@boris_chart_notebook/post/DgVM123'
    })

    // Earlier post from the same day ("November 29 at 1:00 AM") -> rejected!
    expect(
      pickFreshBrowserPost(
        [
          {
            index: 0,
            matchedNeedle: 'dark at five and the streetlights are on',
            isoTimes: [],
            timeLabels: ['November 29 at 1:00 AM'],
            permalink: 'https://www.facebook.com/permalink.php?story_fbid=earlier&id=61597241061873'
          }
        ],
        floorMs,
        fourHoursLater,
        dest,
        'facebook.com'
      )
    ).toBeNull()

    // Old post with a brand-new comment: earliest <time> is older than floorMs, so it must be rejected.
    const oldPostWithFreshComment = pickFreshBrowserPost(
      [
        {
          index: 0,
          matchedNeedle: 'dark at five and the streetlights are on',
          isoTimes: ['2026-11-20T08:00:00Z', new Date(nowMs - 10_000).toISOString()],
          timeLabels: ['Just now'],
          permalink: 'https://www.facebook.com/permalink.php?story_fbid=old&id=61597241061873'
        }
      ],
      floorMs,
      nowMs,
      dest,
      'facebook.com'
    )
    expect(oldPostWithFreshComment).toBeNull()

    // Facebook obfuscated timestamp in top-3 with a distinctive (>= 20 char) needle and no older-date marker works up to 12h.
    const twoHoursLater = floorMs + 2 * 3600_000
    const obfuscated = pickFreshBrowserPost(
      [
        {
          index: 1,
          matchedNeedle: 'dark at five and the streetlights are on',
          isoTimes: [],
          timeLabels: [],
          permalink: 'https://www.facebook.com/boris/posts/pfbid999?__cft__=junk'
        }
      ],
      floorMs,
      twoHoursLater,
      dest,
      'facebook.com'
    )
    expect(obfuscated).toEqual({
      url: 'https://www.facebook.com/boris/posts/pfbid999',
      externalId: 'https://www.facebook.com/boris/posts/pfbid999'
    })

    // Obfuscated match deeper than top-3, older than 12h, or with an older date marker is rejected.
    expect(
      pickFreshBrowserPost(
        [{ index: 3, matchedNeedle: 'dark at five and the streetlights are on', isoTimes: [], timeLabels: [], permalink: null }],
        floorMs,
        nowMs,
        dest,
        'facebook.com'
      )
    ).toBeNull()
    expect(
      pickFreshBrowserPost(
        [{ index: 0, matchedNeedle: 'dark at five and the streetlights are on', isoTimes: [], timeLabels: [], permalink: null }],
        floorMs,
        floorMs + 13 * 3600_000,
        dest,
        'facebook.com'
      )
    ).toBeNull()
    expect(
      pickFreshBrowserPost(
        [{ index: 0, matchedNeedle: 'dark at five and the streetlights are on', isoTimes: [], timeLabels: ['Nov 20'], permalink: null }],
        floorMs,
        nowMs,
        dest,
        'facebook.com'
      )
    ).toBeNull()
  })
})
