import { describe, expect, it } from 'vitest'
import { makeTestCore } from '../../core/testing/fakes'
import type { PublishRequest } from '../../core/ports'
import { CaptchaRequiredError, LoginRequiredError } from '../errors'
import { seedChannel } from '../test-helpers'
import {
  BROWSER_VERIFY_PLATFORMS,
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
  postNeedles,
  type BrowserFeedProbe,
  type InstagramPostProbe,
  type InstagramProfileLinksProbe
} from './browser-verify'
import { UniversalConnector } from './connector'
import { SiteFakePage } from './test-helpers'

class SocialFakePage extends SiteFakePage {
  feedProbes: Record<string, BrowserFeedProbe | BrowserFeedProbe[]> = {}
  igProfileProbes: Record<string, InstagramProfileLinksProbe | InstagramProfileLinksProbe[]> = {}
  igPostProbes: Record<string, InstagramPostProbe | InstagramPostProbe[]> = {}
  /** Optional redirect on first navigation to a URL (e.g. Instagram /accounts/onetap/ interstitial). */
  redirectOnce: Record<string, string> = {}
  private readonly probeCounts = new Map<string, number>()
  visitedUrls: string[] = []
  scrolls: number[] = []

  override async goto(url: string): Promise<void> {
    this.visitedUrls.push(url)
    const redirected = this.redirectOnce[url]
    if (redirected) {
      delete this.redirectOnce[url]
      await super.goto(redirected)
      return
    }
    await super.goto(url)
  }

  private nextOf<T>(kind: string, map: Record<string, T | T[]>, fallback: T): T {
    const entry = map[this.currentUrl]
    if (!entry) return fallback
    if (!Array.isArray(entry)) return entry
    const key = `${kind}:${this.currentUrl}`
    const idx = this.probeCounts.get(key) ?? 0
    this.probeCounts.set(key, idx + 1)
    return entry[Math.min(idx, entry.length - 1)]!
  }

  override async read<T>(script: string): Promise<T> {
    if (script.includes('/* browser-verify-scroll */')) {
      const m = /scrollTo\(0,\s*(\d+)\)/.exec(script)
      const y = m ? Number(m[1]) : 0
      this.scrolls.push(y)
      return y as T
    }
    if (script.includes('/* browser-feed-verify */')) {
      return this.nextOf('feed', this.feedProbes, { bodyLength: 400, articleCount: 0, loadedArticleCount: 0, hits: [] }) as T
    }
    if (script.includes('/* ig-profile-links */')) {
      return this.nextOf('ig-profile', this.igProfileProbes, { bodyLength: 400, links: [], emptyProfile: false }) as T
    }
    if (script.includes('/* ig-post-verify */')) {
      return this.nextOf('ig-post', this.igPostProbes, { bodyLength: 400, matchedNeedle: null, isoTimes: [], timeLabels: [] }) as T
    }
    return super.read<T>(script)
  }
}

function setupSocial(platform: string, url: string) {
  const connector = new UniversalConnector({ sleep: async () => undefined, pacingMs: 0, pollMs: 1, verifyTimeoutMs: 5 })
  const t = makeTestCore({ connectors: [connector] })
  connector.bindStorage({ db: t.core.db, clock: t.core.clock })
  const page = new SocialFakePage()
  const seeded = seedChannel(t, { target: url.replace(/^https?:\/\//, ''), url, connectorId: 'universal', platform, identity: null, page })
  return { connector, ...t, ...seeded, page }
}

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

describe('universal connector: profile-free browser post verification', () => {
  it('advertises findsOwnPosts only for browser social platforms and not generic websites', () => {
    const connector = new UniversalConnector()
    for (const platform of BROWSER_VERIFY_PLATFORMS) {
      const h = setupSocial(platform, `https://www.${platform === 'x' ? 'x' : platform}.com/example/`)
      expect(connector.findsOwnPosts(h.ctx.channel)).toBe(true)
    }
    const web = setupSocial('web', 'https://forum.example.com/c/news')
    expect(connector.findsOwnPosts(web.ctx.channel)).toBe(false)
  })

  it('describes post verification in assess() for browser social channels without touching the browser', async () => {
    const h = setupSocial('instagram', 'https://www.instagram.com/boris_chart_notebook/')
    const caps = await h.connector.assess(h.ctx)
    expect(caps.find((c) => c.key === 'publish_post')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/checks the page afterwards/) })
    expect(caps.find((c) => c.key === 'verify_send')).toMatchObject({ status: 'needs_check', detail: expect.stringMatching(/checks the destination page/) })
    expect(h.page.log).toEqual([])
  })

  it('ignores Facebook loading shimmers, scrolls to trigger timeline hydration, and returns the cleaned permalink read-only', async () => {
    const dest = 'https://www.facebook.com/profile.php?id=61597241061873'
    const h = setupSocial('facebook', dest)
    const attemptedAt = new Date(h.core.clock.now().getTime() - 60_000).toISOString()
    // Looks 0-2 show only empty loading shimmers (articleCount: 2, loadedArticleCount: 0); scroll on look 2 wakes up the timeline.
    h.page.feedProbes[dest] = [
      { bodyLength: 850, articleCount: 2, loadedArticleCount: 0, hits: [] },
      { bodyLength: 850, articleCount: 2, loadedArticleCount: 0, hits: [] },
      { bodyLength: 850, articleCount: 2, loadedArticleCount: 0, hits: [] },
      {
        bodyLength: 1400,
        articleCount: 2,
        loadedArticleCount: 2,
        hits: [
          {
            index: 0,
            matchedNeedle: 'dark at five and the streetlights are already on',
            isoTimes: [],
            timeLabels: ['Just now'],
            permalink: 'https://www.facebook.com/permalink.php?story_fbid=pfbid777&id=61597241061873&__cft__=stripme'
          }
        ]
      }
    ]
    const request: PublishRequest = {
      kind: 'post',
      destination: dest,
      parentExternalId: null,
      title: 'Dark at five',
      text: 'Dark at five and the streetlights are already on outside.',
      link: null,
      attachments: [],
      attemptedAt
    }

    const ref = await h.connector.findPublished(h.ctx, request)
    expect(ref).toEqual({
      url: 'https://www.facebook.com/permalink.php?story_fbid=pfbid777&id=61597241061873',
      externalId: 'https://www.facebook.com/permalink.php?story_fbid=pfbid777&id=61597241061873'
    })
    expect(h.page.scrolls).toEqual([600])
    expect(h.page.writes).toEqual([])
  })

  it('throws instead of returning null when Facebook only showed loading skeletons, blank pages, login walls, or CAPTCHAs', async () => {
    const dest = 'https://www.facebook.com/profile.php?id=61597241061873'
    const h = setupSocial('facebook', dest)
    const attemptedAt = new Date(h.core.clock.now().getTime() - 60_000).toISOString()
    const request: PublishRequest = {
      kind: 'post',
      destination: dest,
      parentExternalId: null,
      title: 'Dark at five',
      text: 'Dark at five and the streetlights are already on outside.',
      link: null,
      attachments: [],
      attemptedAt
    }

    // Old loaded post only -> null
    h.page.feedProbes[dest] = {
      bodyLength: 900,
      articleCount: 2,
      loadedArticleCount: 2,
      hits: [{ index: 0, matchedNeedle: 'dark at five and the streetlights are already on', isoTimes: [], timeLabels: ['Yesterday'], permalink: null }]
    }
    expect(await h.connector.findPublished(h.ctx, request)).toBeNull()

    // Stuck on loading skeletons -> throws (never falsely says not published)
    h.page.feedProbes[dest] = { bodyLength: 850, articleCount: 2, loadedArticleCount: 0, hits: [] }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toThrow(/still loading/i)

    // Blank page -> throws
    h.page.feedProbes[dest] = { bodyLength: 20, articleCount: 0, loadedArticleCount: 0, hits: [] }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toThrow(/stayed blank/i)

    // Login wall -> throws LoginRequiredError
    h.page.session = { signedOut: true, signal: 'login form', textLength: 500 }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toBeInstanceOf(LoginRequiredError)

    // CAPTCHA -> throws CaptchaRequiredError
    h.page.session = { signedOut: false, signal: '', textLength: 500 }
    h.page.gate = { captcha: true, blocked: false, title: 'Check', signal: 'captcha' }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toBeInstanceOf(CaptchaRequiredError)
  })

  it('refuses replies, captionless posts, or missing attempt times without a site profile', async () => {
    const dest = 'https://www.facebook.com/profile.php?id=61597241061873'
    const h = setupSocial('facebook', dest)
    const attemptedAt = h.core.clock.now().toISOString()
    const base: PublishRequest = {
      kind: 'post',
      destination: dest,
      parentExternalId: null,
      title: null,
      text: 'Long enough caption for testing.',
      link: null,
      attachments: [],
      attemptedAt
    }
    await expect(h.connector.findPublished(h.ctx, { ...base, kind: 'reply', parentExternalId: 'c1' })).rejects.toThrow(/standalone posts/i)
    await expect(h.connector.findPublished(h.ctx, { ...base, text: 'Short' })).rejects.toThrow(/no distinctive caption/i)
    await expect(h.connector.findPublished(h.ctx, { ...base, attemptedAt: undefined })).rejects.toThrow(/time of the send attempt/i)
  })

  it('bypasses Instagram /accounts/onetap/, waits for delayed grid and post hydration, and returns the exact post URL', async () => {
    const profileUrl = 'https://www.instagram.com/boris_chart_notebook/'
    const freshPostUrl = 'https://www.instagram.com/p/FRESH123/'
    const pinnedOldUrl = 'https://www.instagram.com/p/PINNED001/'
    const h = setupSocial('instagram', profileUrl)
    const nowMs = h.core.clock.now().getTime()
    const attemptedAt = new Date(nowMs - 90_000).toISOString()

    // First navigation bounces through /accounts/onetap/ interstitial.
    h.page.redirectOnce[profileUrl] = 'https://www.instagram.com/accounts/onetap/?next=%2Fboris_chart_notebook%2F'
    // Profile header renders first (links: []); GraphQL grid appears on look 4.
    h.page.igProfileProbes[profileUrl] = [
      { bodyLength: 500, links: [], emptyProfile: false },
      { bodyLength: 500, links: [], emptyProfile: false },
      { bodyLength: 500, links: [], emptyProfile: false },
      {
        bodyLength: 600,
        links: [
          { url: freshPostUrl, pinned: false },
          { url: pinnedOldUrl, pinned: true }
        ],
        emptyProfile: false
      }
    ]
    // Post page sidebar/footer renders first (bodyLength: 450, no caption/<time> yet); caption + <time> hydrate on look 3.
    h.page.igPostProbes[freshPostUrl] = [
      { bodyLength: 450, matchedNeedle: null, isoTimes: [], timeLabels: [] },
      { bodyLength: 450, matchedNeedle: null, isoTimes: [], timeLabels: [] },
      {
        bodyLength: 650,
        matchedNeedle: 'already dark? five oclock outside and the sky is navy',
        isoTimes: [new Date(nowMs - 30_000).toISOString()],
        timeLabels: ['1m']
      }
    ]
    h.page.igPostProbes[pinnedOldUrl] = {
      bodyLength: 500,
      matchedNeedle: null,
      isoTimes: ['2026-09-01T10:00:00Z'],
      timeLabels: ['Sep 1']
    }

    const request: PublishRequest = {
      kind: 'post',
      destination: profileUrl,
      parentExternalId: null,
      title: 'Already dark?',
      text: "Already dark? Five o'clock outside and the sky is navy.",
      link: 'https://natalmystic.com/',
      attachments: [],
      attemptedAt
    }

    const ref = await h.connector.findPublished(h.ctx, request)
    expect(ref).toEqual({ url: freshPostUrl, externalId: freshPostUrl })
    expect(h.page.visitedUrls).toEqual([profileUrl, profileUrl, freshPostUrl])
    expect(h.page.writes).toEqual([])
  })

  it('stops early on Instagram when the newest non-pinned post is older than the attempt', async () => {
    const profileUrl = 'https://www.instagram.com/boris_chart_notebook/'
    const olderPost1 = 'https://www.instagram.com/p/OLD1/'
    const olderPost2 = 'https://www.instagram.com/p/OLD2/'
    const h = setupSocial('instagram', profileUrl)
    const attemptedAt = h.core.clock.now().toISOString()

    h.page.igProfileProbes[profileUrl] = {
      bodyLength: 600,
      links: [
        { url: olderPost1, pinned: false },
        { url: olderPost2, pinned: false }
      ],
      emptyProfile: false
    }
    h.page.igPostProbes[olderPost1] = {
      bodyLength: 500,
      matchedNeedle: null,
      isoTimes: ['2026-10-01T10:00:00Z'],
      timeLabels: ['Oct 1']
    }

    const ref = await h.connector.findPublished(h.ctx, {
      kind: 'post',
      destination: profileUrl,
      parentExternalId: null,
      title: 'Already dark?',
      text: "Already dark? Five o'clock outside and the sky is navy.",
      link: null,
      attachments: [],
      attemptedAt
    })
    expect(ref).toBeNull()
    expect(h.page.visitedUrls).toEqual([profileUrl, olderPost1])
  })

  it('returns null only when an Instagram profile explicitly says it has no posts, and throws when the grid never appeared or page stayed blank', async () => {
    const profileUrl = 'https://www.instagram.com/boris_chart_notebook/'
    const h = setupSocial('instagram', profileUrl)
    const request: PublishRequest = {
      kind: 'post',
      destination: profileUrl,
      parentExternalId: null,
      title: 'Already dark?',
      text: "Already dark? Five o'clock outside and the sky is navy.",
      link: null,
      attachments: [],
      attemptedAt: h.core.clock.now().toISOString()
    }

    h.page.igProfileProbes[profileUrl] = { bodyLength: 450, links: [], emptyProfile: true }
    expect(await h.connector.findPublished(h.ctx, request)).toBeNull()

    // Profile shell loaded without grid and without empty-profile marker -> throws instead of falsely saying not published
    h.page.igProfileProbes[profileUrl] = { bodyLength: 450, links: [], emptyProfile: false }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toThrow(/without showing the post grid/i)

    h.page.igProfileProbes[profileUrl] = { bodyLength: 10, links: [], emptyProfile: false }
    await expect(h.connector.findPublished(h.ctx, request)).rejects.toThrow(/stayed blank/i)
  })
})
