// The rules of the Channels screen: reading and watching, one step at a time, opening the browser, membership and quota.
// The renderer has no test runner of its own (see renderer-logic.test.ts), so these rules are tested from here.

import { describe, expect, it } from 'vitest'
import type { Account, AgentRun, Channel, PlatformInfo } from '../shared/types'
import {
  BROWSER_WATCH_NOTE,
  BROWSER_WATCH_QUERIES_HINT,
  BROWSER_WATCH_READING,
  BROWSER_WATCH_WHAT_IT_DOES,
  OWN_POSTS_NO_CHECK,
  OWN_POSTS_NO_METRICS,
  OWN_POSTS_READING,
  OWN_POSTS_WHAT_IT_DOES,
  activateHint,
  ownPostsWhatItDoes
} from '../renderer/src/pages/channels/own-posts'
import { activateBlocker, canActivate, canPause, neverAssessed, setupStage } from '../renderer/src/pages/channels/setup-stage'
import { publishingQuotaText } from '../renderer/src/pages/channels/model'
import { CAPABILITY_LABEL, CAPABILITY_ORDER, abilityNeedsDecision, abilityStatusLabel, capabilityRows, membershipWord } from '../renderer/src/pages/channels/capability-words'
import { JOIN_NOTE, JOIN_OTHER_RUN, JOIN_OWNER_HOLDS, isJoinRunOf, joinButton, joinLabel } from '../renderer/src/pages/channels/join-control'
import {
  NO_BROWSE_PAGE,
  NO_PAGE_OPEN,
  TYPE_ADDRESS_FIRST,
  accountForIdea,
  browseAddress,
  browseBlocker,
  browseHint,
  pageResult,
  ADDRESS_SHORTENED,
  rowBlocker
} from '../renderer/src/pages/channels/open-browser'

describe('a channel the app does not read (DEC-034)', () => {
  it('says what it is for in words that never promise reading or replies', () => {
    for (const words of [OWN_POSTS_READING, OWN_POSTS_WHAT_IT_DOES, OWN_POSTS_NO_CHECK, OWN_POSTS_NO_METRICS]) {
      expect(words).toMatch(/^[A-Z]/)
      expect(words).toMatch(/[.]$/)
      expect(words).not.toMatch(/\b(baseline|Next check|Last run)\b/)
    }
    expect(OWN_POSTS_WHAT_IT_DOES).toMatch(/press Send/)
    expect(OWN_POSTS_NO_CHECK).toMatch(/Posts/)
    expect(OWN_POSTS_WHAT_IT_DOES).toMatch(/tell it whether the post is up/) // the app cannot read the page back, so the owner confirms
    expect(OWN_POSTS_NO_METRICS).toMatch(/no metrics/)
  })

  it('tells what Activate does: a baseline where the app reads, only switching on where it does not', () => {
    expect(activateHint({ reads: true, watchedInBrowser: false })).toMatch(/baseline/)
    expect(activateHint({ reads: false, watchedInBrowser: false })).toMatch(/Nothing is read/)
    expect(activateHint({ reads: false, watchedInBrowser: false })).not.toMatch(/baseline/)
  })
})

describe('a channel the AI watches in the browser (DEC-042): its words', () => {
  const browser = { reads: false, watchedInBrowser: true }
  const unread = { reads: false, watchedInBrowser: false }

  it('says it is watched like a person by the AI, that it needs an engine that can work the browser, and that nothing is replied to, measured or posted from it', () => {
    expect(BROWSER_WATCH_NOTE).toBe('Watched in the browser by the AI like a person: it scrolls, judges each post against your goals and notes what matters here. It never replies or posts from this. Needs an AI engine that can work the browser (Claude Code or Codex).')
    for (const words of [BROWSER_WATCH_READING, BROWSER_WATCH_WHAT_IT_DOES, BROWSER_WATCH_NOTE, BROWSER_WATCH_QUERIES_HINT]) {
      expect(words).toMatch(/^[A-Z]/)
      expect(words).toMatch(/[.]$/)
      expect(words).not.toMatch(/\b(baseline|Next check|Last run)\b/)
    }
    expect(BROWSER_WATCH_READING).toMatch(/Claude Code/)
    expect(BROWSER_WATCH_READING).toMatch(/Nothing is replied to or measured/)
    expect(BROWSER_WATCH_QUERIES_HINT).toBe('The AI judges the posts it reads against these. It does not search for them on its own; Look around does.')
  })

  it('still says it takes only the owner\'s own posts, sent on the owner\'s press, and that the app cannot read the page back', () => {
    expect(BROWSER_WATCH_WHAT_IT_DOES).toMatch(/Your own posts only/)
    expect(BROWSER_WATCH_WHAT_IT_DOES).toMatch(/press Send/)
    expect(BROWSER_WATCH_WHAT_IT_DOES).toMatch(/no reply is prepared/)
    expect(BROWSER_WATCH_WHAT_IT_DOES).toMatch(/tell it whether the post is up/)
    expect(BROWSER_WATCH_WHAT_IT_DOES).not.toMatch(/does not read/)
  })

  it('chooses the card words: the browser ones only where the AI watches the channel', () => {
    expect(ownPostsWhatItDoes(browser)).toBe(BROWSER_WATCH_WHAT_IT_DOES)
    expect(ownPostsWhatItDoes(unread)).toBe(OWN_POSTS_WHAT_IT_DOES)
    expect(ownPostsWhatItDoes({ reads: true, watchedInBrowser: true })).toBe(OWN_POSTS_WHAT_IT_DOES)
  })

  it('tells what Activate does: it starts the watching and makes no baseline', () => {
    const hint = activateHint(browser)
    expect(hint).toMatch(/watching it in the browser/)
    expect(hint).toMatch(/No baseline/)
    expect(hint).not.toBe(activateHint(unread))
    expect(activateHint({ reads: true, watchedInBrowser: true })).toMatch(/Reads the existing discussions/)
  })
})

describe('Channels tab: one step at a time (DEC-023)', () => {
  const channel = (over: Partial<Channel>): Channel =>
    ({ status: 'setup', baselineDoneAt: null, reads: true, capabilities: [{ key: 'read_posts', status: 'unknown', detail: '', checkedAt: null }], ...over }) as Channel
  const assessed = [{ key: 'read_posts', status: 'verified', detail: '', checkedAt: '2026-11-14T00:00:00.000Z' }] as Channel['capabilities']

  it('the Channels tab asks for one step at a time, in order', () => {
    expect(setupStage({ hasAccount: false, channelCount: 0, selected: undefined })).toBe('account')
    // An account is asked for first, even when channels exist.
    expect(setupStage({ hasAccount: false, channelCount: 2, selected: channel({}) })).toBe('account')
    expect(setupStage({ hasAccount: true, channelCount: 0, selected: undefined })).toBe('connect')
    // Several channels and none picked: the owner chooses, nothing is filled.
    expect(setupStage({ hasAccount: true, channelCount: 2, selected: undefined })).toBe('choose')
    expect(setupStage({ hasAccount: true, channelCount: 1, selected: channel({}) })).toBe('assess')
    expect(setupStage({ hasAccount: true, channelCount: 1, selected: channel({ capabilities: assessed }) })).toBe('activate')
    expect(setupStage({ hasAccount: true, channelCount: 1, selected: channel({ capabilities: assessed, status: 'active' }) })).toBe('running')
    // Nothing is left to start: a paused channel, and one that needed the owner after its baseline was read.
    expect(setupStage({ hasAccount: true, channelCount: 1, selected: channel({ capabilities: assessed, status: 'paused' }) })).toBe('running')
    expect(
      setupStage({ hasAccount: true, channelCount: 1, selected: channel({ capabilities: assessed, status: 'needs_user', baselineDoneAt: '2026-11-14T00:00:00.000Z' }) })
    ).toBe('running')
  })

  it('a channel counts as assessed once any of its abilities was checked', () => {
    expect(neverAssessed(channel({}))).toBe(true)
    expect(neverAssessed(channel({ capabilities: [] }))).toBe(true)
    expect(neverAssessed(channel({ capabilities: assessed }))).toBe(false)
  })

  it('a channel that needed the owner before its first baseline can be started, one that had a baseline can be paused', () => {
    expect(canActivate(channel({ status: 'setup' }))).toBe(true)
    expect(canActivate(channel({ status: 'needs_user' }))).toBe(true)
    expect(canActivate(channel({ status: 'error' }))).toBe(true)
    expect(canActivate(channel({ status: 'needs_user', baselineDoneAt: '2026-11-14T00:00:00.000Z' }))).toBe(false)
    expect(canActivate(channel({ status: 'active' }))).toBe(false)
    expect(canActivate(channel({ status: 'paused' }))).toBe(false)
    expect(canPause(channel({ status: 'active' }))).toBe(true)
    expect(canPause(channel({ status: 'error' }))).toBe(true)
    expect(canPause(channel({ status: 'needs_user', baselineDoneAt: '2026-11-14T00:00:00.000Z' }))).toBe(true)
    expect(canPause(channel({ status: 'needs_user' }))).toBe(false)
    // A channel the app does not read never has a baseline: it was started once it left setup.
    expect(canPause(channel({ status: 'needs_user', reads: false }))).toBe(true)
    expect(canPause(channel({ status: 'setup', reads: false }))).toBe(false)
    expect(canPause(channel({ status: 'setup' }))).toBe(false)
    expect(canPause(channel({ status: 'paused' }))).toBe(false)
  })

  it('Activate waits for the assessment, and the sentence that says so is the one that disables it (BUG-055)', () => {
    const baselineDone = '2026-11-14T00:00:00.000Z'
    // A channel in setup that was never assessed: Activate is off and the reason is the next step.
    expect(activateBlocker(channel({ status: 'setup' }))).toMatch(/^Assess the channel first to see what this account can do here\./)
    // Once any ability was checked there is nothing to wait for.
    expect(activateBlocker(channel({ status: 'setup', capabilities: assessed }))).toBeNull()
    // A channel that is not to be started has no Activate, so nothing blocks it.
    expect(activateBlocker(channel({ status: 'active' }))).toBeNull()
    expect(activateBlocker(channel({ status: 'paused' }))).toBeNull()
    // needs_user: without a baseline it can still be started, so it waits for the assessment too; with a baseline it cannot be started at all.
    expect(activateBlocker(channel({ status: 'needs_user' }))).not.toBeNull()
    expect(activateBlocker(channel({ status: 'needs_user', capabilities: assessed }))).toBeNull()
    expect(activateBlocker(channel({ status: 'needs_user', baselineDoneAt: baselineDone }))).toBeNull()
    // The button and its reason come from one rule: a blocked channel is exactly an activatable, never assessed one.
    for (const status of ['setup', 'needs_user', 'error', 'active', 'paused'] as const) {
      for (const baselineDoneAt of [null, baselineDone]) {
        for (const capabilities of [channel({}).capabilities, assessed]) {
          const c = channel({ status, baselineDoneAt, capabilities })
          expect(activateBlocker(c) !== null).toBe(canActivate(c) && neverAssessed(c))
        }
      }
    }
  })
})

describe('"Open browser" where channels are chosen or shown (DEC-028)', () => {
  const info = (over: Partial<PlatformInfo>): PlatformInfo => ({ connectorId: 'x', platform: 'reddit', label: 'Reddit', prepared: true, loginUrl: 'https://www.reddit.com/login', ...over })
  const reddit = info({ browseUrl: 'https://www.reddit.com/subreddits/', handleUrl: undefined })
  const facebook = info({ platform: 'facebook', label: 'Facebook', prepared: false, browseUrl: 'https://www.facebook.com/groups/discover/', handleUrl: 'https://www.facebook.com/{handle}' })
  const site = info({ platform: 'web', label: 'Other website', prepared: false })
  const platforms = [reddit, facebook, site]
  const account = (id: string, platform: string): Account =>
    ({ id, platform, label: id, identity: null, partition: 'p', status: 'ready', createdAt: '', productId: null, role: null, loginName: null, email: null, mailboxId: null, browser: 'internal', access: 'browser', signsInVia: null, profileId: null }) as Account

  describe('the Connect form', () => {
    it('opens a platform that has a browse page with nothing typed', () => {
      expect(browseBlocker(reddit, '')).toBeNull()
      expect(browseAddress(reddit, '')).toBeUndefined()
      expect(browseAddress(reddit, '   ')).toBeUndefined()
    })

    it('has nothing to open on an unknown site until an address is typed', () => {
      expect(browseBlocker(site, '')).toBe(TYPE_ADDRESS_FIRST)
      expect(browseBlocker(site, '  ')).toBe(TYPE_ADDRESS_FIRST)
      expect(browseBlocker(site, 'https://forum.example.com/c/general')).toBeNull()
    })

    it('treats a platform with an empty browse page as one without', () => {
      expect(browseBlocker(info({ browseUrl: '' }), '')).toBe(TYPE_ADDRESS_FIRST)
    })

    it('does not say "type the address" before the platform list has arrived', () => {
      expect(browseBlocker(undefined, '')).toBeNull()
    })

    it('hands the core what was typed, trimmed, and a handle as the address it stands for', () => {
      expect(browseAddress(reddit, '  r/astrology ')).toBe('r/astrology')
      expect(browseAddress(facebook, '@natalmystic')).toBe('https://www.facebook.com/natalmystic')
    })

    it('names the platform, and the one button that brings the address back', () => {
      expect(browseHint(reddit)).toBe('Opens Reddit in this account’s own browser, signed in as it. Find the place there, then press “Use the page I’m on”.')
      expect(browseHint(undefined)).toContain('Opens the site in')
    })
  })

  describe('an account row', () => {
    it('can be opened where the platform has a browse page', () => {
      expect(rowBlocker(reddit)).toBeNull()
      expect(rowBlocker(undefined)).toBeNull()
    })

    it('says an unknown site has no page that lists channels, and where to type its address', () => {
      expect(rowBlocker(site)).toBe(NO_BROWSE_PAGE)
      expect(NO_BROWSE_PAGE).toContain('connect a channel')
    })

    it('treats a platform with an empty browse page as one without', () => {
      expect(rowBlocker(info({ browseUrl: '' }))).toBe(NO_BROWSE_PAGE)
    })
  })

  describe('"Use the page I\'m on"', () => {
    it('hands over the address of the page', () => {
      expect(pageResult({ url: 'https://www.reddit.com/r/astrology/', title: 'Astrology', trimmed: false })).toEqual({ address: 'https://www.reddit.com/r/astrology/', note: null })
      expect(pageResult({ url: 'https://www.reddit.com/r/astrology/', title: 'Astrology', trimmed: true })).toEqual({ address: 'https://www.reddit.com/r/astrology/', note: ADDRESS_SHORTENED })
    })

    it('says no page is open when the core answers with none, or an empty address', () => {
      expect(pageResult(null)).toEqual({ note: NO_PAGE_OPEN })
      expect(pageResult({ url: '  ', title: '' })).toEqual({ note: NO_PAGE_OPEN })
      expect(NO_PAGE_OPEN).toBe('No page is open in the browser yet.')
    })
  })

  describe('which account looks at a suggested channel', () => {
    const idea = (platform: string, target = 'r/astrology') => ({ platform, target, reason: 'x' })

    it('is the first account on the idea\'s platform, the product\'s own before the rest of the library', () => {
      const accounts = [account('mine-fb', 'facebook'), account('mine-reddit', 'reddit'), account('lib-reddit', 'reddit')]
      expect(accountForIdea(idea('reddit'), platforms, accounts)?.id).toBe('mine-reddit')
      expect(accountForIdea(idea('facebook'), platforms, accounts)?.id).toBe('mine-fb')
    })

    it('falls back to the rest of the library when the product has none there', () => {
      const accounts = [account('mine-fb', 'facebook'), account('lib-reddit', 'reddit')]
      expect(accountForIdea(idea('reddit'), platforms, accounts)?.id).toBe('lib-reddit')
    })

    it('offers nothing when no account is on that platform', () => {
      expect(accountForIdea(idea('reddit'), platforms, [account('fb', 'facebook')])).toBeUndefined()
      expect(accountForIdea(idea('reddit'), platforms, [])).toBeUndefined()
    })

    it('looks at a site the app has no connector for with an account of the universal platform', () => {
      expect(accountForIdea(idea('other', 'https://forum.example.com/'), platforms, [account('w', 'web'), account('r', 'reddit')])?.id).toBe('w')
      expect(accountForIdea(idea('some-unknown-key', 'https://forum.example.com/'), platforms, [account('r', 'reddit')])).toBeUndefined()
    })
  })
})

describe('the Membership row of "What this account can do here" (DEC-029)', () => {
  const STATUSES = ['verified', 'needs_check', 'needs_user', 'unavailable', 'restricted'] as const

  it('puts Membership first, since it explains what the rows below it can read', () => {
    expect(CAPABILITY_ORDER[0]).toBe('membership')
    expect(CAPABILITY_LABEL.membership).toBe('Membership')
    expect(new Set(CAPABILITY_ORDER).size).toBe(CAPABILITY_ORDER.length)
    expect(CAPABILITY_ORDER).toHaveLength(9)
  })

  it('has a row and a label for every capability the core knows, and reading the inbox sits among the reading rows (the Feed, DEC-038)', () => {
    expect([...CAPABILITY_ORDER].sort()).toEqual(Object.keys(CAPABILITY_LABEL).sort())
    expect(CAPABILITY_LABEL.read_inbox).toBe('Read replies to you and mentions')
    expect(CAPABILITY_ORDER.indexOf('read_inbox')).toBeGreaterThan(CAPABILITY_ORDER.indexOf('read_comments'))
    expect(CAPABILITY_ORDER.indexOf('read_inbox')).toBeLessThan(CAPABILITY_ORDER.indexOf('publish_post'))
  })

  it('says Member, Not joined, Needs you, Unavailable and Banned for its states, and nothing else changes its words', () => {
    expect(STATUSES.map((s) => abilityStatusLabel('membership', s))).toEqual(['Member', 'Not joined', 'Needs you', 'Unavailable', 'Banned'])
    expect(STATUSES.map((s) => abilityStatusLabel('read_posts', s))).toEqual(['Verified', 'Needs verification', 'Needs you', 'Unavailable', 'Restricted'])
    for (const key of CAPABILITY_ORDER.filter((k) => k !== 'membership')) {
      expect(abilityStatusLabel(key, 'verified')).toBe('Verified')
      expect(abilityStatusLabel(key, 'needs_check')).toBe('Needs verification')
    }
  })

  it('makes only "Not joined" a tag for the owner to decide on', () => {
    expect(abilityNeedsDecision('membership', 'needs_check')).toBe(true)
    expect(abilityNeedsDecision('membership', 'needs_check', '2026-11-15T10:00:00.000Z')).toBe(true)
    // a row nobody checked is not an account found to be outside the community
    expect(abilityNeedsDecision('membership', 'needs_check', null)).toBe(false)
    expect(abilityStatusLabel('membership', 'needs_check', null)).toBe('Not checked yet')
    expect(abilityStatusLabel('membership', 'needs_check', '2026-11-15T10:00:00.000Z')).toBe('Not joined')
    expect(abilityStatusLabel('read_posts', 'needs_check', null)).toBe('Needs verification')
    for (const status of ['verified', 'needs_user', 'unavailable', 'restricted'] as const) expect(abilityNeedsDecision('membership', status)).toBe(false)
    for (const key of CAPABILITY_ORDER.filter((k) => k !== 'membership')) expect(abilityNeedsDecision(key, 'needs_check')).toBe(false)
  })

  it('shows the row only for a platform that can tell whether the account joined', () => {
    expect(capabilityRows({ canJoin: true })).toEqual(CAPABILITY_ORDER)
    expect(capabilityRows({ canJoin: false })).not.toContain('membership')
    expect(capabilityRows({})).not.toContain('membership')
    expect(capabilityRows(undefined)).not.toContain('membership')
    expect(capabilityRows(undefined)).toEqual(CAPABILITY_ORDER.filter((k) => k !== 'membership'))
  })

  it('says "Not checked yet" for a channel that was never assessed, and the word of the state otherwise', () => {
    expect(membershipWord(undefined)).toBe('Not checked yet')
    expect(membershipWord({ status: 'needs_check', checkedAt: null })).toBe('Not checked yet')
    expect(membershipWord({ status: 'needs_check', checkedAt: '2026-11-15T10:00:00.000Z' })).toBe('Not joined')
    expect(membershipWord({ status: 'verified', checkedAt: '2026-11-15T10:00:00.000Z' })).toBe('Member')
    expect(membershipWord({ status: 'restricted', checkedAt: '2026-11-15T10:00:00.000Z' })).toBe('Banned')
  })
})

describe('"Let the AI join" on the channel card (DEC-029)', () => {
  const run = (over: Partial<AgentRun> = {}): AgentRun => ({
    accountId: 'a1',
    kind: 'join',
    channelId: 'c1',
    status: 'running',
    summary: 'The AI is opening the community page.',
    lines: [],
    typed: [],
    question: null,
    learned: [],
    startedAt: '2026-11-15T10:00:00.000Z',
    finishedAt: null,
    ...over
  })
  const base = { platformCanJoin: true, membershipStatus: 'needs_check' as const, readiness: { ready: true, reason: null }, run: null, channelId: 'c1', ownerHolds: false }

  it('names the community the way the card does, once', () => {
    expect(joinLabel('r/astrology')).toBe('Let the AI join r/astrology')
    expect(joinLabel('  r/astrology ')).toBe('Let the AI join r/astrology')
    expect(joinLabel('r/astrology')).not.toContain('r/r/')
  })

  it('says what it does, and that the app never joins on its own', () => {
    expect(JOIN_NOTE).toContain('presses Join, nothing else')
    expect(JOIN_NOTE).toContain('You can stop it any time')
    expect(JOIN_NOTE).toContain('never joins on its own')
  })

  it('is on, with no reason, for an account that has not joined and can start', () => {
    expect(joinButton(base)).toEqual({ show: true, enabled: true, reason: null, runPanel: false })
  })

  it('is on for a channel that was never assessed (its membership is not known yet), and while the readiness is still loading', () => {
    expect(joinButton({ ...base, membershipStatus: undefined }).show).toBe(true)
    expect(joinButton({ ...base, membershipStatus: null }).show).toBe(true)
    expect(joinButton({ ...base, readiness: undefined })).toMatchObject({ show: true, enabled: true, reason: null })
  })

  it('is not there for a platform that cannot tell whether the account joined, nor for a member', () => {
    expect(joinButton({ ...base, platformCanJoin: false })).toEqual({ show: false, enabled: false, reason: null, runPanel: false })
    expect(joinButton({ ...base, membershipStatus: 'verified' })).toEqual({ show: false, enabled: false, reason: null, runPanel: false })
  })

  it('is there, off, with the reason the core gives for a banned account or one that cannot start', () => {
    const banned = joinButton({ ...base, membershipStatus: 'restricted', readiness: { ready: false, reason: 'Boris is banned from r/x.' } })
    expect(banned).toEqual({ show: true, enabled: false, reason: 'Boris is banned from r/x.', runPanel: false })
    expect(joinButton({ ...base, readiness: { ready: false, reason: 'No AI engine is selected.' } }).reason).toBe('No AI engine is selected.')
  })

  it('is off while the owner has taken control of the account’s browser, and says to give it back (an open window alone does not stop the AI, DEC-038)', () => {
    expect(joinButton({ ...base, ownerHolds: true })).toEqual({ show: true, enabled: false, reason: JOIN_OWNER_HOLDS, runPanel: false })
    expect(JOIN_OWNER_HOLDS).toContain('Give control back')
    expect(JOIN_OWNER_HOLDS).not.toContain('Done')
  })

  it('is off while another run works on the account, with that as the reason', () => {
    const other = run({ kind: 'profile', channelId: undefined })
    expect(joinButton({ ...base, run: other })).toEqual({ show: true, enabled: false, reason: JOIN_OTHER_RUN, runPanel: false })
    const elsewhere = run({ channelId: 'c2' })
    expect(joinButton({ ...base, run: elsewhere })).toEqual({ show: true, enabled: false, reason: JOIN_OTHER_RUN, runPanel: false })
  })

  it('shows the run of this channel in a panel instead of a reason, off while it works', () => {
    expect(joinButton({ ...base, run: run() })).toEqual({ show: true, enabled: false, reason: null, runPanel: true })
  })

  it('keeps how the run of the channel ended on the screen after the button went (the channel was assessed again and the account is a member)', () => {
    const done = run({ status: 'done', summary: 'Joined r/astrology.', finishedAt: '2026-11-15T10:01:00.000Z' })
    expect(joinButton({ ...base, membershipStatus: 'verified', run: done })).toEqual({ show: false, enabled: false, reason: null, runPanel: true })
    // and a finished run that did not join leaves the button on, ready to be pressed again
    const needsYou = run({ status: 'needs_owner', summary: 'The community asks for a request to join.' })
    expect(joinButton({ ...base, run: needsYou })).toEqual({ show: true, enabled: true, reason: null, runPanel: true })
  })

  it('does not show a run panel on a platform that cannot join, and does not take the run of another channel or another kind for its own', () => {
    expect(joinButton({ ...base, platformCanJoin: false, run: run() }).runPanel).toBe(false)
    expect(isJoinRunOf(run(), 'c1')).toBe(true)
    expect(isJoinRunOf(run({ channelId: 'c2' }), 'c1')).toBe(false)
    expect(isJoinRunOf(run({ kind: 'signin' }), 'c1')).toBe(false)
    expect(isJoinRunOf(null, 'c1')).toBe(false)
    expect(isJoinRunOf(undefined, 'c1')).toBe(false)
  })
})

describe('publishing quota wording (DEC-096)', () => {
  it('formats remaining posts and replies with appropriate tone, and hides unsupported channels', () => {
    expect(publishingQuotaText({ supported: false, quota: null, problem: null })).toBeNull()
    expect(publishingQuotaText({ supported: true, quota: { used: 3, limit: 250, windowHours: 24, readAt: '2026-12-01T10:00:00.000Z', replies: { used: 1, limit: 1000 } }, problem: null })).toEqual({
      text: '247 of 250 posts left (24 h) · 999 of 1000 replies left',
      tone: 'good'
    })
    expect(publishingQuotaText({ supported: true, quota: { used: 95, limit: 100, windowHours: 24, readAt: '2026-12-01T10:00:00.000Z' }, problem: null })).toEqual({
      text: '5 of 100 posts left (24 h)',
      tone: 'warn'
    })
    expect(publishingQuotaText({ supported: true, quota: { used: 100, limit: 100, windowHours: 24, readAt: '2026-12-01T10:00:00.000Z' }, problem: null })).toEqual({
      text: '0 of 100 posts left (24 h)',
      tone: 'bad'
    })
    expect(publishingQuotaText({ supported: true, quota: null, problem: 'No token saved.' })).toEqual({ text: 'No token saved.', tone: 'neutral' })
  })
})
