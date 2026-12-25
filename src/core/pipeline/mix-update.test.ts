// The own updates of the content mix (DEC-033): written from the owner's notes only, checked against them, and the notes themselves.

import { afterEach, describe, expect, it } from 'vitest'
import { MIX_RETRY_MAX_MS, MIX_WAITING_CAP } from './mix'
import { UPDATE_SYSTEM } from './draft-prompt'
import { addressesNotInNote, numbersNotInNote } from './update-check'
import { closeWorld, makeClaim, makeWorld, type World } from './test-fixture'
import { DAY, NOTE, UPDATE, mix, mixTools } from './mix-fixture'

let world: World
afterEach(async () => {
  await closeWorld(world)
})

const { withMix, run, drafts, count, script, note } = mixTools(() => world)

describe('an own update, written from the owner\'s note only', () => {
  it('waits for a note without trying, and does not call that a failure', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', UPDATE)
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(0)
    expect(count('mix_state')).toBe(0)
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(card.kinds.find((k) => k.kind === 'own_update')?.problem).toMatch(/Waiting for a note/)
    expect(card.unusedUpdates).toBe(0)
  })

  it('writes a draft from the oldest unused note, marks the note used by it, and writes nothing from a note twice', async () => {
    world = makeWorld({ mode: 'approval' })
    world.setRole(world.account.id, { name: 'astrologer', voice: 'Plain and warm.' })
    script('draft.update', UPDATE)
    const first = await note()
    world.clock.advance(1000)
    await note('Started a newsletter')
    withMix(mix({ kind: 'own_update', everyDays: 1 }))
    expect(await run()).toBe(1)
    const [opp] = drafts()
    expect(opp.state).toBe('draft')
    expect(opp.reason).toMatch(/^From your content mix\. Own update, from your note: "Fixed the bug/)
    expect(world.core.repos.latestDraft(opp.id)).toMatchObject({ author: 'ai', text: UPDATE.text, usedClaimLineageIds: [] })
    const notes = await world.core.router.call('updates.list', { productId: world.product.id })
    expect(notes.find((n) => n.id === first)?.usedInOpportunityId).toBe(opp.id)
    expect(notes.filter((n) => n.usedInOpportunityId === null)).toHaveLength(1)
    // the prompt carries the note, the role and the rule; it carries no claim to rest on
    const prompt = world.engine.calls[0].prompt
    expect(world.engine.calls[0].system).toBe(UPDATE_SYSTEM)
    expect(prompt).toContain(NOTE)
    expect(prompt).toContain('astrologer')
    expect(prompt).not.toContain('Newsletter')
    expect(prompt).not.toContain('birth date, time and place')
    // the next one waits for its day, and then uses the other note
    world.clock.advance(2 * DAY)
    expect(await run()).toBe(1)
    expect(world.engine.calls[1].prompt).toContain('Started a newsletter')
    world.clock.advance(2 * DAY)
    expect(await run()).toBe(0) // no unused note left
    expect(world.engine.calls).toHaveLength(2)
  })

  it('tells the AI who writes, from the profile of the login: what the person is about and what the person is for', async () => {
    world = makeWorld({ mode: 'approval' })
    world.core.db
      .prepare(
        `INSERT INTO profiles (id, label, product_id, role_name, role_voice, platforms_json, purpose, strategy, first_name, last_name, display_name, username, birth_date, gender, place, about, website, picture_idea, reasons_json, picture_file, status, created_at, updated_at)
         VALUES ('p1', 'Mara', ?, 'astrologer', 'Warm.', '[]', 'Show real charts to curious people', '', 'Mara', 'K', 'Mara K', 'mara', '1990-01-01', 'female', 'Lisbon', 'I read charts for fun and build tools for it.', '', '', '{}', NULL, 'approved', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`
      )
      .run(world.product.id)
    world.core.db.prepare('UPDATE accounts SET profile_id = ? WHERE id = ?').run('p1', world.account.id)
    script('draft.update', UPDATE)
    await note()
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
    const prompt = world.engine.calls[0].prompt
    expect(prompt).toContain('I read charts for fun and build tools for it.')
    expect(prompt).toContain('Show real charts to curious people')
    expect(prompt).toContain('Mara K')
  })

  it('does not tell the AI what a profile says that the owner has not approved', async () => {
    world = makeWorld({ mode: 'approval' })
    world.core.db
      .prepare(
        `INSERT INTO profiles (id, label, product_id, role_name, role_voice, platforms_json, purpose, strategy, first_name, last_name, display_name, username, birth_date, gender, place, about, website, picture_idea, reasons_json, picture_file, status, created_at, updated_at)
         VALUES ('p2', 'Mara', ?, 'astrologer', 'Warm.', '[]', 'A purpose nobody has read', '', 'Mara', 'K', 'Mara K', 'mara', '1990-01-01', 'female', 'Lisbon', 'A biography nobody has read.', '', '', '{}', NULL, 'proposed', '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`
      )
      .run(world.product.id)
    world.core.db.prepare('UPDATE accounts SET profile_id = ? WHERE id = ?').run('p2', world.account.id)
    script('draft.update', UPDATE)
    await note()
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
    expect(world.engine.calls[0].prompt).not.toContain('A biography nobody has read.')
    expect(world.engine.calls[0].prompt).not.toContain('A purpose nobody has read')
  })

  const refused: [string, Record<string, unknown>, RegExp, string?][] = [
    ['a number the note does not contain', { text: 'I fixed the birth time bug that hit 1200 users.' }, /number the note does not contain \(1200\)/],
    ['an address the note does not contain', { text: 'I fixed the birth time bug, details on https://elsewhere.example.com/post.' }, /elsewhere\.example\.com/],
    ['a link the note does not contain, in the link field', { link: 'https://elsewhere.example.com' }, /elsewhere\.example\.com/],
    ['a fact the model says it added', { addsFactsBeyondNote: true }, /something the note does not/],
    ['a price', { text: 'I fixed the birth time bug. It costs $9 a month.' }, /price/],
    ['a discount, though the note names the number', { text: 'I fixed the birth time bug, and there is 20% off today.' }, /discount/, `${NOTE}, 20 of them`],
    ['a number written in words', { text: 'I fixed the birth time bug that hit two thousand people.' }, /numbers? the note does not contain \(two, thousand\)/],
    ['a number written in other digits', { text: 'I fixed the birth time bug for ٣٠٠ people.' }, /number the note does not contain/],
    ['a fraction', { text: 'I fixed the birth time bug in ½ of the charts.' }, /number the note does not contain/],
    ['an address on the note\'s host that the note does not give', { text: `${NOTE}. See https://github.com/someone-else/malware.`, link: null }, /someone-else\/malware/, `${NOTE}, code at https://github.com/owner/repo`],
    ['an address on the note\'s host in the link field that the note does not give', { link: 'https://github.com/someone-else/malware' }, /someone-else\/malware/, `${NOTE}, code at https://github.com/owner/repo`],
    ['an answer that does not say whether it added anything', { addsFactsBeyondNote: undefined }, /something the note does not/],
    ['a credential', { text: 'I fixed the birth time bug. The password: hunter2 works.' }, /credential/]
  ]
  for (const [name, bad, reason, text] of refused) {
    it(`refuses ${name}, keeps the note unused and records the failure`, async () => {
      world = makeWorld({ mode: 'approval' })
      script('draft.update', { ...UPDATE, ...bad })
      const id = await note(text)
      withMix(mix({ kind: 'own_update' }))
      expect(await run()).toBe(0)
      expect(drafts()).toHaveLength(0)
      expect((await world.core.router.call('updates.list', { productId: world.product.id })).find((n) => n.id === id)?.usedInOpportunityId).toBeNull()
      const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
      expect(card.kinds.find((k) => k.kind === 'own_update')?.problem).toMatch(reason)
    })
  }

  it('never states a price in an own update, even when the note and an approved fact name it: a price is for the posts that cite their fact', async () => {
    world = makeWorld({ mode: 'approval', claims: [makeClaim('c1', 'The plan costs $9 a month.')] })
    script('draft.update', { ...UPDATE, text: 'I lowered the price to $9 a month.' })
    await note('Lowered the price to $9 a month')
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(0)
    expect(drafts()).toHaveLength(0)
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).kinds.find((k) => k.kind === 'own_update')?.problem).toMatch(/price/)
  })

  it('lets the note\'s own numbers and address through, and the product\'s own site', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', { ...UPDATE, text: 'Version 2.1 is out: details on https://github.com/owner/repo, product at https://natalmystic.com.', link: 'https://github.com/owner/repo' })
    await note('Released version 2.1, notes at https://github.com/owner/repo')
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
  })

  it('does not hold it against the note when the AI itself fails, and ends the scan: the other channels would meet the same', async () => {
    world = makeWorld({ mode: 'approval' })
    world.engine.on('draft.update', async () => {
      throw new Error('the engine is not running')
    })
    const mine = await note()
    world.clock.advance(1000)
    await note('Started a newsletter') // a second note: a channel that went on would write from it
    withMix(mix({ kind: 'own_update' }))
    world.addChannel({ target: 'r/second', mode: 'approval', settings: { mix: mix({ kind: 'own_update' }) } })
    world.addChannel({ target: 'r/third', mode: 'approval', settings: { mix: mix({ kind: 'own_update' }) } })
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(1)
    const row = (await world.core.router.call('updates.list', { productId: world.product.id })).find((n) => n.id === mine)
    expect(row?.failedTries).toBe(0)
    expect(row?.usedInOpportunityId).toBeNull()
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).kinds.find((k) => k.kind === 'own_update')?.problem).toMatch(/last try failed/)
  })

  it('tries a note once per scan, however many channels of the product want it', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', { ...UPDATE, text: 'I fixed it for 5000 people.' })
    const mine = await note()
    withMix(mix({ kind: 'own_update' }))
    world.addChannel({ target: 'r/second', mode: 'approval', settings: { mix: mix({ kind: 'own_update' }) } })
    world.addChannel({ target: 'r/third', mode: 'approval', settings: { mix: mix({ kind: 'own_update' }) } })
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(1)
    expect((await world.core.router.call('updates.list', { productId: world.product.id })).find((n) => n.id === mine)?.failedTries).toBe(1)
  })

  it('gives the note back when its post was rejected before anything was sent, so it can be written again or removed', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', UPDATE)
    const mine = await note()
    withMix(mix({ kind: 'own_update', everyDays: 1 }))
    expect(await run()).toBe(1)
    const used = (): Promise<string | null | undefined> => world.core.router.call('updates.list', { productId: world.product.id }).then((l) => l.find((n) => n.id === mine)?.usedInOpportunityId)
    expect(await used()).not.toBeNull()
    await expect(world.core.router.call('updates.remove', { id: mine })).rejects.toMatchObject({ code: 'invalid_state' })
    await world.core.router.call('opportunities.reject', { id: drafts()[0]!.id, reason: 'The wording is poor' })
    // the first thing that looks is the card: it counts the note as usable again
    expect((await world.core.router.call('mix.get', { channelId: world.channel.id })).unusedUpdates).toBe(1)
    expect(await used()).toBeNull()
    world.clock.advance(2 * DAY)
    expect(await run()).toBe(1) // written again from the same note
    expect(drafts()).toHaveLength(2)
    // and when the first thing that looks is the job
    await world.core.router.call('opportunities.reject', { id: drafts()[1]!.id })
    world.clock.advance(2 * DAY)
    expect(await run()).toBe(1)
    expect(drafts()).toHaveLength(3)
    await world.core.router.call('opportunities.reject', { id: drafts()[2]!.id })
    await world.core.router.call('updates.remove', { id: mine })
    expect(await world.core.router.call('updates.list', { productId: world.product.id })).toHaveLength(0)
  })

  it('keeps the note of a post that was sent, or may have been: the news was told', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', UPDATE)
    const mine = await note()
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
    const id = drafts()[0]!.id
    for (const sent of ['confirmed', 'unknown', 'sending'] as const) {
      world.core.db.prepare('DELETE FROM send_actions').run()
      const draft = world.core.db.prepare('SELECT id FROM drafts WHERE opportunity_id = ?').get(id) as { id: string }
      world.core.db.pragma('foreign_keys = OFF')
      world.core.db
        .prepare(`INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, authorization_basis) VALUES (?, ?, ?, 'none', 'h', ?, 'd', ?, ?, 'owner')`)
        .run(`act-${sent}`, id, draft.id, world.account.id, sent, world.core.clock.now().toISOString())
      world.core.db.pragma('foreign_keys = ON')
      world.core.db.prepare("UPDATE opportunities SET state = 'cancelled' WHERE id = ?").run(id)
      const listed = await world.core.router.call('updates.list', { productId: world.product.id })
      expect(listed.find((n) => n.id === mine)?.usedInOpportunityId).toBe(id)
    }
    world.core.db.prepare("UPDATE send_actions SET state = 'failed'").run() // it never went out
    const listed = await world.core.router.call('updates.list', { productId: world.product.id })
    expect(listed.find((n) => n.id === mine)?.usedInOpportunityId).toBeNull()
  })

  it('lets the note\'s own bare domain through: "Launched on producthunt.com" may be repeated', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', { ...UPDATE, text: 'I launched on producthunt.com today.' })
    await note('Launched on producthunt.com')
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
  })

  it('adds no reminder about the connection when the post names the product, and the owner approves it as it is', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', { ...UPDATE, text: 'Natal Mystic now keeps the birth time where it belongs.' })
    await note()
    withMix(mix({ kind: 'own_update' }))
    expect(await run()).toBe(1)
    const [opp] = drafts()
    expect(opp.reason).not.toMatch(/connected|connection/i)
    expect((await world.core.router.call('opportunities.approve', { id: opp.id })).opportunity.state).toBe('ready')
    expect(count('approvals')).toBe(1)
  })

  it('does not write from a note of another product, nor from a note that was used already, when asked directly', async () => {
    world = makeWorld({ mode: 'approval' })
    const other = world.addProduct('Other')
    const foreign = (await world.core.router.call('updates.add', { productId: other.id, text: 'Something else' })).id
    script('draft.update', UPDATE)
    const mine = await note()
    const flow = (await import('./publications')).PublicationsFlow
    const publications = new flow(world.core, world.store)
    await expect(publications.suggestUpdate(world.channel.id, foreign)).rejects.toMatchObject({ code: 'not_found' })
    await publications.suggestUpdate(world.channel.id, mine)
    await expect(publications.suggestUpdate(world.channel.id, mine)).rejects.toMatchObject({ code: 'invalid_state' })
    expect(drafts()).toHaveLength(1)
    expect(world.engine.calls).toHaveLength(1) // the second was refused before the AI was asked
  })

  it('writes one post from a note when two are asked for at once: the second finds the note taken', async () => {
    world = makeWorld({ mode: 'approval' })
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    world.engine.on('draft.update', async () => {
      await gate
      return JSON.stringify(UPDATE)
    })
    const mine = await note()
    const publications = new (await import('./publications')).PublicationsFlow(world.core, world.store)
    const first = publications.suggestUpdate(world.channel.id, mine).catch((e: unknown) => e)
    const second = publications.suggestUpdate(world.channel.id, mine).catch((e: unknown) => e)
    await new Promise((resolve) => setImmediate(resolve))
    release()
    const outcomes = await Promise.all([first, second])
    expect(outcomes.filter((o) => o instanceof Error)).toHaveLength(1)
    expect(outcomes.find((o) => o instanceof Error)).toMatchObject({ code: 'invalid_state' })
    expect(drafts()).toHaveLength(1)
  })

  it('sets a note aside after three failed tries, goes on with the next one, and says so when none is left', async () => {
    world = makeWorld({ mode: 'approval' })
    script('draft.update', { ...UPDATE, text: 'I fixed it for 5000 people.' })
    const stuck = await note('Cut the price')
    world.clock.advance(1000)
    const later = await note('Started a newsletter')
    withMix(mix({ kind: 'own_update', everyDays: 1 }))
    for (let i = 0; i < 3; i += 1) {
      expect(await run()).toBe(0)
      world.clock.advance(MIX_RETRY_MAX_MS + 1000)
    }
    expect(world.engine.calls).toHaveLength(3)
    expect((await world.core.router.call('updates.list', { productId: world.product.id })).find((n) => n.id === stuck)?.failedTries).toBe(3)
    // the oldest note is set aside: the next one is used
    script('draft.update', { ...UPDATE, text: 'I started a newsletter.' })
    expect(await run()).toBe(1)
    expect(world.engine.calls[3].prompt).toContain('Started a newsletter')
    expect(world.engine.calls[3].prompt).not.toContain('Cut the price')
    const notes = await world.core.router.call('updates.list', { productId: world.product.id })
    expect(notes.find((n) => n.id === later)?.usedInOpportunityId).not.toBeNull()
    // only the one that was set aside is left: nothing is tried, and the card says why
    world.clock.advance(2 * DAY)
    expect(await run()).toBe(0)
    expect(world.engine.calls).toHaveLength(4)
    const card = await world.core.router.call('mix.get', { channelId: world.channel.id })
    expect(card.unusedUpdates).toBe(0)
    expect(card.kinds.find((k) => k.kind === 'own_update')?.problem).toMatch(/could not make a post from a note/)
  })
})

describe('numbers of a post against its note', () => {
  it('finds the numbers that the note does not contain, and reads 1,5 and 1.5 as one', () => {
    expect(numbersNotInNote('I fixed 3 bugs in 2 days, version 2.1.', 'Fixed 3 bugs, version 2.1')).toEqual(['2'])
    expect(numbersNotInNote('It takes 1,5 seconds.', 'It takes 1.5 seconds')).toEqual([])
    expect(numbersNotInNote('No numbers here.', 'Nothing')).toEqual([])
    expect(numbersNotInNote('12 and 12 and 13', 'none')).toEqual(['12', '13'])
  })

  it('reads number words, other scripts and the ways of writing a thousand', () => {
    expect(numbersNotInNote('It reached two thousand people.', 'Fixed a bug')).toEqual(['two', 'thousand'])
    expect(numbersNotInNote('Three bugs fixed.', 'Fixed 3 bugs')).toEqual([]) // the word is the amount of the digit
    expect(numbersNotInNote('A dozen bugs.', 'Fixed 12 bugs')).toEqual([])
    expect(numbersNotInNote('Fixed one bug.', 'Fixed a bug')).toEqual([]) // "one" is mostly a pronoun
    expect(numbersNotInNote('٣٠٠ users, ½ of them, ３ days, ² and Ⅷ', 'none')).toHaveLength(5)
    expect(numbersNotInNote('1,000 users', 'Reached 1000 users')).toEqual([])
    expect(numbersNotInNote('1000 users', 'Reached 1,000 users')).toEqual([])
    expect(numbersNotInNote('1 000 users', 'Reached 1000 users')).toEqual(['1', '000']) // a space is not a separator it knows: refused, never let through
    expect(numbersNotInNote('1,500 users', 'Reached 1,000 users')).toEqual(['1.500'])
  })
})

describe('addresses of a post against its note', () => {
  it('lets through what the note gives, in full or below it, and what is on another host or on the product site', () => {
    const note = 'Code at https://github.com/owner/repo, docs on docs.example.com'
    expect(addressesNotInNote('See github.com/owner/repo and https://github.com/owner/repo/issues/3', note, null)).toEqual([])
    expect(addressesNotInNote('See https://github.com/someone-else/malware', note, null)).toEqual(['github.com/someone-else/malware'])
    expect(addressesNotInNote('See https://github.com/owner/repository', note, null)).toEqual(['github.com/owner/repository'])
    expect(addressesNotInNote('See https://github.com/owner', note, null)).toEqual(['github.com/owner'])
    expect(addressesNotInNote('See https://docs.example.com/guide', note, null)).toEqual(['docs.example.com/guide']) // the host alone allows the host alone
    expect(addressesNotInNote('See docs.example.com', note, null)).toEqual([])
    expect(addressesNotInNote('See https://elsewhere.example.org/x', note, null)).toEqual([]) // another host is the safety check's business
    expect(addressesNotInNote('See https://github.com/anything', note, 'github.com')).toEqual([]) // the product's own site is allowed anywhere
  })
})

describe('the notes', () => {
  it('adds a note as a line, lists the newest first, and removes a note that was not used', async () => {
    world = makeWorld({ mode: 'approval' })
    const a = await world.core.router.call('updates.add', { productId: world.product.id, text: '  Fixed   the\nbug  ' })
    expect(a.text).toBe('Fixed the bug')
    world.clock.advance(1000)
    await world.core.router.call('updates.add', { productId: world.product.id, text: 'Second' })
    expect((await world.core.router.call('updates.list', { productId: world.product.id })).map((n) => n.text)).toEqual(['Second', 'Fixed the bug'])
    await world.core.router.call('updates.remove', { id: a.id })
    expect(await world.core.router.call('updates.list', { productId: world.product.id })).toHaveLength(1)
  })

  it('refuses an empty note, a long one, a product that does not exist, and removing a note a post was written from', async () => {
    world = makeWorld({ mode: 'approval' })
    await expect(world.core.router.call('updates.add', { productId: world.product.id, text: '   ' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(world.core.router.call('updates.add', { productId: world.product.id, text: 'x'.repeat(501) })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(world.core.router.call('updates.add', { productId: 'nope', text: 'x' })).rejects.toMatchObject({ code: 'not_found' })
    script('draft.update', UPDATE)
    const id = await note()
    withMix(mix({ kind: 'own_update' }))
    await run()
    await expect(world.core.router.call('updates.remove', { id })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(world.core.router.call('updates.remove', { id: 'nope' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('the ask for a note, in the attention list', () => {
  const asks = async (): Promise<string[]> => (await world.core.router.call('attention.list', undefined)).filter((i) => i.id.startsWith('note:')).map((i) => i.title)

  it('asks what is new when an own update is due and no note is left, and stops asking when a note exists', async () => {
    world = makeWorld({ mode: 'approval' })
    withMix(mix({ kind: 'own_update', everyDays: 7 }))
    expect(await asks()).toEqual([`Tell what is new for ${world.channel.target}`])
    const item = (await world.core.router.call('attention.list', undefined)).find((i) => i.id.startsWith('note:'))
    expect(item).toMatchObject({ kind: 'question', refType: 'channel', refId: world.channel.id })
    await note()
    expect(await asks()).toEqual([])
  })

  it('does not ask when the kind is off, the channel cannot work, 3 posts already wait, or the next update is not due yet', async () => {
    world = makeWorld({ mode: 'approval' })
    withMix(mix({ kind: 'own_update', enabled: false }))
    expect(await asks()).toEqual([])
    withMix(mix({ kind: 'own_update' }))
    world.setMode(world.channel.id, 'observe')
    expect(await asks()).toEqual([])
    world.setMode(world.channel.id, 'approval')
    world.core.db.prepare("INSERT INTO mix_state (channel_id, kind, last_draft_at, last_attempt_at, last_error) VALUES (?, 'own_update', ?, ?, NULL)").run(world.channel.id, world.core.clock.now().toISOString(), world.core.clock.now().toISOString())
    expect(await asks()).toEqual([])
    world.clock.advance(8 * DAY)
    expect(await asks()).toHaveLength(1)
    for (let i = 0; i < MIX_WAITING_CAP; i += 1) await world.core.router.call('publications.create', { channelId: world.channel.id, draft: { text: `Mine ${i}` } })
    expect(await asks()).toEqual([])
  })

  it('is found by the job too: a scan that finds a note missing tells the attention list to look again', async () => {
    world = makeWorld({ mode: 'approval' })
    withMix(mix({ kind: 'own_update' }))
    let told = 0
    world.core.events.subscribe((event) => {
      if (event.type === 'changed' && event.scope === 'channels') told += 1
    })
    expect(await run()).toBe(0)
    expect(told).toBeGreaterThan(0)
  })
})
