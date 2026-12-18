import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { translateText } from '../../shared/i18n'
import { openDatabase } from '../db/database'
import { Computer, EMAIL, PASSWORD } from '../testing/cloud-computers'
import { FakeCloud } from '../testing/fake-cloud'
import { FakeClock } from '../testing/fakes'
import { SIGN_IN_HERE_SIGNAL, fixUpRestored, rewritePaths } from './restore'
import { SecretsNotOpened, deriveSecretsKey, newSalt, openSecrets, sealSecrets } from './secrets-copy'
import { CLOUD_WORDS, cloudWordSamples } from './words'

const computers: Computer[] = []
afterEach(async () => {
  for (const computer of computers.splice(0)) await computer.core.shutdown().catch(() => undefined)
})

function world(): { cloud: FakeCloud; computer: (name: string) => Computer } {
  const clock = new FakeClock()
  const cloud = new FakeCloud(() => clock.now().getTime())
  return {
    cloud,
    computer: (name) => {
      const made = new Computer(cloud, clock, name)
      computers.push(made)
      return made
    }
  }
}

const NOW = '2026-11-08T12:00:00.000Z'

/** The other computer's work, with paths into its data folder, its own settings and accounts of every kind. */
function seedWork(a: Computer): void {
  const db = a.core.db
  a.file('media/a.png', 'picture a')
  db.prepare('INSERT INTO products (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
    'p1',
    'Product',
    `The picture is at ${a.dir}/media/a.png; a neighbour folder ${a.dir}-other/x stays.`,
    NOW,
    NOW
  )
  const source = db.prepare('INSERT INTO product_sources (id, product_id, kind, ref, label, scope_json, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
  source.run('s1', 'p1', 'file', '/Users/owner/Documents/notes.md', 'Notes', null, NOW)
  source.run('s2', 'p1', 'file', `${a.dir}/media/a.png`, 'Picture', JSON.stringify({ attachments: [{ path: `${a.dir}/media/a.png` }], folder: a.dir }), NOW)
  const account = db.prepare('INSERT INTO accounts (id, platform, label, identity, partition, status, created_at, access) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  account.run('browser-ready', 'reddit', 'Reddit', 'alice', 'persist:a', 'ready', NOW, 'browser')
  account.run('api-ready', 'telegram', 'Telegram', 'bot', 'persist:b', 'ready', NOW, 'api')
  account.run('browser-suspended', 'x', 'X', 'bob', 'persist:c', 'suspended', NOW, 'browser')
  a.core.settings.updateApp({ language: 'ru', startAtLogin: true, keepAwake: true, webMode: { enabled: true, port: 5099 } })
  a.core.settings.setRaw('automation.paused', true)
  a.core.settings.setRaw('lifecycle.shutdown', { at: 'A', clean: true })
}

describe('opening the work on another computer', () => {
  it('moves paths to this data folder, keeps this computer’s own settings, and asks the browser accounts to sign in again', async () => {
    const { computer } = world()
    const a = computer('Mac Studio')
    seedWork(a)
    await a.secrets.set('apikey:1', 'sk-secret')
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()

    const b = computer('MacBook Air')
    b.core.settings.setRaw('lifecycle.shutdown', { at: 'B', clean: true })
    b.core.settings.updateApp({ keepAwake: false })
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    const outcome = await b.restart()
    expect(outcome.applied).toBe(true)

    const db = b.core.db
    const product = db.prepare('SELECT description FROM products WHERE id = ?').get('p1') as { description: string }
    expect(product.description).toBe(`The picture is at ${b.dir}/media/a.png; a neighbour folder ${a.dir}-other/x stays.`)
    const inside = db.prepare('SELECT ref, scope_json FROM product_sources WHERE id = ?').get('s2') as { ref: string; scope_json: string }
    expect(inside.ref).toBe(`${b.dir}/media/a.png`)
    expect(JSON.parse(inside.scope_json)).toEqual({ attachments: [{ path: `${b.dir}/media/a.png` }], folder: b.dir })
    expect(db.prepare('SELECT ref FROM product_sources WHERE id = ?').get('s1')).toEqual({ ref: '/Users/owner/Documents/notes.md' })
    expect(readFileSync(join(b.dir, 'media', 'a.png'), 'utf8')).toBe('picture a')

    const app = b.core.settings.app()
    expect(app.language).toBe('ru')
    // This computer's own: what it had (keep awake off), or the default where it had nothing of its own (start at login, web mode).
    expect(app.startAtLogin).toBe(false)
    expect(app.keepAwake).toBe(false)
    expect(app.webMode.enabled).toBe(false)
    expect(b.core.settings.getRaw('automation.paused', false)).toBe(false)
    expect(b.core.settings.getRaw('lifecycle.shutdown', null)).toEqual({ at: 'B', clean: true })

    const accounts = db.prepare('SELECT id, status, identity, last_check_signal AS signal FROM accounts ORDER BY id').all()
    expect(accounts).toEqual([
      { id: 'api-ready', status: 'ready', identity: 'bot', signal: null },
      { id: 'browser-ready', status: 'login_required', identity: 'alice', signal: SIGN_IN_HERE_SIGNAL },
      { id: 'browser-suspended', status: 'suspended', identity: 'bob', signal: null }
    ])
    expect(await b.secrets.get('apikey:1')).toBe('sk-secret')
    const logs = b.logs()
    expect(logs).toContain('1 account that works in the browser must be signed in again on this computer.')
    expect(logs.some((line) => line.startsWith('Addresses of files were changed to this computer'))).toBe(true)
  })

  it('a changed password leaves the secrets unopened, says so, and the next save copies this Mac’s secrets', async () => {
    const { cloud, computer } = world()
    const a = computer('Mac Studio').withWork()
    await a.secrets.set('apikey:1', 'sk-secret')
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()
    cloud.setPassword(EMAIL, 'a brand new password')

    const b = computer('MacBook Air')
    await b.desk.signIn(EMAIL, 'a brand new password')
    await b.desk.takeOver()
    const outcome = await b.restart()
    expect(outcome.applied).toBe(true)
    expect(b.desk.view()).toMatchObject({ role: 'holder', secretsNotOpened: true })
    expect(b.logs()).toContain(CLOUD_WORDS.secretsNotOpened)
    expect(await b.secrets.get('apikey:1')).toBeNull()

    await b.secrets.set('apikey:2', 'entered again')
    await b.desk.saveNow()
    const desk = cloud.deskOf(EMAIL)
    const manifest = JSON.parse((cloud.objectOf(EMAIL, desk?.snapshotKey as string) as Buffer).toString('utf8')) as { vault: { key: string } }
    const key = await deriveSecretsKey('a brand new password', desk?.vaultSalt as string)
    expect(openSecrets(key, cloud.objectOf(EMAIL, manifest.vault.key) as Buffer)).toEqual({ 'apikey:2': 'entered again' })
  })

  it('a copy saved by a newer application is refused before anything is replaced', async () => {
    const { cloud, computer } = world()
    const a = computer('Mac Studio').withWork()
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()
    const key = cloud.deskOf(EMAIL)?.snapshotKey as string
    const user = [...cloud.objects.keys()].find((k) => k.endsWith(key)) as string
    const manifest = JSON.parse((cloud.objects.get(user) as Buffer).toString('utf8')) as { schemaVersion: number; appVersion: string }
    cloud.objects.set(user, Buffer.from(JSON.stringify({ ...manifest, schemaVersion: 999_999, appVersion: '9.9.9' })))

    const b = computer('MacBook Air')
    b.core.settings.setRaw('mine', 'kept')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    expect(b.relaunches).toBe(0)
    expect(b.desk.view()).toMatchObject({ role: 'taking', problem: expect.stringContaining('newer version of the application (9.9.9)') })
    expect(b.core.settings.getRaw('mine', null)).toBe('kept')
  })

  it('a file that arrives damaged stops the download and nothing is replaced', async () => {
    const { cloud, computer } = world()
    const a = computer('Mac Studio').withWork()
    a.file('media/a.png', 'picture a')
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()
    const file = [...cloud.objects.keys()].find((k) => k.includes('/files/')) as string
    cloud.objects.set(file, Buffer.from('something else'))

    const b = computer('MacBook Air')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    expect(b.relaunches).toBe(0)
    expect(b.desk.view().problem).toBe(CLOUD_WORDS.brokenCopy)
    expect(existsSync(join(b.dir, 'media', 'a.png'))).toBe(false)
    const outcome = await b.restart()
    expect(outcome.applied).toBe(false)
    expect(b.desk.view().role).toBe('taking')
  })
})

describe('the fixes of a restored database', () => {
  it('are safe to repeat and touch only paths inside the old data folder', () => {
    const db = openDatabase(':memory:')
    const old = '/Users/a/Library/Application Support/Product Promotion Desk'
    db.prepare('INSERT INTO products (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run('p', old, `${old}/media/x.png and ${old}x/y`, NOW, NOW)
    // The offline restore connection has no research service. The persistent trigger must still
    // compile for every UPDATE and continue to reject any actual historical edit.
    db.prepare("INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s','p',?,?)").run(NOW, NOW)
    db.prepare("INSERT INTO research_questions (study_id, version, question, created_at) VALUES ('s',1,'What did people buy?',?)").run(NOW)
    db.prepare("INSERT INTO research_conclusions (id, study_id, question_version, text, evidence, created_at) VALUES ('snapshot','s',1,'A family rented a venue.','[]',?)").run(NOW)
    const frozen = db.prepare("SELECT * FROM research_conclusions WHERE id = 'snapshot'").get()
    const fresh = '/Users/b/Library/Application Support/Product Promotion Desk'
    expect(rewritePaths(db, old, fresh)).toBeGreaterThan(0)
    fixUpRestored(db, { oldDir: old, newDir: fresh, own: null, fromAnotherComputer: false })
    expect(db.prepare('SELECT name, description FROM products').get()).toEqual({ name: fresh, description: `${fresh}/media/x.png and ${old}x/y` })
    expect(db.prepare("SELECT * FROM research_conclusions WHERE id = 'snapshot'").get()).toEqual(frozen)
    expect(() => db.prepare("UPDATE research_conclusions SET text = 'changed' WHERE id = 'snapshot'").run()).toThrow(/never rewritten/)
    db.close()
  })
})

describe('the secrets copy', () => {
  it('opens only with the key of the same password and salt', async () => {
    const salt = newSalt()
    const key = await deriveSecretsKey(PASSWORD, salt)
    const sealed = sealSecrets(key, { 'apikey:1': 'sk-secret' })
    expect(sealed.includes(Buffer.from('sk-secret'))).toBe(false)
    expect(openSecrets(await deriveSecretsKey(PASSWORD, salt), sealed)).toEqual({ 'apikey:1': 'sk-secret' })
    expect(() => openSecrets(Buffer.alloc(32, 1), sealed)).toThrow(SecretsNotOpened)
  })
})

describe('the words of the cloud copy', () => {
  it('every line the owner can see has its Russian', () => {
    for (const line of cloudWordSamples()) {
      const ru = translateText(line, 'ru')
      expect(ru, line).not.toBe(line)
      expect(ru, line).toMatch(/[а-яё]/i)
      // No English sentence is left inside (names, versions, paths and units may stay).
      expect(ru.replace(/\/[^\s;,]+/g, '').replace(/MacBook Air|Mac Studio|Mac|HTTP/g, ''), line).not.toMatch(/\b(the|is|was|and|to|of|cloud|computer|work)\b/i)
    }
  })
})
