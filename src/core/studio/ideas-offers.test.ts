// What the application offers as ideas without the AI.

import { afterEach, describe, expect, it } from 'vitest'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { ideaCalls } from './ideas-fixture'

let world: World
afterEach(async () => closeWorld(world))
const { pid, call } = ideaCalls(() => world)

describe('what the application already knows, offered as ideas without the AI', () => {
  it("offers the Feed themes that carry an idea, the audience's questions, the dates ahead and the unused notes, and stops offering what became an idea", async () => {
    world = makeWorld()
    world.clock.set('2026-11-27T12:00:00.000Z')
    const now = world.clock.now().toISOString()
    const themes = [
      {
        id: 't1',
        name: 'Birth time unknown',
        summary: 'Many do not know theirs.',
        idea: 'Explain what a chart can say without it.',
        postIds: []
      },
      {
        id: 't2',
        name: 'No idea given',
        summary: 'Talk.',
        idea: '',
        postIds: []
      }
    ]
    world.core.db.prepare("INSERT INTO feed_analyses (id, product_id, channel_id, channel_key, days, signature, result_json, created_at) VALUES ('fa1', ?, NULL, '', 30, 's', ?, ?)").run(pid(), JSON.stringify({ themes }), now)
    world.core.db.prepare("INSERT INTO feed_analyses (id, product_id, channel_id, channel_key, days, signature, result_json, created_at) VALUES ('fa2', ?, NULL, 'x', 7, 's', 'broken', ?)").run(pid(), now)
    world.core.db
      .prepare(
        "INSERT INTO audience_words (id, product_id, kind, text, hidden, created_at, updated_at) VALUES ('w1', ?, 'question', 'What if I do not know my birth time?', 0, ?, ?), ('w2', ?, 'phrase', 'my big three', 0, ?, ?), ('w3', ?, 'objection', 'These apps are all the same', 1, ?, ?)"
      )
      .run(pid(), now, now, pid(), now, now, pid(), now, now)
    await call('seasonal.addDate', {
      productId: pid(),
      name: 'Shop birthday',
      month: 12,
      day: 1
    })
    const used = await call('updates.add', {
      productId: pid(),
      text: 'Already posted about'
    })
    world.core.db.prepare("UPDATE product_updates SET used_in_opportunity_id = 'some-post' WHERE id = ?").run(used.id)
    await call('updates.add', {
      productId: pid(),
      text: 'Added a moon calendar'
    })

    let view = await call('studio.ideas.sources', { productId: pid() })
    expect(view.counts).toEqual({ feed: 1, words: 1, dates: 1, notes: 1 })
    expect(view.items.map((i) => [i.kind, i.title, i.detail, i.sourceNote])).toEqual([
      ['feed', 'Birth time unknown', 'Explain what a chart can say without it.', 'Birth time unknown'],
      ['words', 'What if I do not know my birth time?', '', 'What if I do not know my birth time?'],
      ['dates', 'Shop birthday, 2026-12-01', '', 'Shop birthday, 2026-12-01'],
      ['notes', 'Added a moon calendar', '', '']
    ])

    const item = view.items[0]!
    const added = await call('studio.ideas.add', {
      productId: pid(),
      title: item.title,
      detail: item.detail,
      source: 'feed',
      sourceNote: item.sourceNote
    })
    expect(added).toMatchObject({
      source: 'feed',
      sourceNote: 'Birth time unknown',
      scores: null
    })
    // Rejected or kept, it is not offered a second time.
    await call('studio.ideas.update', { id: added.id, status: 'rejected' })
    view = await call('studio.ideas.sources', { productId: pid() })
    expect(view.counts).toEqual({ feed: 0, words: 1, dates: 1, notes: 1 })
    expect(world.engine.calls).toHaveLength(0)
  })
})
