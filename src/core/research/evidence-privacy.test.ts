// What the evidence store repairs and masks later: the owner's words, saved conclusions and every generic copy of a guarded thread.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudyRef } from '../../shared/research'
import type { Channel } from '../../shared/types'
import { FindingStore } from '../pipeline/findings'
import type { Ingestor } from '../pipeline/ingest'
import { closeWorld, type World } from '../pipeline/test-fixture'
import type { ResearchEvidence } from './evidence'
import { openEvidence, story } from './evidence-fixture'

// Review findings R50-R54 and R112-R116: the owner's words, one quote, saved conclusions, and every generic copy of a guarded thread.
describe('research evidence, privacy repairs', () => {
  let world: World
  let evidence: ResearchEvidence
  let ref: StudyRef
  beforeEach(async () => { ({ world, evidence, ref } = await openEvidence()) })
  afterEach(() => closeWorld(world))
  const all = (sql: string, ...args: unknown[]) => world.core.db.prepare(sql).all(...args) as Record<string, unknown>[]

  it('keeps ordinary words of an owner\'s correction and of a conclusion as they were typed', async () => {
    const [id] = evidence.intake(ref, [story({ url: 'https://forum.test/t/menu', origin: 'web_search', summary: 'kids menu was needed', spending: 'Paid 1500-2000 per party', title: '', quote: '' })]).added
    expect(evidence.list(ref)[0]).toMatchObject({ summary: 'kids menu was needed', spending: 'Paid 1500-2000 per party' })
    const corrected = await world.core.router.call('research.evidence.correct', { ...ref, evidenceId: id!, changes: { summary: 'The kids menu decided it', outcome: 'my kids love pizza' } })
    expect(corrected).toMatchObject({ summary: 'The kids menu decided it', outcome: 'my kids love pizza' })
    const text = 'Kids love magicians; kids activities are the main cost.'
    expect(evidence.recordConclusion(ref, { questionVersion: 1, text, evidenceIds: [id!] })).toMatchObject({ text, evidence: [{ summary: 'The kids menu decided it' }] })
    expect(JSON.stringify(all('SELECT * FROM research_conclusions')) + JSON.stringify(all('SELECT * FROM research_corrections'))).not.toContain('[name]')
  })

  it('does not copy the stored quote into an extracted field when a story is labelled again', () => {
    const quote = 'we could finally sit down while somebody else cleaned'
    const [id] = evidence.intake(ref, [story({ url: 'https://forum.test/t/cleanup', origin: 'owner_link', summary: 'A family paid for cleanup.', title: '', quote })]).added
    const labels = { payment: 'paid' as const, price: '', scenario: 'purchase' as const, theme: 'Cleanup', stances: [] }
    const labelled = evidence.labelFromSummary({ ...ref, evidenceId: id! }, { fields: { situation: quote, difficulty: `They said: ${quote}!`, action: 'Hired a cleaner', outcome: '', spending: '' }, labels, names: [], version: 1, assumptions: [] })
    expect(labelled).toBe(true)
    expect(evidence.list(ref)[0]).toMatchObject({ quote, situation: '', difficulty: '', action: 'Hired a cleaner' })
    expect(JSON.stringify(all('SELECT * FROM research_evidence')).split(quote)).toHaveLength(2)
  })

  it('masks a child\'s name identified later in every view of a saved conclusion and leaves the saved row marked, not silently changed', async () => {
    const [id] = evidence.intake(ref, [story({ url: 'https://forum.test/t/pony', origin: 'owner_link', summary: 'Sophie, the eldest, wanted a pony ride and the family paid for it.', title: '', quote: 'Sophie loved the pony' })]).added
    const analysis = await world.core.router.call('research.analysis', ref)
    const saved = evidence.recordConclusion(ref, { questionVersion: 1, text: 'Families pay for rides.', evidenceIds: [id!], analysis: analysis.current })
    expect(saved.evidence[0]!.summary).toContain('Sophie')
    const labels = { payment: 'paid' as const, price: '', scenario: 'purchase' as const, theme: 'Rides', stances: [] }
    expect(evidence.labelFromSummary({ ...ref, evidenceId: id! }, { fields: { situation: '', difficulty: '', action: 'Paid for a ride', outcome: '', spending: '' }, labels, names: ['Sophie'], version: 1, assumptions: [] })).toBe(true)
    const shown = await world.core.router.call('research.evidence', ref)
    expect(shown.items[0]).toMatchObject({ summary: '[name], the eldest, wanted a pony ride and the family paid for it.', quote: '[name] loved the pony' })
    expect(shown.conclusions[0]).toMatchObject({ id: saved.id, createdAt: saved.createdAt, text: 'Families pay for rides.',
      evidence: [{ evidenceId: id, summary: '[name], the eldest, wanted a pony ride and the family paid for it.', quote: '[name] loved the pony' }],
      privacyRedaction: { reason: 'privacy', fields: expect.arrayContaining(['summary', 'quote']) } })
    const snapshots = (await world.core.router.call('research.analysis', ref)).snapshots
    expect(JSON.stringify(shown.conclusions) + JSON.stringify(snapshots) + JSON.stringify(all('SELECT * FROM research_conclusions'))).not.toContain('Sophie')
    expect(snapshots[0]!.privacyRedaction).toMatchObject({ reason: 'privacy' })
  })

  it('shows a conclusion saved under older rules by today\'s rules, in both views, without rewriting the saved row', async () => {
    const [id] = evidence.intake(ref, [story({ url: 'https://forum.test/t/venue', origin: 'owner_link', summary: 'A family chose a venue.', title: '', quote: '' })]).added
    const analysis = (await world.core.router.call('research.analysis', ref)).current
    const old = { ...analysis, stories: analysis.stories.map((s) => ({ ...s, evidence: { ...s.evidence, summary: 'Liam (5) and Noah (3) came too' } })),
      assumptions: [{ id: 'a', statement: 'Call the venue at 305-555-1234 before March 14', questionVersion: 1 }] }
    world.core.db.prepare('INSERT INTO research_conclusions (id, study_id, question_version, text, evidence, created_at, analysis_json) VALUES (?, ?, 1, ?, ?, ?, ?)').run(
      'old', ref.studyId, 'Parents said their eldest Sophie chose; write to jane at gmail dot com.',
      JSON.stringify([{ evidenceId: id, url: 'https://forum.test/t/venue', origin: 'owner_link', channel: '', summary: 'Liam (5) and Noah (3) came too', quote: 'Sophie said yes' }]),
      '2024-01-01T00:00:00.000Z', JSON.stringify(old))
    const before = JSON.stringify(all('SELECT * FROM research_conclusions'))
    const [conclusion] = evidence.conclusions(ref)
    expect(conclusion).toMatchObject({ text: 'Parents said their eldest [name] chose; write to [contact].',
      evidence: [{ summary: '[name] (5) and [name] (3) came too', quote: '[name] said yes' }],
      privacyRedaction: { reason: 'privacy', redactedAt: '2024-01-01T00:00:00.000Z', fields: ['quote', 'summary', 'text'] } })
    const [snapshot] = (await world.core.router.call('research.analysis', ref)).snapshots
    expect(snapshot!.result.stories[0]!.evidence.summary).toBe('[name] (5) and [name] (3) came too')
    // An assumption is the owner's own line: the telephone and the date of the plan stay.
    expect(JSON.stringify(snapshot!.result.assumptions)).toContain('Call the venue at 305-555-1234 before March 14')
    expect(snapshot!.privacyRedaction).toMatchObject({ reason: 'privacy', fields: ['summary'] })
    expect(JSON.stringify(all('SELECT * FROM research_conclusions'))).toBe(before)
    // A conclusion with nothing to mask carries no mark.
    const plain = evidence.recordConclusion(ref, { questionVersion: 1, text: 'Families pay for venues.', evidenceIds: [id!] })
    expect(plain.privacyRedaction).toBeUndefined()
  })

  describe('generic copies of a guarded thread', () => {
    const words = 'My daughter Emma turned 5 and we paid 400 for the venue, call me 305-555-1234'
    const guardedUrl = 'https://www.reddit.com/r/test/comments/1web1/party_help/'
    const LEAK = /Emma|305-555|paid 400|banner/

    /** One product with two Reddit channels, another product on the same community, and everything the generic reader keeps of three threads. */
    function seed(): { first: Channel; second: Channel; foreign: Channel } {
      const db = world.core.db
      db.prepare("UPDATE accounts SET platform = 'reddit', identity = 'brand_account' WHERE id = ?").run(world.account.id)
      const first = world.addChannel({ platform: 'reddit', accountId: world.account.id })
      const second = world.addChannel({ platform: 'reddit', accountId: world.account.id })
      const other = world.addProduct('Natal Mystic')
      const foreign = world.addChannel({ productId: other.id, platform: 'reddit', accountId: world.account.id })
      const discussion = db.prepare("INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'then', 'then')")
      const comment = db.prepare("INSERT INTO comments (id, discussion_id, channel_id, external_id, author, body, url, is_own, content_hash, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'h', 'then', 'then')")
      const finding = db.prepare("INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, stage, relation, about, thread, analysis, created_at, updated_at, body) VALUES (?, ?, ?, ?, ?, ?, ?, 'read', ?, ?, ?, ?, 'then', 'then', ?)")
      const findingComment = db.prepare("INSERT INTO finding_comments (id, finding_id, position, depth, author, text, url, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, 'then')")
      const image = db.prepare("INSERT INTO finding_images (id, finding_id, position, source_url, alt, created_at) VALUES (?, ?, 0, 'https://i.test/a.jpg', ?, 'then')")
      const translation = db.prepare("INSERT INTO finding_translations (finding_id, language, signature, result_json, created_at) VALUES (?, 'ru', 's', ?, 'then')")
      const assist = db.prepare("INSERT INTO finding_assists (finding_id, language, signature, result_json, created_at) VALUES (?, 'ru', 's', ?, 'then')")
      const person = db.prepare("INSERT INTO people (id, product_id, handle, platform, created_at, updated_at) VALUES (?, ?, ?, 'reddit', 'then', 'then')")
      const meeting = db.prepare("INSERT INTO people_interactions (person_id, met_as, product_id, kind, channel_id, at, url, post_title, text, source_key) VALUES (?, ?, ?, 'comment', ?, 'then', ?, ?, ?, ?)")
      person.run('mom', world.product.id, 'party_mom')
      person.run('their-mom', other.id, 'party_mom')
      const threads: [string, Channel, string, string, string][] = [
        ['g1', first, 't3_1web1', 'https://reddit.com/comments/1web1', 'party_dad'], ['g2', second, 't3_1web1', 'https://reddit.com/comments/1web1', 'party_dad'],
        ['own', first, 't3_ours', 'https://reddit.com/comments/ours', 'brand_account'], ['plain', first, 't3_plain', 'https://reddit.com/comments/plain', 'party_dad'],
        ['theirs', foreign, 't3_1web1', 'https://reddit.com/comments/1web1', 'party_dad']
      ]
      for (const [id, channel, externalId, url, author] of threads) {
        const productId = channel.productId
        discussion.run(id, channel.id, externalId, url, `Title: ${words}`, author, `Post: ${words}`)
        comment.run(`${id}-c`, id, channel.id, `t1_${id}`, 'party_mom', `Comment: ${words}`, `${url}/_/${id}`, 0)
        comment.run(`${id}-o`, id, channel.id, `t1_${id}o`, 'brand_account', 'Our own reply stays whole.', `${url}/_/${id}o`, 1)
        meeting.run(productId === world.product.id ? 'mom' : 'their-mom', productId === world.product.id ? 'mom' : 'their-mom', productId, channel.id, `${url}/_/${id}`, `Title: ${words}`, `Comment: ${words}`, `c:${channel.id}:t1_${id}`)
        const feedUrl = `${url.replace('reddit.com/comments', 'www.reddit.com/r/test/comments')}/title`
        finding.run(`${id}-f`, productId, channel.id, feedUrl, `Feed: ${words}`, feedUrl, author, `About ${words}`, `About ${words}`, `Thread ${words}`, `Analysis ${words}`, `Body: ${words}`)
        findingComment.run(`${id}-fc`, `${id}-f`, 0, 'party_mom', `Said: ${words}`, '')
        findingComment.run(`${id}-fo`, `${id}-f`, 1, 'brand_account', 'Our own Feed reply stays whole.', '')
        meeting.run(productId === world.product.id ? 'mom' : 'their-mom', productId === world.product.id ? 'mom' : 'their-mom', productId, channel.id, feedUrl, `Feed: ${words}`, `Said: ${words}`, `f:${channel.id}:${id}`)
        image.run(`${id}-i`, `${id}-f`, 'Emma blowing candles, 305-555-1234 on the banner')
        translation.run(`${id}-f`, JSON.stringify({ title: `Заголовок: ${words}`, body: `Текст: ${words}`, comments: [{ position: 0, text: `Сказала: ${words}` }] }))
        assist.run(`${id}-f`, JSON.stringify({ about: `Объяснение: ${words}`, followUps: [] }))
      }
      return { first, second, foreign }
    }
    const TABLES = ['discussions', 'comments', 'findings', 'finding_comments', 'finding_images', 'finding_translations', 'finding_assists', 'people_interactions']
    /** What each table holds for the rows whose id (or the id of the post they hang on) starts with one of the prefixes. */
    const kept = (prefixes: string[]): string => {
      const of = (row: Record<string, unknown>): string => String(row.id ?? row.finding_id ?? row.source_key)
      return TABLES.map((table) => JSON.stringify(all(`SELECT * FROM ${table}`).filter((row) => prefixes.some((prefix) => of(row).startsWith(prefix) || of(row).endsWith(`:${prefix}`) || of(row).endsWith(`:t1_${prefix}`))))).join('\n')
    }

    it('reduces every table for a thread a web search found, in every channel of the product, and nothing else', () => {
      const { first } = seed()
      const untouched = kept(['own', 'plain', 'theirs'])
      expect(kept(['g1', 'g2'])).toMatch(LEAK)
      // Found on the web: the record has no channel, and the thread is guarded all the same (R51).
      const taken = evidence.intake(ref, [story({ url: guardedUrl, origin: 'web_search', summary: 'A family paid for a venue.', title: '', quote: '' })])
      expect(taken.added).toHaveLength(1)
      expect(all('SELECT * FROM research_threads')).toEqual([])
      expect(kept(['g1', 'g2'])).not.toMatch(LEAK)
      expect(kept(['own', 'plain', 'theirs'])).toBe(untouched)
      // The rows themselves stay: the generic reader still knows the thread, its comments and the person.
      expect(all("SELECT id, title, body FROM discussions WHERE id IN ('g1', 'g2') ORDER BY id")).toEqual([
        { id: 'g1', title: '[source text omitted]', body: '[source text omitted]' }, { id: 'g2', title: '[source text omitted]', body: '[source text omitted]' }])
      expect(all("SELECT id, body FROM comments WHERE discussion_id = 'g1' ORDER BY id")).toEqual([{ id: 'g1-c', body: '[source text omitted]' }, { id: 'g1-o', body: 'Our own reply stays whole.' }])
      expect(all("SELECT text FROM finding_comments WHERE finding_id = 'g1-f' ORDER BY position")).toEqual([{ text: '[source text omitted]' }, { text: 'Our own Feed reply stays whole.' }])
      expect(all("SELECT text, post_title FROM people_interactions WHERE product_id = ? AND channel_id = ? AND source_key NOT LIKE '%own' AND source_key NOT LIKE '%plain'", world.product.id, first.id))
        .toEqual([{ text: '', post_title: '' }, { text: '', post_title: '' }])
      expect(all("SELECT alt FROM finding_images WHERE finding_id = 'g1-f'")).toEqual([{ alt: '' }])
      expect(all("SELECT * FROM finding_translations WHERE finding_id IN ('g1-f', 'g2-f')")).toEqual([])
      expect(all("SELECT * FROM finding_assists WHERE finding_id IN ('g1-f', 'g2-f')")).toEqual([])

      // Monitoring reads the thread afterwards: nothing of a stranger is stored again, and the Feed does not take the post (R51, R52).
      const account = world.core.repos.account(first.accountId)
      const ingestor = (world.core.services.monitor as unknown as { ingestor: Ingestor }).ingestor
      ingestor.ingest(world.refresh(first), account, [{ externalId: 't3_1web1', url: guardedUrl, title: "Liam's party at 77 Ocean Drive", author: 'party_dad', body: words.repeat(14), postedAt: 'then',
        comments: [{ externalId: 't1_new', parentExternalId: 't3_1web1', author: 'party_mom', body: words.repeat(14), url: 'https://reddit.com/comments/1web1/_/new', postedAt: 'then' }] }])
      const findings = new FindingStore(world.core)
      expect(findings.addPending(world.product.id, first.id, { externalId: 't3_1web1', url: guardedUrl, title: "Liam's party at 77 Ocean Drive", author: 'party_dad', body: '', postedAt: 'then', comments: [] }, false)).toBe(false)
      expect(findings.applyBody(first.id, guardedUrl, words)).toBe(0)
      expect(kept(['g1', 'g2']) + JSON.stringify(all("SELECT * FROM comments WHERE external_id = 't1_new'"))).not.toMatch(/Emma|305-555|paid 400|Ocean Drive|Liam/)
      expect(kept(['own', 'plain', 'theirs'])).toBe(untouched)
    })

    it('keeps our own post and its translation when the guarded thread is our own, without the strangers\' words in it', () => {
      const { first } = seed()
      evidence.registerThread(ref, { channelId: first.id, externalId: 't3_ours', url: 'https://reddit.com/comments/ours' })
      expect(all("SELECT title, body FROM discussions WHERE id = 'own'")).toEqual([{ title: `Title: ${words}`, body: `Post: ${words}` }])
      expect(all("SELECT title, body, thread, analysis FROM findings WHERE id = 'own-f'")).toEqual([{ title: `Feed: ${words}`, body: `Body: ${words}`, thread: '', analysis: '' }])
      expect(all("SELECT alt FROM finding_images WHERE finding_id = 'own-f'")).toEqual([{ alt: 'Emma blowing candles, 305-555-1234 on the banner' }])
      expect(all("SELECT result_json FROM finding_translations WHERE finding_id = 'own-f'").map((row) => JSON.parse(String(row.result_json))))
        .toEqual([{ title: `Заголовок: ${words}`, body: `Текст: ${words}`, comments: [] }])
      expect(all("SELECT * FROM finding_assists WHERE finding_id = 'own-f'")).toEqual([])
      // A stranger's answer under our own post stays a meeting with that person, under our title, without their words.
      expect(all("SELECT text, post_title FROM people_interactions WHERE source_key LIKE '%own' ORDER BY id")).toEqual([
        { text: '', post_title: `Title: ${words}` }, { text: '', post_title: `Feed: ${words}` }])
      expect(all("SELECT body FROM comments WHERE id = 'own-c'")).toEqual([{ body: '[source text omitted]' }])
      expect(kept(['plain', 'theirs', 'g1', 'g2'])).toMatch(LEAK)
    })

    it('reduces the copies that stay when a linked thread is taken out of the generic reader', () => {
      const { first } = seed()
      const untouched = kept(['own', 'plain', 'theirs'])
      evidence.quarantineGenericThread(world.product.id, first.id, 't3_1web1')
      expect(kept(['g1', 'g2'])).not.toMatch(LEAK)
      expect(kept(['own', 'plain', 'theirs'])).toBe(untouched)
    })
  })
})
