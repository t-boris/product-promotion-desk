// The rules of the product screens: the launch path, the passport, the names of products, and what the screens say about the engine.
// The renderer has no test runner of its own (see renderer-logic.test.ts), so these rules are tested from here.

import { describe, expect, it } from 'vitest'
import type { AnalysisStage, Claim } from '../shared/types'
import { connectChannelHref } from '../renderer/src/pages/attention-links'
import { KIND_TONE, attentionCountTone } from '../renderer/src/pages/attention-tone'
import { startHeadline, startSteps } from '../renderer/src/pages/attention-start'
import { DEFAULT_MODEL_OPTION, engineChoiceVariant, modelNote, modelOptions, recommendedEngineId, splitEngineDetail } from '../renderer/src/pages/engine-detail'
import { describeSources, planStages, progressOf } from '../renderer/src/pages/products/analysis-plan'
import { TAB_STAGE, launchCounts, launchProgress, launchStages, nextStage, tabAccent, type LaunchFacts } from '../renderer/src/pages/products/launch-path'
import { approvableClaims } from '../renderer/src/pages/products/model'
import { productLabels } from '../renderer/src/pages/products/product-labels'
import { deleteBlocker, nextProductStep, passportStatus, websiteHost } from '../renderer/src/pages/products/product-status'
import { isMirroredSource } from '../renderer/src/pages/products/source-view'
import { suggestionBlock } from '../renderer/src/pages/channels/suggestion-block'
import { approveLabels } from '../renderer/src/pages/review/approve-labels'
import { PRODUCT_TABS, postsHref, resolveRoute } from '../renderer/src/route'

describe('QA clarity batch: what the screens say', () => {
  const claim = (over: Partial<Claim>): Claim => ({
    id: 'c', lineageId: 'l', passportVersionId: 'v', section: 'offer', text: 't', kind: 'fact', status: 'proposed', sources: [], verifiedAt: null, unconfirmedAvailability: false, conflictsWith: [], createdAt: '', updatedAt: '', ...over
  })
  const stage = (name: AnalysisStage['name'], status: AnalysisStage['status'] = 'pending'): AnalysisStage => ({ productId: 'p', name, status, detail: '', updatedAt: '' })
  const ALL_STAGES = [stage('read_site'), stage('analyze_documents'), stage('scan_code'), stage('synthesize'), stage('find_contradictions')]

  it('Attention: the getting-started steps follow the state of the app, and the first open one is the next step (with no launch stage in the way)', () => {
    const fresh = startSteps({ products: 0, accounts: 0, paused: true })
    expect(fresh.map((x) => x.done)).toEqual([false, false, false])
    expect(fresh.find((x) => !x.done)?.id).toBe('product')
    const noAccount = startSteps({ products: 2, accounts: 0, paused: true })
    expect(noAccount.find((x) => !x.done)).toMatchObject({ id: 'account', href: '#/accounts/new' })
    expect(startSteps({ products: 2, accounts: 1, paused: true }).find((x) => !x.done)?.id).toBe('resume')
    expect(startSteps({ products: 2, accounts: 1, paused: false }).every((x) => x.done)).toBe(true)
    // Until the state of the automation arrived nothing claims it is running.
    expect(startSteps({ products: 1, accounts: 1, paused: undefined }).find((x) => x.id === 'resume')?.done).toBe(false)
  })

  it('Attention (BUG-058): the newest product\'s next stage leads the checklist, ahead of the account and the automation, and is the step the path and the button name', () => {
    const stageOf = (over: Partial<LaunchFacts>) => nextStage(launchStages('p1', { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0, ...over }))
    // Products but no account, automation paused (the report): the passport is the first open step, the account comes after it.
    const passport = startSteps({ products: 3, accounts: 0, paused: true, stage: stageOf({}) })
    expect(passport.map((x) => x.id)).toEqual(['product', 'launch', 'account', 'resume'])
    expect(passport.map((x) => x.done)).toEqual([true, false, false, false])
    expect(passport.find((x) => !x.done)).toMatchObject({ id: 'launch', title: 'Build the passport', action: 'Build the passport', hint: 'Build and approve the passport.', href: '#/setup/passport?product=p1' })
    expect(startSteps({ products: 3, accounts: 0, paused: true, stage: stageOf({ passportApproved: true }) }).find((x) => !x.done)).toMatchObject({ id: 'launch', action: 'Write a goal', href: '#/setup/goal?product=p1' })
    expect(startSteps({ products: 3, accounts: 0, paused: true, stage: stageOf({ passportApproved: true, goals: 1 }) }).find((x) => !x.done)).toMatchObject({ id: 'launch', action: 'Connect a channel', href: '#/channels?product=p1' })
    // An account and a running automation do not move the path's stage out of the first place.
    expect(startSteps({ products: 1, accounts: 1, paused: false, stage: stageOf({}) }).find((x) => !x.done)?.id).toBe('launch')
    // With every setup stage done (the Publication stage is the work, not the setup) or no stage, the three steps stay as they were.
    for (const stage of [stageOf({ passportApproved: true, goals: 1, channels: 1 }), stageOf({ passportApproved: true, goals: 1, channels: 1, approvedPublications: 1 }), null, undefined]) {
      expect(startSteps({ products: 2, accounts: 0, paused: true, stage }).map((x) => x.id)).toEqual(['product', 'account', 'resume'])
    }
    // The first open step, the filled button under the card and the path's "Next" tag are one step: the same action as nextStage.
    for (const over of [{}, { passportApproved: true }, { passportApproved: true, goals: 1 }]) {
      const stages = launchStages('p1', { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0, ...over })
      const first = startSteps({ products: 1, accounts: 0, paused: true, stage: nextStage(stages) }).find((x) => !x.done)
      expect({ action: first?.action, href: first?.href }).toEqual({ action: nextStage(stages)?.action, href: nextStage(stages)?.href })
    }
  })

  it('Attention (BUG-058): the headline names the product the path is about, and asks for the first product when there is none', () => {
    expect(startHeadline(null)).toBe('Launch your first product')
    expect(startHeadline('Northwind Notes')).toBe('Launch Northwind Notes')
    // A label that tells products of one name apart (BUG-054) is named as it is.
    expect(startHeadline('Lumen Reader · 14 Nov 13:46')).toBe('Launch Lumen Reader · 14 Nov 13:46')
  })

  it('Attention (BUG-029): the "Resume automation" hint follows the state, the title stays', () => {
    const resume = (paused: boolean | undefined) => startSteps({ products: 1, accounts: 1, paused }).find((x) => x.id === 'resume')
    expect(resume(false)).toMatchObject({ title: 'Resume automation', done: true })
    expect(resume(false)?.hint).toMatch(/^Running: your channels are checked on schedule\./)
    expect(resume(true)?.hint).toMatch(/^While it is paused, nothing is checked or sent\./)
    expect(resume(undefined)?.hint).not.toMatch(/^Running/)
  })

  it('product header: approved, approved with a draft waiting, and not approved agree with the Passport tab', () => {
    const none = { activePassportVersionId: null }
    const active = { activePassportVersionId: 'v1' }
    const draft = { status: 'draft' as const, version: 2 }
    const claims = [claim({ status: 'approved' }), claim({ id: 'd' }), claim({ id: 'e' })]
    expect(passportStatus(active, { status: 'approved', version: 1 }, claims)).toEqual({ tone: 'good', label: 'Passport approved' })
    expect(passportStatus(active, draft, claims)).toMatchObject({ tone: 'info', label: 'Passport approved', detail: 'Draft in progress: 2 to review' })
    expect(passportStatus(none, { status: 'draft', version: 1 }, claims)).toMatchObject({ tone: 'warn', label: 'No approved passport', detail: 'Draft: 1 approved, 2 to review' })
    expect(passportStatus(none, null, [])).toEqual({ tone: 'warn', label: 'No approved passport' })
  })

  it('product list: the next step is the next stage of the launch path, in the words of its action, and is gone once the path is complete (BUG-014, BUG-064)', () => {
    const rowOf = (facts: Partial<LaunchFacts>) => nextProductStep(launchStages('p1', { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0, ...facts }))
    // No approved passport: the row names the stage, never the analysis, whatever the analysis or a hand-built draft did (the row has no say in it).
    expect(rowOf({})).toBe('Next: build the passport')
    expect(rowOf({ passportApproved: true })).toBe('Next: write a goal')
    expect(rowOf({ passportApproved: true, goals: 1 })).toBe('Next: connect a channel')
    // A product with a channel no longer asks for one.
    expect(rowOf({ passportApproved: true, goals: 1, channels: 1 })).toBe('Next: write a publication')
    expect(rowOf({ passportApproved: true, goals: 1, channels: 1, draftPublications: 2 })).toBe('Next: approve a draft')
    expect(rowOf({ passportApproved: true, goals: 1, channels: 1, approvedPublications: 1, draftPublications: 2 })).toBeNull()
    // The stage that is not done decides, whatever stands behind it: a channel connected before the goal was written leaves the goal next.
    expect(rowOf({ passportApproved: true, channels: 1 })).toBe('Next: write a goal')
    // The row and the header path read the same stages, so they name the same step.
    for (const facts of [{}, { passportApproved: true }, { passportApproved: true, goals: 1 }, { passportApproved: true, goals: 1, channels: 1 }]) {
      const stages = launchStages('p1', { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0, ...facts })
      expect(nextProductStep(stages)?.toLowerCase()).toBe(`next: ${nextStage(stages)?.action.toLowerCase()}`)
    }
  })

  it('review buttons (BUG-057): an edited draft says "Save, approve and send", never "Save and approve and send"', () => {
    expect(approveLabels(false)).toEqual({ approve: 'Approve', approveAndSend: 'Approve and send' })
    expect(approveLabels(true)).toEqual({ approve: 'Save and approve', approveAndSend: 'Save, approve and send' })
    // The send button names its steps with commas; two "and"s in a row are gone.
    for (const dirty of [false, true]) expect(approveLabels(dirty).approveAndSend).not.toMatch(/ and .* and /)
  })

  it('Analysis: a step with nothing to work on says why instead of "Waiting", and is not counted', () => {
    const planned = planStages(ALL_STAGES, [{ kind: 'text' }])
    expect(planned.map((p) => p.needed)).toEqual([false, true, false, true, true])
    expect(planned[0].reason).toBe('No website to read.')
    expect(planned[2].reason).toBe('No project folder to scan.')
    expect(progressOf(planned)).toEqual({ done: 0, total: 3 })
    // With every kind of source all five steps apply.
    expect(progressOf(planStages(ALL_STAGES, [{ kind: 'url' }, { kind: 'document' }, { kind: 'code_folder' }])).total).toBe(5)
    // A step that already ran keeps what the core says, even without a source of its kind now.
    const ran = planStages([stage('read_site', 'done'), ...ALL_STAGES.slice(1)], [{ kind: 'text' }])
    expect(ran[0].needed).toBe(true)
    expect(progressOf(ran).done).toBe(1)
  })

  it('Analysis: says what will be read', () => {
    expect(describeSources([])).toBe('nothing yet')
    expect(describeSources([{ kind: 'text' }, { kind: 'text' }, { kind: 'url' }])).toBe('1 website, 2 texts')
    expect(describeSources([{ kind: 'code_folder' }])).toBe('1 project folder')
  })

  it('Sources: only the description and the website of the product are marked as mirrored, a text of the owner never', () => {
    const product = { websiteUrl: 'https://a.example/', description: 'About it' }
    expect(isMirroredSource({ kind: 'text', ref: 'About it', label: 'Description' }, product)).toBe(true)
    expect(isMirroredSource({ kind: 'text', ref: 'About it', label: 'My notes' }, product)).toBe(false)
    expect(isMirroredSource({ kind: 'url', ref: 'https://a.example/', label: 'a.example' }, product)).toBe(true)
    expect(isMirroredSource({ kind: 'url', ref: 'https://b.example/', label: 'b' }, product)).toBe(false)
    expect(isMirroredSource({ kind: 'text', ref: 'x', label: 'Description' }, { websiteUrl: null, description: null })).toBe(false)
  })

  it('Passport: "Approve all" takes proposed facts and assumptions, and leaves what needs a look', () => {
    const list = [
      claim({ id: 'fact' }),
      claim({ id: 'guess', kind: 'assumption' }),
      claim({ id: 'unknown', kind: 'unknown' }),
      claim({ id: 'conflict', kind: 'contradiction' }),
      claim({ id: 'code', unconfirmedAvailability: true }),
      claim({ id: 'done', status: 'approved' }),
      claim({ id: 'no', status: 'rejected' })
    ]
    const { approve, needLook } = approvableClaims(list)
    expect(approve.map((c) => c.id)).toEqual(['fact', 'guess'])
    expect(needLook.map((c) => c.id)).toEqual(['unknown', 'conflict', 'code'])
  })

  it('Settings: an engine status is split into lines, and "not used for automatic replies" is flagged as a limit', () => {
    const codex = splitEngineDetail(
      'Codex 0.169.0 is installed and answers. Writing: not tool-free (it can read files on this computer), so it is not used for automatic replies. Account missions: it works the account’s browser with full access.'
    )
    expect(codex.summary).toBe('Codex 0.169.0 is installed and answers.')
    expect(codex.writing).toMatch(/^Writing: not tool-free/)
    expect(codex.missions).toMatch(/^Account missions: /)
    expect(codex.limits).toBe(true)
    const claude = splitEngineDetail('Claude Code 2.1.325 is installed and answers. Writing: tool-free, it can only return text. Account missions: it works the account’s browser with full access.')
    expect(claude.limits).toBe(false)
    expect(splitEngineDetail('Codex was not found.')).toEqual({ summary: 'Codex was not found.', writing: null, missions: null, limits: false })
  })

  it('Launch path (BUG-012): five stages, the first one not done is the next step, each links to where it is worked on', () => {
    const facts = { hasSources: true, passportApproved: true, goals: 0, channels: 0, approvedPublications: 0 }
    const stages = launchStages('p1', facts)
    expect(stages.map((s) => s.id)).toEqual(['product', 'passport', 'goal', 'channel', 'publication'])
    expect(stages.map((s) => s.state)).toEqual(['done', 'done', 'current', 'todo', 'todo'])
    expect(stages.map((s) => s.href)).toEqual(['#/setup/sources?product=p1', '#/setup/passport?product=p1', '#/setup/goal?product=p1', '#/channels?product=p1', '#/posts?product=p1'])
    expect(launchProgress(stages)).toBe('2 of 5 done')
    // A stage is done by its own fact: a channel connected before the goal was written is done, the goal is still next.
    expect(launchStages('p1', { ...facts, channels: 1 }).map((s) => s.state)).toEqual(['done', 'done', 'current', 'done', 'todo'])
    expect(launchStages('p1', { hasSources: true, passportApproved: true, goals: 1, channels: 2, approvedPublications: 1 }).every((s) => s.state === 'done')).toBe(true)
    expect(launchStages('p1', { ...facts, passportApproved: false }).find((s) => s.state === 'current')?.id).toBe('passport')
  })

  it('Launch path (BUG-064): the passport stage asks to build and approve it, and every stage has the words of its button', () => {
    const stages = launchStages('p1', { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0 })
    expect(stages.find((s) => s.id === 'passport')?.todo).toBe('Build and approve the passport.')
    expect(stages.map((s) => s.action)).toEqual(['Add a source', 'Build the passport', 'Write a goal', 'Connect a channel', 'Write a publication'])
    // The Publication stage reads the drafts: with one waiting, the step is to approve it.
    expect(launchStages('p1', { hasSources: true, passportApproved: true, goals: 1, channels: 1, approvedPublications: 0, draftPublications: 1 }).at(-1)?.action).toBe('Approve a draft')
    expect(launchStages('p1', { hasSources: true, passportApproved: true, goals: 1, channels: 1, approvedPublications: 0, draftPublications: 0 }).at(-1)?.action).toBe('Write a publication')
  })

  it('Launch path (BUG-064, BUG-065): the next stage is the first stage that is not done, and none once every stage is done', () => {
    const facts = { hasSources: false, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0 }
    // Every stage in turn is the next one while the stages before it are done.
    expect(nextStage(launchStages('p1', facts))?.id).toBe('product')
    expect(nextStage(launchStages('p1', { ...facts, hasSources: true }))?.id).toBe('passport')
    expect(nextStage(launchStages('p1', { ...facts, hasSources: true, passportApproved: true }))?.id).toBe('goal')
    expect(nextStage(launchStages('p1', { ...facts, hasSources: true, passportApproved: true, goals: 1 }))?.id).toBe('channel')
    const publication = nextStage(launchStages('p1', { ...facts, hasSources: true, passportApproved: true, goals: 1, channels: 1 }))
    expect(publication).toMatchObject({ id: 'publication', href: '#/posts?product=p1', action: 'Write a publication' })
    expect(nextStage(launchStages('p1', { hasSources: true, passportApproved: true, goals: 1, channels: 1, approvedPublications: 1 }))).toBeNull()
    // A done stage in the middle does not move the next step: the first stage that is not done keeps it.
    const middle = nextStage(launchStages('p1', { ...facts, hasSources: true, passportApproved: true, channels: 1 }))
    expect(middle).toMatchObject({ id: 'goal', state: 'current', href: '#/setup/goal?product=p1', action: 'Write a goal' })
    expect(nextStage(launchStages('p1', { ...facts, hasSources: true, goals: 1, channels: 1 }))?.id).toBe('passport')
    expect(nextStage([])).toBeNull()
  })

  it('Product tabs (BUG-065): a tab keeps its filled action only while its own stage is the next one; every other tab points at the next stage', () => {
    const facts = { hasSources: true, passportApproved: false, goals: 0, channels: 0, approvedPublications: 0 }
    const accents = (over: Partial<LaunchFacts>) => {
      const stages = launchStages('p1', { ...facts, ...over })
      return Object.fromEntries(PRODUCT_TABS.map((tab) => [tab, (({ own, next }) => (own ? 'own' : (next?.id ?? 'none')))(tabAccent(stages, tab))]))
    }
    // A product with a source and no passport: Passport (and the Analysis that builds it) hold the accent; the finished Sources tab does not.
    expect(accents({})).toEqual({ sources: 'passport', passport: 'own', analysis: 'own', goal: 'passport', channels: 'passport', results: 'passport' })
    // Approved passport: the Goal tab is next, and the Passport and Analysis tabs hand the accent on.
    expect(accents({ passportApproved: true })).toEqual({ sources: 'goal', passport: 'goal', analysis: 'goal', goal: 'own', channels: 'goal', results: 'goal' })
    // Saved goal: Channels (and the Results tab, whose one action is "Connect a channel") hold it.
    expect(accents({ passportApproved: true, goals: 1 })).toEqual({ sources: 'channel', passport: 'channel', analysis: 'channel', goal: 'channel', channels: 'own', results: 'own' })
    // A connected channel: the Channels tab hands it on (its "Assess channel" and "Activate" are bezels); only Publication is left, and no tab is its own.
    expect(accents({ passportApproved: true, goals: 1, channels: 1 })).toEqual({ sources: 'publication', passport: 'publication', analysis: 'publication', goal: 'publication', channels: 'publication', results: 'publication' })
    // A product without a source: Sources holds it.
    expect(accents({ hasSources: false }).sources).toBe('own')
    // A done stage in the middle: a channel connected before the goal was written leaves the Goal tab as the owner.
    expect(accents({ passportApproved: true, channels: 1 })).toMatchObject({ goal: 'own', channels: 'goal' })
    // The path is complete: nothing is next, so no tab holds a filled button.
    expect(accents({ passportApproved: true, goals: 1, channels: 1, approvedPublications: 1 })).toEqual({ sources: 'none', passport: 'none', analysis: 'none', goal: 'none', channels: 'none', results: 'none' })
    expect(tabAccent(launchStages('p1', facts), 'goal').next).toMatchObject({ id: 'passport', href: '#/setup/passport?product=p1', action: 'Build the passport' })
  })

  /** One of the 32 combinations of the facts: each bit of the number is one fact. */
  const factsOf = (n: number): LaunchFacts => ({ hasSources: (n & 1) === 1, passportApproved: (n & 2) === 2, goals: (n & 4) === 4 ? 1 : 0, channels: (n & 8) === 8 ? 1 : 0, approvedPublications: (n & 16) === 16 ? 1 : 0 })

  it('Product tabs (BUG-065): whatever the facts, each tab either holds the filled action or points at the path\'s next stage, never both and never neither while a stage is left', () => {
    for (let n = 0; n < 32; n++) {
      const facts = factsOf(n)
      const stages = launchStages('p1', facts)
      const next = nextStage(stages)
      for (const tab of PRODUCT_TABS) {
        const accent = tabAccent(stages, tab)
        expect(accent.own && accent.next !== null).toBe(false)
        if (!accent.own) expect(accent.next).toEqual(next)
        if (!accent.own && next !== null) expect(accent.next?.state).toBe('current')
      }
      // At most one stage is next, so the owners are all tabs of that one stage: never two stages' accents on a screen.
      const owners = PRODUCT_TABS.filter((tab) => tabAccent(stages, tab).own)
      expect(owners.length).toBeLessThanOrEqual(2)
      for (const tab of owners) expect(TAB_STAGE[tab]).toBe(next?.id)
    }
  })

  it('Launch path (BUG-012): channels, approved publications and drafts are counted per product; replies do not count', () => {
    const pub = (productId: string, state: string, kind = 'standalone') => ({ opportunity: { productId, state, kind } }) as Parameters<typeof launchCounts>[1][number]
    const counts = launchCounts(
      [{ productId: 'a' }, { productId: 'a' }, { productId: 'b' }],
      [pub('a', 'ready'), pub('a', 'confirmed'), pub('a', 'sending'), pub('a', 'awaiting_approval'), pub('b', 'draft'), pub('b', 'confirmed', 'reply')]
    )
    expect(counts.get('a')).toEqual({ channels: 2, approvedPublications: 3, draftPublications: 1 })
    expect(counts.get('b')).toEqual({ channels: 1, approvedPublications: 0, draftPublications: 1 })
    expect(counts.get('c')).toBeUndefined()
  })

  it('Launch path (BUG-012): the Publication stage opens Posts for the product', () => {
    expect(postsHref('p 1')).toBe('#/posts?product=p+1')
    expect(postsHref(null)).toBe('#/posts')
    // The shell routes the link to Posts and takes the product out of it.
    expect(resolveRoute(postsHref('p 1'))).toMatchObject({ page: 'posts', productId: 'p 1', hash: '#/posts' })
  })

  it('Feed and Posts (BUG-017, BUG-018): "Connect a channel" opens the product\'s Channels screen, or Setup when there is no product', () => {
    expect(connectChannelHref('p 1')).toBe('#/channels?product=p+1')
    expect(connectChannelHref('')).toBe('#/setup')
    expect(connectChannelHref(null)).toBe('#/setup')
    expect(resolveRoute(connectChannelHref('p 1'))).toMatchObject({ page: 'channels', productId: 'p 1' })
  })

  it('Menu (BUG-016): the Inbox count is amber, and red only while one of the items is a failure', () => {
    expect(attentionCountTone([])).toBeNull()
    expect(attentionCountTone(['draft', 'approval', 'question', 'login', 'captcha', 'connection'])).toBe('attention')
    expect(attentionCountTone(['draft', 'error'])).toBe('error')
    expect(attentionCountTone(['unknown_result'])).toBe('error')
    // Only failures are red on the page too; a sign-in or a CAPTCHA waits for the owner, it is not an error.
    expect(Object.entries(KIND_TONE).filter(([, tone]) => tone === 'bad').map(([kind]) => kind)).toEqual(['error', 'unknown_result'])
  })

  it('Settings (BUG-015): only the recommended engine is filled, and only while no engine is in use', () => {
    const codex = { id: 'codex', installed: true, detail: 'Codex 0.169.0 is installed and answers. Writing: not tool-free (it can read files on this computer), so it is not used for automatic replies.' }
    const claude = { id: 'claude', installed: true, detail: 'Claude Code 2.1.325 is installed and answers. Writing: tool-free, it can only return text.' }
    // Codex is listed first, but it is not tool-free, so the tool-free Claude Code is the recommended one.
    expect(recommendedEngineId([codex, claude])).toBe('claude')
    expect(recommendedEngineId([codex, { ...claude, installed: false }])).toBeNull()
    expect(recommendedEngineId([])).toBeNull()
    expect(engineChoiceVariant('claude', 'claude', false)).toBe('primary')
    expect(engineChoiceVariant('codex', 'claude', false)).toBe('ghost')
    // Once an engine is in use, nothing on the card is filled any more.
    expect(engineChoiceVariant('claude', 'claude', true)).toBe('secondary')
    expect(engineChoiceVariant('codex', null, false)).toBe('ghost')
  })

  it('Channels (BUG-009): the reason the AI buttons are off names the place that fixes it', () => {
    const engines = [{ id: 'codex', ready: true, detail: '', label: 'Codex' }, { id: 'claude', ready: false, detail: 'Claude Code was not found.', label: 'Claude Code' }]
    const base = { productId: 'p1', approved: true, engineId: 'codex', engines, ready: true }
    expect(suggestionBlock(base)).toBeNull()
    expect(suggestionBlock({ ...base, approved: false })).toMatchObject({ text: 'Approve the product passport first so the suggestions fit it.', fix: { href: '#/setup/passport?product=p1' } })
    expect(suggestionBlock({ ...base, engineId: null })).toMatchObject({ text: 'Choose an AI engine in Settings first.', fix: { href: '#/settings' } })
    expect(suggestionBlock({ ...base, engineId: 'claude' })).toMatchObject({ text: 'Claude Code was not found.', fix: { href: '#/settings' } })
    // Nothing is blocked on a guess while the settings are still loading.
    expect(suggestionBlock({ ...base, engineId: undefined, ready: false })).toBeNull()
    expect(suggestionBlock({ ...base, approved: null })).toBeNull()
  })
})

describe('the website a product row shows (BUG-062)', () => {
  it('shows the host: no scheme, no "www.", no trailing slash, no path', () => {
    expect(websiteHost('https://northwind.example.com/')).toBe('northwind.example.com')
    expect(websiteHost('http://www.northwind.example.com')).toBe('northwind.example.com')
    expect(websiteHost('https://northwind-notes-team-workspace.example.com/products/meeting-notes?ref=1#top')).toBe('northwind-notes-team-workspace.example.com')
  })

  it('keeps a port, which tells two sites on one host apart', () => {
    expect(websiteHost('http://localhost:3000/')).toBe('localhost:3000')
  })

  it('keeps the raw text when it is not an address', () => {
    expect(websiteHost('northwind.example.com')).toBe('northwind.example.com')
    expect(websiteHost('not a url')).toBe('not a url')
    expect(websiteHost('')).toBe('')
  })
})

describe('the labels that tell products of one name apart (BUG-054)', () => {
  // Local time on purpose: the label shows the owner's clock, so a fixture built in local time reads the same in any time zone.
  const at = (hour: number, minute: number, second = 0): string => new Date(2026, 10, 14, hour, minute, second).toISOString()
  const product = (id: string, name: string, createdAt: string) => ({ id, name, createdAt })

  it('leaves a name that only one product has exactly as it is', () => {
    const labels = productLabels([product('p1', 'Northwind Notes', at(13, 46)), product('p2', 'Lumen Reader', at(14, 2))])
    expect(labels.get('p1')).toBe('Northwind Notes')
    expect(labels.get('p2')).toBe('Lumen Reader')
  })

  it('gives every product of a shared name its creation time, and leaves the others alone', () => {
    const labels = productLabels([product('p1', 'Natal charts', at(13, 46)), product('p2', 'Natal charts', at(15, 5)), product('p3', 'Lumen Reader', at(14, 2))])
    expect(labels.get('p1')).toBe('Natal charts · 14 Nov 13:46')
    expect(labels.get('p2')).toBe('Natal charts · 14 Nov 15:05')
    expect(labels.get('p3')).toBe('Lumen Reader')
  })

  it('compares names without case and without the spaces around them, and keeps each product\'s own spelling', () => {
    const labels = productLabels([product('p1', 'Natal Charts', at(9, 0)), product('p2', '  natal charts ', at(10, 0))])
    expect(labels.get('p1')).toBe('Natal Charts · 14 Nov 09:00')
    expect(labels.get('p2')).toBe('natal charts · 14 Nov 10:00')
  })

  it('gives the same labels whatever the order of the list', () => {
    const list = [product('p1', 'Twin', at(8, 0)), product('p2', 'Solo', at(8, 1)), product('p3', 'Twin', at(8, 2)), product('p4', 'Twin', at(8, 2, 30))]
    const forward = productLabels(list)
    const backward = productLabels([...list].reverse())
    for (const p of list) expect(backward.get(p.id)).toBe(forward.get(p.id))
  })

  it('adds a short id when two products of one name were created in the same minute', () => {
    const labels = productLabels([product('aaaa1111', 'Twin', at(8, 2)), product('bbbb2222', 'Twin', at(8, 2, 40)), product('cccc3333', 'Twin', at(9, 0))])
    expect(labels.get('aaaa1111')).toBe('Twin · 14 Nov 08:02 · #aaaa')
    expect(labels.get('bbbb2222')).toBe('Twin · 14 Nov 08:02 · #bbbb')
    expect(labels.get('cccc3333')).toBe('Twin · 14 Nov 09:00')
  })

  it('tells products apart by id when createdAt is the same too, and lengthens the id until it differs', () => {
    const same = at(8, 2)
    const labels = productLabels([product('abcd0001', 'Twin', same), product('abcd0002', 'Twin', same)])
    expect(labels.get('abcd0001')).toBe('Twin · 14 Nov 08:02 · #abcd0001')
    expect(labels.get('abcd0002')).toBe('Twin · 14 Nov 08:02 · #abcd0002')
  })

  it('never gives two products of the list one label', () => {
    const list = [
      product('a1', 'Same', at(7, 0)),
      product('a2', 'same', at(7, 0)),
      product('a3', 'SAME ', at(7, 0, 59)),
      product('b1', 'Other', at(7, 0)),
      product('b2', 'Other', 'not a date')
    ]
    const labels = [...productLabels(list).values()]
    expect(new Set(labels).size).toBe(list.length)
  })
})

describe('why a product cannot be deleted yet (BUG-046)', () => {
  it('says nothing while the product has no channel, so the confirm may be asked', () => {
    expect(deleteBlocker(0)).toBeNull()
  })

  it('names the one channel in the singular and says where to remove it', () => {
    expect(deleteBlocker(1)).toBe('This product still has 1 connected channel. Remove it on the Channels screen first.')
  })

  it('writes the plural properly, never "channel(s)"', () => {
    expect(deleteBlocker(2)).toBe('This product still has 2 connected channels. Remove them on the Channels screen first.')
    expect(deleteBlocker(12)).toBe('This product still has 12 connected channels. Remove them on the Channels screen first.')
    expect(deleteBlocker(2)).not.toMatch(/\(s\)/)
  })
})

describe('the model dropdown of an engine card', () => {
  const offered = [
    { id: 'opus', label: 'Opus 5.5', description: 'For complex work and everyday tasks' },
    { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', description: 'Fastest for quick answers' },
    { id: 'gpt-6.2-sol', label: 'gpt-6.2-sol', description: '' }
  ]

  it('starts with the engine\'s own default, then every model the engine lists, named the way the engine names it', () => {
    expect(modelOptions(offered, '')).toEqual([
      { value: '', label: DEFAULT_MODEL_OPTION },
      { value: 'opus', label: 'Opus 5.5 (opus)' },
      { value: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5 (claude-haiku-4-5-20251001)' },
      { value: 'gpt-6.2-sol', label: 'gpt-6.2-sol' }
    ])
    expect(modelOptions([], '')).toEqual([{ value: '', label: DEFAULT_MODEL_OPTION }])
  })

  it('keeps a model that was chosen and is no longer listed, marked, so the card never shows a choice it does not have', () => {
    expect(modelOptions(offered, 'opus')).toHaveLength(4)
    const options = modelOptions(offered, 'claude-old-1')
    expect(options.at(-1)).toEqual({ value: 'claude-old-1', label: 'claude-old-1 (the engine no longer lists it)' })
    expect(options).toHaveLength(5)
  })

  it('says what the engine says about the chosen model, or what the default means', () => {
    expect(modelNote(offered, 'opus')).toBe('For complex work and everyday tasks')
    expect(modelNote(offered, '')).toMatch(/uses the one it chooses itself/)
    expect(modelNote(offered, 'unlisted')).toBe('')
  })
})
