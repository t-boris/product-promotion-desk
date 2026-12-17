import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TicketError } from '../ports'
import { Computer, EMAIL, PASSWORD } from '../testing/cloud-computers'
import { FakeCloud } from '../testing/fake-cloud'
import { FakeClock, makeTestCore } from '../testing/fakes'
import { CLOUD_SECRETS_KEY, CLOUD_SESSION_KEY, deriveSecretsKey, openSecrets } from './secrets-copy'
import type { Manifest } from './snapshot'
import { CLOUD_WORDS } from './words'

const computers: Computer[] = []
afterEach(async () => {
  for (const computer of computers.splice(0)) await computer.core.shutdown().catch(() => undefined)
})

function world(): { cloud: FakeCloud; clock: FakeClock; computer: (name: string, options?: ConstructorParameters<typeof Computer>[3]) => Computer } {
  const clock = new FakeClock()
  const cloud = new FakeCloud(() => clock.now().getTime())
  return {
    cloud,
    clock,
    computer: (name, options) => {
      const made = new Computer(cloud, clock, name, options)
      computers.push(made)
      return made
    }
  }
}

const manifestOf = (cloud: FakeCloud): Manifest => {
  const key = cloud.deskOf(EMAIL)?.snapshotKey
  if (!key) throw new Error('no snapshot')
  return JSON.parse((cloud.objectOf(EMAIL, key) as Buffer).toString('utf8')) as Manifest
}

const ticket = (core: Computer['core']) => core.tickets.issue({ actionId: 'a1', contentHash: 'h', accountId: 'acc', destination: 'd' })

/** A computer that holds the work, with some of it: files that travel and files that never do, a secret. */
async function holder(make: ReturnType<typeof world>['computer'], name = 'Mac Studio'): Promise<Computer> {
  const a = make(name).withWork()
  a.file('media/a.png', 'picture a')
  a.file('post-pictures/p.jpg', 'post picture')
  a.file('profiles/p1/pic.png', 'profile picture')
  a.file('media/work/scratch.png', 'the AI work folder')
  a.file('media/incoming-123.png', 'still being added')
  a.file('chrome-profiles/x/Cookies', 'a sign-in')
  a.file('Partitions/y/Cookies', 'a sign-in')
  await a.secrets.set('apikey:1', 'sk-secret')
  await a.desk.createAccount(EMAIL, PASSWORD)
  await a.desk.idle()
  return a
}

describe('switching the cloud copy on', () => {
  it('claims the desk and uploads the database, the files that travel and the secrets, saying nothing secret in the log', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)

    expect(a.desk.view()).toMatchObject({ signedIn: true, role: 'holder', active: true, email: EMAIL, computerName: 'Mac Studio' })
    const desk = cloud.deskOf(EMAIL)
    expect(desk).toMatchObject({ holderName: 'Mac Studio', generation: 1 })
    const manifest = manifestOf(cloud)
    expect(Object.keys(manifest.files).sort()).toEqual(['media/a.png', 'post-pictures/p.jpg', 'profiles/p1/pic.png'])
    expect(cloud.keysOf(EMAIL, 'files/')).toHaveLength(3)
    expect(manifest).toMatchObject({ computerName: 'Mac Studio', dataDir: a.dir, appVersion: '0.0.0-test' })
    expect(manifest.schemaVersion).toBeGreaterThan(0)

    // The secrets travel encrypted with the key from the password; the session and the key itself stay on this Mac.
    const key = await deriveSecretsKey(PASSWORD, desk?.vaultSalt as string)
    expect(openSecrets(key, cloud.objectOf(EMAIL, manifest.vault?.key as string) as Buffer)).toEqual({ 'apikey:1': 'sk-secret' })
    expect(a.secrets.has(CLOUD_SESSION_KEY) && a.secrets.has(CLOUD_SECRETS_KEY)).toBe(true)

    const cookie = (await a.secrets.get(CLOUD_SESSION_KEY)) as string
    const everything = [...a.logs(), ...(a.core.db.prepare('SELECT value FROM settings').all() as { value: string }[]).map((row) => row.value)].join('\n')
    expect(a.logs().some((line) => /^Saved to the cloud: database .+, 3 new files \(.+\), in .+\.$/.test(line))).toBe(true)
    for (const secret of [EMAIL, PASSWORD, cookie, cookie.split('=')[1] as string, 'sk-secret']) expect(everything).not.toContain(secret)
  })

  it('a computer without a product never makes the first copy: it is told there is none yet and stays signed out', async () => {
    const { cloud, computer } = world()
    const empty = computer('MacBook Air')
    await expect(empty.desk.createAccount(EMAIL, PASSWORD)).rejects.toThrow(CLOUD_WORDS.noCopyYet)
    expect(cloud.deskOf(EMAIL)?.snapshotKey ?? null).toBeNull()
    expect(cloud.keysOf(EMAIL, 'snapshots/')).toHaveLength(0)
    expect(empty.desk.view()).toMatchObject({ signedIn: false, role: 'off', active: true })
    expect(empty.secrets.has(CLOUD_SESSION_KEY)).toBe(false)

    // The account exists now; signing in from another computer without work is refused the same way.
    const another = computer('iMac')
    await expect(another.desk.signIn(EMAIL, PASSWORD)).rejects.toThrow(CLOUD_WORDS.noCopyYet)
    expect(cloud.keysOf(EMAIL, 'snapshots/')).toHaveLength(0)

    // The computer with the work makes the copy; the empty one then finds it there.
    const studio = computer('Mac Studio').withWork()
    await studio.desk.signIn(EMAIL, PASSWORD)
    await studio.desk.idle()
    expect(studio.desk.view()).toMatchObject({ role: 'holder' })
    expect(cloud.deskOf(EMAIL)?.snapshotKey).not.toBeNull()
    await empty.desk.signIn(EMAIL, PASSWORD)
    expect(empty.desk.view()).toMatchObject({ signedIn: true, role: 'elsewhere', holderName: 'Mac Studio' })
  })

  it('a computer that signs in while another holds the work does not act', async () => {
    const { computer } = world()
    await holder(computer)
    const b = computer('MacBook Air')
    await b.desk.signIn(EMAIL, PASSWORD)
    expect(b.desk.view()).toMatchObject({ role: 'elsewhere', active: false, holderName: 'Mac Studio' })
    expect(b.core.isActiveComputer()).toBe(false)
    expect(() => ticket(b.core)).toThrow(TicketError)
  })

  it('a wrong password leaves the computer signed out and working on its own', async () => {
    const { computer } = world()
    await holder(computer)
    const b = computer('MacBook Air')
    await expect(b.desk.signIn(EMAIL, 'not the password')).rejects.toThrow('The email or the password is wrong.')
    expect(b.desk.view()).toMatchObject({ signedIn: false, role: 'off', active: true })
    expect(b.secrets.has(CLOUD_SESSION_KEY)).toBe(false)
  })

  it('without the cloud copy the computer is the active one and the API says it is not available', async () => {
    const { core } = makeTestCore()
    computers.push({ core } as Computer)
    expect(core.isActiveComputer()).toBe(true)
    expect(await core.router.call('cloud.state', undefined)).toMatchObject({ available: false, role: 'off', active: true })
    await expect(core.router.call('cloud.saveNow', undefined)).rejects.toThrow('The cloud copy is not available in this window.')
  })
})

describe('saving', () => {
  it('saves only when something changed, and uploads each file once by its sha256', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    const saves = (): number => cloud.calls.filter((call) => call === 'rpc desk_save').length
    const filePuts = (): number => cloud.putsUnder(EMAIL, 'files/')

    await a.desk.tick()
    expect(saves()).toBe(1)
    expect(cloud.calls.at(-1)).toBe('rpc desk_check')

    a.core.settings.setRaw('notifications.seen', { at: 'now' })
    await a.desk.tick()
    expect(saves()).toBe(2)
    expect(cloud.deskOf(EMAIL)?.generation).toBe(2)
    expect(filePuts()).toBe(3)

    // A new file is a change even when the database did not change; a copy of a known file is not uploaded again.
    a.file('media/b.png', 'picture b')
    a.file('media/copy-of-a.png', 'picture a')
    await a.desk.tick()
    expect(saves()).toBe(3)
    expect(filePuts()).toBe(4)
    expect(Object.keys(manifestOf(cloud).files)).toContain('media/copy-of-a.png')

    // The desk's own log lines are not a change.
    await a.desk.tick()
    expect(saves()).toBe(3)
  })

  it('takes a new token once when the cloud refuses the cached one', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    cloud.refuseTokens = 1
    a.core.settings.setRaw('notifications.seen', { at: 'later' })
    await a.desk.tick()
    expect(cloud.deskOf(EMAIL)?.generation).toBe(2)
    expect(a.desk.view().problem).toBeNull()
  })

  it('an ended session is said, the work stays on this computer, and signing in again goes on', async () => {
    const { cloud, clock, computer } = world()
    const a = await holder(computer)
    cloud.sessionsEnded = true
    clock.advance(20 * 60_000)
    a.core.settings.setRaw('notifications.seen', { at: 'later' })
    await a.desk.tick()
    expect(a.desk.view()).toMatchObject({ role: 'holder', active: true, sessionEnded: true })
    expect(a.logs()).toContain('The session with the cloud ended; the work is not saved until you sign in again.')
    cloud.sessionsEnded = false
    await a.desk.signIn(EMAIL, PASSWORD)
    await a.desk.idle()
    expect(a.desk.view()).toMatchObject({ role: 'holder', sessionEnded: false })
    expect(cloud.deskOf(EMAIL)?.generation).toBe(2)
  })

  it('signing in again after another computer saved and let go makes this computer lost, not the holder of an older copy', async () => {
    const { cloud, clock, computer } = world()
    const a = await holder(computer)
    cloud.sessionsEnded = true
    clock.advance(20 * 60_000)
    await a.desk.refresh()
    expect(a.desk.view().sessionEnded).toBe(true)
    cloud.sessionsEnded = false
    cloud.act(EMAIL, (desk) => Object.assign(desk, { holderId: null, holderName: null, generation: 7, snapshotKey: 'snapshots/7-other.json' }))
    await a.desk.signIn(EMAIL, PASSWORD)
    expect(a.desk.view()).toMatchObject({ role: 'lost', active: false })
    expect(cloud.deskOf(EMAIL)?.holderId).toBeNull()
  })

  it('a save the cloud refuses because another computer holds the work makes this computer lost, its work kept aside', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    cloud.act(EMAIL, (desk) => Object.assign(desk, { holderId: 'other-computer', holderName: 'MacBook Air' }))
    a.core.settings.setRaw('notifications.seen', { at: 'later' })
    await a.desk.tick()
    const view = a.desk.view()
    expect(view).toMatchObject({ role: 'lost', active: false, holderName: 'MacBook Air' })
    expect(existsSync(join(view.leftBehind as string, 'ppd.sqlite'))).toBe(true)
    expect(a.core.isActiveComputer()).toBe(false)
    expect(a.logs().some((line) => line.startsWith('This computer no longer holds the work: MacBook Air took it over.'))).toBe(true)
  })

  it('a stale base while this computer still holds the work is taken as the newer generation, not as lost', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    cloud.act(EMAIL, (desk) => void (desk.generation += 1))
    a.core.settings.setRaw('notifications.seen', { at: 'later' })
    await a.desk.tick()
    expect(a.desk.view().role).toBe('holder')
    expect(cloud.deskOf(EMAIL)?.generation).toBe(3)
  })

  it('keeps the last snapshots and the copies of the secrets they name', async () => {
    const { cloud, computer } = world()
    const a = computer('Mac Studio', { desk: { keepSnapshots: 2 } }).withWork()
    await a.secrets.set('apikey:1', 'sk-secret')
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()
    for (let i = 0; i < 3; i++) {
      a.core.settings.setRaw('notifications.seen', { at: i })
      await a.desk.tick()
    }
    const generations = new Set(cloud.keysOf(EMAIL, 'snapshots/').map((key) => key.split('/')[1]?.split('-')[0]))
    expect([...generations].sort()).toEqual(['3', '4'])
    // The only copy of the secrets was made at the first save; the kept manifests name it.
    expect(cloud.keysOf(EMAIL, 'vault/')).toHaveLength(1)
    expect(manifestOf(cloud).vault?.key).toBe(cloud.keysOf(EMAIL, 'vault/')[0])
  })
})

describe('moving the work', () => {
  it('a request is handed over after the send in progress finished, saved, and let go; the other computer then takes it', async () => {
    const { cloud, computer } = world()
    const during: Array<[boolean, boolean]> = []
    let busy = true
    let sleeps = 0
    const box: { a: Computer | null } = { a: null }
    const sleep = async (): Promise<void> => {
      const a = box.a as Computer
      sleeps += 1
      during.push([a.core.isActiveComputer(), a.core.acceptsNewWork()])
      if (sleeps === 3) {
        // The send in progress finishes, and writes what it did.
        a.core.settings.setRaw('send.result', { done: true })
        busy = false
      }
    }
    const a = computer('Mac Studio', { extra: { sleep } }).withWork()
    box.a = a
    await a.desk.createAccount(EMAIL, PASSWORD)
    await a.desk.idle()
    const sending = a.core.services.sending as NonNullable<typeof a.core.services.sending>
    sending.awaited = () => ({ dueTimes: [], sending: busy })

    const b = computer('MacBook Air')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.moveHere()
    expect(b.desk.view()).toMatchObject({ role: 'waiting', holderName: 'Mac Studio', askedAt: expect.any(String) as unknown as string })
    // Only the waiting computer says when it asked.
    expect(a.desk.view().askedAt).toBeNull()

    await a.desk.tick()
    expect(during.length).toBe(3)
    // While it finishes, it still may finish what runs, but starts nothing new.
    expect(during.every(([active, accepts]) => active && !accepts)).toBe(true)
    const calls = cloud.calls.filter((call) => call.startsWith('rpc desk_save') || call.startsWith('rpc desk_release'))
    expect(calls.slice(-2)).toEqual(['rpc desk_save', 'rpc desk_release'])
    expect(a.desk.view()).toMatchObject({ role: 'elsewhere', active: false, holderName: 'MacBook Air' })
    expect(() => ticket(a.core)).toThrow(TicketError)
    expect(a.logs()).toContain('The work was handed over to MacBook Air.')

    await b.desk.poll()
    expect(b.desk.view().role).toBe('taking')
    expect(b.relaunches).toBe(1)
    await b.restart()
    expect(b.desk.view()).toMatchObject({ role: 'holder', active: true })
    expect(b.core.settings.getRaw('send.result', null)).toEqual({ done: true })
    expect(cloud.deskOf(EMAIL)).toMatchObject({ holderName: 'MacBook Air', requestId: null })
  })

  it('"Leave this computer" saves and lets go at once', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    a.core.settings.setRaw('notifications.seen', { at: 'last' })
    expect(await a.desk.leave()).toBe(true)
    expect(cloud.deskOf(EMAIL)).toMatchObject({ holderId: null, generation: 2 })
    expect(a.desk.view()).toMatchObject({ role: 'elsewhere', active: false })
  })

  it('"Take over now" takes the work without waiting; the old holder learns it at its next look and stops', async () => {
    const { cloud, clock, computer } = world()
    const a = await holder(computer)
    const ownSave = a.desk.view().savedAt
    expect(ownSave).not.toBeNull()
    expect(a.desk.view()).toMatchObject({ lostAt: null, lostSavedAt: null })
    const b = computer('MacBook Air')
    await b.secrets.set('apikey:9', 'b-only')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    expect(b.relaunches).toBe(1)
    expect(cloud.deskOf(EMAIL)?.holderName).toBe('MacBook Air')

    clock.advance(60 * 60_000)
    await a.desk.tick()
    // The screen of "lost" says when this computer found out, and its own last save: what changed here after it was not moved.
    expect(a.desk.view()).toMatchObject({ role: 'lost', active: false, holderName: 'MacBook Air', lostAt: clock.now().toISOString(), lostSavedAt: ownSave })
    // A look at the cloud from the screen keeps both.
    await a.desk.refresh()
    expect(a.desk.view()).toMatchObject({ role: 'lost', lostAt: clock.now().toISOString(), lostSavedAt: ownSave })
    expect(a.logs().some((line) => line.startsWith('This computer no longer holds the work: MacBook Air took it over.'))).toBe(true)

    await b.restart()
    expect(b.desk.view().role).toBe('holder')
    // The files and the secrets came along; this Mac's own secret stays.
    expect(readFileSync(join(b.dir, 'media', 'a.png'), 'utf8')).toBe('picture a')
    expect(existsSync(join(b.dir, 'media', 'work', 'scratch.png'))).toBe(false)
    expect(await b.secrets.get('apikey:1')).toBe('sk-secret')
    expect(await b.secrets.get('apikey:9')).toBe('b-only')
    // B's own database, never saved to the cloud, was kept aside.
    expect(readdirSync(join(b.dir, 'left-behind')).some((name) => name.endsWith('-before-cloud'))).toBe(true)
    expect(b.logs().some((line) => line.startsWith('Restored the work saved by Mac Studio: database'))).toBe(true)

    // The new holder saves; the old one's screen then shows that save as the last one there, and still its own last save as the line of what was not moved.
    clock.advance(60 * 60_000)
    b.core.settings.setRaw('notifications.seen', { at: 'b' })
    await b.desk.tick()
    await a.desk.refresh()
    expect(a.desk.view().savedAt).toBe(cloud.deskOf(EMAIL)?.savedAt)
    expect(a.desk.view().savedAt).not.toBe(ownSave)
    expect(a.desk.view().lostSavedAt).toBe(ownSave)
  })

  it('a computer that takes the work with secrets of its own puts them into the next copy', async () => {
    const { cloud, clock, computer } = world()
    await holder(computer)
    const b = computer('MacBook Air')
    await b.secrets.set('apikey:9', 'b-only')
    await b.desk.signIn(EMAIL, PASSWORD)
    await b.desk.takeOver()
    await b.restart()
    expect(b.desk.view().role).toBe('holder')

    // Nothing changed in the database: the next look saves because this Mac's secrets are more than the copy it came with.
    clock.advance(60 * 60_000)
    await b.desk.tick()
    const desk = cloud.deskOf(EMAIL)
    expect(desk?.holderName).toBe('MacBook Air')
    const manifest = manifestOf(cloud)
    expect(manifest.computerName).toBe('MacBook Air')
    const key = await deriveSecretsKey(PASSWORD, desk?.vaultSalt as string)
    expect(openSecrets(key, cloud.objectOf(EMAIL, manifest.vault?.key as string) as Buffer)).toEqual({ 'apikey:1': 'sk-secret', 'apikey:9': 'b-only' })
  })

  it('a computer taken over while it was off learns it at its start, before automation could act', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    cloud.act(EMAIL, (desk) => Object.assign(desk, { holderId: 'other-computer', holderName: 'MacBook Air' }))
    await a.restart()
    expect(a.desk.view().role).toBe('lost')
    expect(a.core.acceptsNewWork()).toBe(false)
  })

  it('signing out of the holder saves, lets go and leaves the computer working on its own', async () => {
    const { cloud, computer } = world()
    const a = await holder(computer)
    await a.desk.signOut()
    expect(cloud.deskOf(EMAIL)?.holderId).toBeNull()
    expect(a.desk.view()).toMatchObject({ signedIn: false, role: 'off', active: true })
    expect(a.secrets.has(CLOUD_SESSION_KEY) || a.secrets.has(CLOUD_SECRETS_KEY)).toBe(false)
    expect(await a.secrets.get('apikey:1')).toBe('sk-secret')
  })
})
