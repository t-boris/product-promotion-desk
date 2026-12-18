// A non-sensitive fixture and the installed tool-free engine exercise the real research prompt,
// parser, persistence and activity boundary without accessing an account or posting.
// PPD_REAL_RESEARCH=1 npx vitest run src/core/research/research-real.test.ts
import { describe, expect, it } from 'vitest'
import { ClaudeCodeEngine } from '../../ai/claude-code'
import { RedditConnector } from '../../connectors/reddit/connector'
import { commentThing, listing, postThing, seedChannel, threadJson } from '../../connectors/test-helpers'
import { makeTestCore } from '../testing/fakes'

describe.skipIf(process.env.PPD_REAL_RESEARCH !== '1')('research with an installed tool-free AI engine', () => {
  it('reads synthetic buyer stories, labels them, retains citations and exposes safe live activity', { timeout: 420_000 }, async () => {
    const engine = new ClaudeCodeEngine()
    const status = await engine.check()
    expect(status.installed && status.ready, 'Claude Code must be installed and ready').toBe(true)
    const app = makeTestCore({ engines: [engine], connectors: [new RedditConnector({ pacingMs: 0 })] })
    try {
      const { productId, channel, page } = seedChannel(app)
      const study = await app.core.router.call('research.create', { productId, question: 'What did families do about party cleanup?', hypothesis: 'Families pay for help with cleanup' })
      const ref = { productId, studyId: study.id }
      const bodies = [
        'After our celebration in Miami there was a large mess. We gave a cleaning service $120 for the work and were happy with the tidy room.',
        'We changed our plans and celebrated outside with a small picnic. We picked up our rubbish ourselves and did not spend any money on cleaners.',
        'We are still comparing the available options for cleaning after a party. We have asked some venues for prices but have not hired anyone.'
      ]
      page.route('/r/test/new.json', listing(bodies.map((selftext, i) => postThing({ id: `story${i}`, selftext }))))
      const { plan } = await app.core.router.call('research.search', ref)
      const running = app.core.router.call('research.search.run', { ...ref, version: study.version, plan: { ...plan, web: false, channelIds: [channel.id] } })
      let sawRunning = false
      const poll = setInterval(() => {
        if (app.core.aiActivity.list().some((task) => task.subject === study.id && task.status === 'running')) sawRunning = true
      }, 100)
      try {
        const result = await running
        expect(result.results[0]).toMatchObject({ status: 'found', found: 3 })
      } finally {
        clearInterval(poll)
      }
      const analysis = await app.core.router.call('research.analysis', ref)
      expect(analysis.current.sample.scenarios.purchase.evidenceIds).toHaveLength(1)
      expect(analysis.current.sample.scenarios.alternative.evidenceIds).toHaveLength(1)
      expect(analysis.current.sample.scenarios.search.evidenceIds).toHaveLength(1)
      expect(analysis.current.stories.map((story) => story.evidence.url).sort()).toEqual(bodies.map((_, i) => `https://reddit.com/comments/story${i}`).sort())
      expect(analysis.current.stories.every((story) => story.labelled)).toBe(true)
      const activity = app.core.aiActivity.list().filter((task) => task.subject === study.id)
      expect(sawRunning).toBe(true)
      expect(activity.some((task) => task.status === 'done' && task.lines.some((line) => line.startsWith('Finished in')))).toBe(true)
      const saved = JSON.stringify(app.core.db.prepare('SELECT * FROM research_evidence').all()) + JSON.stringify(activity)
      for (const body of bodies) expect(saved).not.toContain(body)
      expect(page.writes).toEqual([])
      console.log('Real Claude Code research: 3 canonical citations, 1 purchase, 1 alternative, 1 search, safe live task progress and zero connector writes.')
    } finally {
      await app.core.shutdown()
    }
  })

  it('summarizes synthetic thread replies, translates a story and calculates a conclusion after a labelling retry', { timeout: 600_000 }, async () => {
    const engine = new ClaudeCodeEngine()
    const status = await engine.check()
    expect(status.installed && status.ready, 'Claude Code must be installed and ready').toBe(true)
    const app = makeTestCore({ engines: [engine], connectors: [new RedditConnector({ pacingMs: 0 })] })
    try {
      const { productId, accountId, page } = seedChannel(app, { identity: 'synthetic_owner' })
      app.core.db.prepare("INSERT INTO profiles (id, label, kind, role_name, created_at, updated_at) VALUES ('owner', 'Owner', 'personal', 'Founder', 'then', 'then')").run()
      app.core.db.prepare("UPDATE accounts SET profile_id = 'owner' WHERE id = ?").run(accountId)
      const study = await app.core.router.call('research.create', { productId, question: 'What did families do about party cleanup?' })
      const ref = { productId, studyId: study.id }
      const titles = (): string[] => app.core.aiActivity.list().filter((task) => task.subject === study.id && task.status === 'done').map((task) => task.title)

      // Reply summarising: the owner's own thread with two synthetic buyer replies.
      const replies = [
        'After our party at home we paid a cleaning company $90 to tidy everything, and it saved our evening.',
        'We held ours in a public garden instead, carried the rubbish away ourselves and spent nothing on cleaning.'
      ]
      page.route('/r/test/comments/abc.json', threadJson({ id: 'abc', author: 'synthetic_owner', title: 'How did you handle cleanup after a party?', numComments: replies.length },
        replies.map((body, i) => commentThing({ id: `reply${i}`, parent: 't3_abc', postId: 'abc', author: `synthetic_buyer_${i}`, created: 1_760_000_000 + i, body }))))
      const questions = await app.core.router.call('research.questions', ref)
      const target = questions.targets[0]!
      await app.core.router.call('research.questions.link', {
        ...ref, questionVersion: questions.questionVersion, channelId: target.channelId, targetKey: target.key, url: 'https://www.reddit.com/r/test/comments/abc/title/'
      })
      const refreshed = await app.core.router.call('research.replies.refresh', ref)
      expect(refreshed.threads[0]).toMatchObject({ lastError: null, storyCount: 2, uniqueMessages: 2 })
      expect(titles()).toContain('Summarizing thread replies')
      const collected = (await app.core.router.call('research.analysis', ref)).current.stories
      expect(collected).toHaveLength(2)
      expect(collected.every((story) => story.labelled && story.evidence.summary.length > 20)).toBe(true)
      expect(collected.map((story) => story.payment).sort()).toEqual(['free', 'paid'])

      // Translate: into the application's language, with the stored story left as it was.
      app.core.settings.updateApp({ language: 'ru' })
      const paid = collected.find((story) => story.payment === 'paid')!
      const translation = await app.core.router.call('research.evidence.translate', { ...ref, evidenceId: paid.evidence.id })
      expect(translation.summary).toMatch(/[а-яё]{4}/i)
      expect(translation.summary).not.toBe(paid.evidence.summary)
      expect(titles()).toContain('Translating research story')
      expect((await app.core.router.call('research.evidence', ref)).items.find((item) => item.id === paid.evidence.id)!.summary).toBe(paid.evidence.summary)
      app.core.settings.updateApp({ language: 'en' })

      // Calculate: one story lost its AI labels, as after an interrupted labelling; Calculate labels it again and records the conclusion.
      app.core.db.prepare('UPDATE research_story_analysis SET labelled = 0 WHERE evidence_id = ?').run(paid.evidence.id)
      expect((await app.core.router.call('research.analysis', ref)).current.stories.find((story) => story.evidence.id === paid.evidence.id)!.labelled).toBe(false)
      const calculated = await app.core.router.call('research.analysis.recalculate', { ...ref, version: study.version })
      expect(titles()).toContain('Labelling research story')
      expect(calculated.labelIssue ?? null).toBeNull()
      expect(calculated.current.stories.every((story) => story.labelled)).toBe(true)
      expect(calculated.current.stories.find((story) => story.evidence.id === paid.evidence.id)!.payment).toBe('paid')
      expect(calculated.snapshots).toHaveLength(1)
      expect(calculated.snapshots[0]!.result.sample.stories.evidenceIds).toHaveLength(2)

      const saved = JSON.stringify(app.core.db.prepare('SELECT * FROM research_evidence').all()) + JSON.stringify(app.core.aiActivity.list())
      for (const body of replies) expect(saved).not.toContain(body)
      expect(saved).not.toContain('synthetic_buyer_')
      expect(page.writes).toEqual([])
      console.log('Real Claude Code research: 2 thread replies summarized (1 paid, 1 free), 1 story translated into Russian, 1 story labelled again by Calculate, 1 conclusion recorded, zero connector writes.')
    } finally {
      await app.core.shutdown()
    }
  })
})
