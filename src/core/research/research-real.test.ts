// A non-sensitive fixture and the installed tool-free engine exercise the real research prompt,
// parser, persistence and activity boundary without accessing an account or posting.
// PPD_REAL_RESEARCH=1 npx vitest run src/core/research/research-real.test.ts
import { describe, expect, it } from 'vitest'
import { ClaudeCodeEngine } from '../../ai/claude-code'
import { RedditConnector } from '../../connectors/reddit/connector'
import { listing, postThing, seedChannel } from '../../connectors/test-helpers'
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
})
