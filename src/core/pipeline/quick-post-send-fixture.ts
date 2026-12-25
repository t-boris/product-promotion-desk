// Shared set-up for the tests of sending a quick post (REQ-006, DEC-044): picture bytes, a stand-in composer page, and a scripted AI that works it.
// Not imported by production code.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { MediaItem } from '../../shared/types'
import type { PostMissionOutcome, PostMissionRequest, PostMissionService } from '../browser-agent/post-submit'
import { BrowserToolbox } from '../browser-agent/toolbox'
import { ControlledSession } from '../browser-session'
import type { PageStep, PageStepResult } from '../ports'
import { FakePage } from '../testing/fakes'
import { makeWorld, type World } from './test-fixture'

/** The world of the test that is running: made by the set-up below, closed by the afterEach of the test file. */
export let world: World

// ───────────────────────────── pictures: valid down to the fields the code reads (lesson 189) ─────────────────────────────

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** A PNG whose header says `width` × `height`; `extra` bytes follow it so a test can make the file big. */
export function png(width: number, height: number, extra = 8): Buffer {
  const head = Buffer.alloc(33)
  Buffer.from(PNG_SIGNATURE).copy(head)
  head.writeUInt32BE(13, 8)
  head.write('IHDR', 12, 'latin1')
  head.writeUInt32BE(width, 16)
  head.writeUInt32BE(height, 20)
  return Buffer.concat([head, Buffer.alloc(extra, 7)])
}

/** A JPEG with a start-of-frame marker that says `width` × `height`. */
export function jpeg(width: number, height: number): Buffer {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01])
  return Buffer.concat([head, Buffer.alloc(16, 9)])
}

/** A GIF whose header says `width` × `height`. */
export function gif(width: number, height: number): Buffer {
  const head = Buffer.alloc(13)
  head.write('GIF89a', 0, 'latin1')
  head.writeUInt16LE(width, 6)
  head.writeUInt16LE(height, 8)
  return Buffer.concat([head, Buffer.alloc(8, 5)])
}

/** A WebP (lossy) whose header says `width` × `height`. */
export function webp(width: number, height: number): Buffer {
  const b = Buffer.alloc(40)
  b.write('RIFF', 0, 'latin1')
  b.writeUInt32LE(32, 4)
  b.write('WEBP', 8, 'latin1')
  b.write('VP8 ', 12, 'latin1')
  b.writeUInt16LE(width, 26)
  b.writeUInt16LE(height, 28)
  return b
}

// ───────────────────────────── the world: a channel the app does not read, on a platform with a composer dialog ─────────────────────────────

export interface Platform {
  platform: 'instagram' | 'threads' | 'facebook'
  /** The channel's address, the page the compose dialog is on, and what its controls are called. */
  url: string
  page: string
  steps: string[]
  field: { role: string; name: string }
  submit: string
}

export const PLATFORMS: Platform[] = [
  { platform: 'instagram', url: 'https://www.instagram.com/brand/', page: 'https://www.instagram.com/', steps: ['e3', 'e3'], field: { role: 'textarea', name: 'Write a caption...' }, submit: 'Share' },
  { platform: 'threads', url: 'https://www.threads.net/@brand', page: 'https://www.threads.net/', steps: [], field: { role: 'textbox', name: "What's new?" }, submit: 'Post' },
  { platform: 'facebook', url: 'https://www.facebook.com/brandpage', page: 'https://www.facebook.com/brandpage', steps: [], field: { role: 'textbox', name: "What's on your mind?" }, submit: 'Post' }
]
export const byName = (name: string): Platform => PLATFORMS.find((p) => p.platform === name) as Platform

export interface Item {
  ref: string
  role: string
  name: string
  near?: string
}

/**
 * A stand-in for the compose dialog of a platform: a hidden file input (which keeps the files of its LAST step, as a real one does), a button
 * that goes on to the next step, the caption field and the control that publishes. It records what it was given, never what the code meant to give.
 */
export class ComposerPage extends FakePage {
  readonly items: Item[]
  readonly uploaded: string[][] = []
  readonly typed: { ref: string; text: string }[] = []
  readonly clicked: string[] = []
  /** What a press of the control that publishes put out: the caption as the field held it, and the files the input held. */
  readonly published: { caption: string; files: string[] }[] = []
  private held: string[] = []
  /** How many times the dialog took files and showed it (a preview, the next step). */
  private taken = 0
  private readonly fields = new Map<string, string>()

  constructor(private readonly shape: Platform) {
    super()
    this.currentUrl = shape.page
    this.items = [
      { ref: 'e1', role: 'input:file', name: '', near: 'Create new post' },
      { ref: 'e2', role: 'button', name: 'Select from computer' },
      { ref: 'e3', role: 'button', name: 'Next' },
      { ref: 'e4', role: shape.field.role, name: shape.field.name },
      { ref: 'e5', role: 'button', name: shape.submit }
    ]
  }

  override async read<T>(script: string): Promise<T> {
    if (script.includes('ppd-document')) return '1' as T
    const files = /ppd-files (e\d+)/.exec(script)
    if (files) return (this.items.find((i) => i.ref === files[1])?.role === 'input:file' ? this.held.map((path) => ({ name: path.split('/').pop(), size: readFileSync(path).length })) : null) as T
    if (script.includes('ppd-form-text')) return [...this.fields].filter(([, text]) => text.trim() !== '').map(([ref, text]) => ({ ref, text })) as T
    if (script.includes('agent-snapshot')) return { url: this.currentUrl, title: 'New post', text: this.taken > 0 ? `Create new post (${this.taken} upload shown)` : 'Create new post', alerts: [], humanCheck: '', elements: this.items } as T
    const field = /ppd-field (e\d+)/.exec(script)
    if (field) return (this.fields.get(field[1] as string) ?? null) as T
    return undefined as T
  }

  override async pageStep(step: PageStep): Promise<PageStepResult> {
    this.steps.push({ step, hosts: [] })
    if (!('ref' in step)) return { status: 'done', detail: 'ok' }
    if (step.do === 'upload') {
      const paths = [step.path, ...(step.also ?? [])]
      this.uploaded.push(paths)
      this.held = paths
      this.taken += 1
    } else if (step.do === 'type') {
      this.typed.push({ ref: step.ref, text: step.text })
      this.fields.set(step.ref, step.text)
    } else if (step.do === 'click') {
      this.clicked.push(step.ref)
      if (step.ref === 'e5') {
        this.published.push({ caption: this.fields.get('e4') ?? '', files: [...this.held] })
        this.fields.clear()
      }
    }
    return { status: 'done', detail: 'ok' }
  }
}

/**
 * The AI of a post mission, as a script that does what the brief says (put the pictures in, go on, name the fields and the control) with the REAL
 * toolbox, the real authority of the send flow and the real ticket authority: the only fake things are the page and who is talking.
 */
export class ComposerMissions implements PostMissionService {
  readonly requests: PostMissionRequest[] = []
  readonly pages: ComposerPage[] = []
  /** What each tool answered, in order: a refusal is read here when a step did not happen. */
  readonly told: string[] = []
  constructor(
    private readonly w: () => World,
    private readonly shape: Platform
  ) {}

  async run(request: PostMissionRequest): Promise<PostMissionOutcome> {
    this.requests.push(request)
    const page = new ComposerPage(this.shape)
    this.pages.push(page)
    const session = new ControlledSession(request.accountId, async () => page, this.w().core.tickets)
    const toolbox = new BrowserToolbox({
      withPage: (work) => session.withAgentControl('post', work),
      hosts: request.hosts,
      values: {},
      sleep: async () => undefined,
      say: () => undefined,
      ask: async () => 'done',
      note: () => undefined,
      report: () => undefined,
      askWaitMs: 20,
      post: { authority: request.authority, minGapMs: 0 }
    })
    const content = request.authority.content
    const did = async (tool: string, args: Record<string, unknown>): Promise<void> => {
      try {
        const result = await toolbox.call(tool, args)
        this.told.push(`${tool}: ${result.isError ? 'REFUSED ' : ''}${result.text}`)
      } catch (error) {
        this.told.push(`${tool}: THREW ${error instanceof Error ? error.stack : String(error)}`)
      }
    }
    await did('browser_snapshot', {})
    if ((content.attachments ?? []).length > 0) {
      await did('browser_attach', { ref: 'e1' })
      for (const step of this.shape.steps) await did('browser_click', { ref: step })
      await did('browser_snapshot', {})
    }
    const submit = content.text.trim() === '' ? { submit_ref: 'e5' } : { text_ref: 'e4', submit_ref: 'e5' }
    await did('browser_submit', submit)
    // A post with a place (Instagram, Facebook): the first submit only puts the place on, and asks to look again and submit again.
    if (!request.authority.committed && /call browser_submit again/.test(this.told.at(-1) ?? '')) {
      await did('browser_snapshot', {})
      await did('browser_submit', submit)
    }
    return { ended: 'finished', committed: request.authority.committed, reported: null, humanCheck: null, warning: null, error: null }
  }
}

/** Opens the world of a test (the running test sees it as `world`). */
export function openWorld(options?: Parameters<typeof makeWorld>[0]): void {
  world = makeWorld(options)
}

export function setUp(name: Platform['platform']): { shape: Platform; missions: ComposerMissions } {
  const shape = byName(name)
  openWorld({ mode: 'observe', baselineDone: false })
  world.connector.canRead = false
  world.channel = world.addChannel({ reads: false, baselineDone: false, mode: 'observe', status: 'active', target: '@brand', platform: name })
  world.core.db.prepare('UPDATE channels SET url = ? WHERE id = ?').run(shape.url, world.channel.id)
  world.channel = world.refresh()
  const missions = new ComposerMissions(() => world, shape)
  world.core.services.postMissions = missions
  return { shape, missions }
}

export type Call = (method: string, args: unknown) => Promise<unknown>
export const call = (): Call => (method, args) => (world.core.router as unknown as { call: Call }).call(method, args)

export async function addPicture(bytes: Buffer, name = 'card.png'): Promise<MediaItem> {
  return (await call()('media.add', { productId: world.product.id, name, base64: bytes.toString('base64'), origin: 'picked' })) as MediaItem
}

export const attach = (item: MediaItem) => ({ name: item.name, path: item.path, mime: '', sha256: '', mediaId: item.id })

/** A quick post for the channel, made the way the composer makes it: no title, no marks, one picture. */
export async function quick(caption: string, picture: MediaItem): Promise<{ id: string }> {
  const created = (await call()('publications.create', { channelId: world.channel.id, draft: { postType: 'quick', text: caption, attachments: [attach(picture)] } })) as { opportunity: { id: string } }
  return { id: created.opportunity.id }
}

export const approve = (id: string): Promise<unknown> => call()('opportunities.approve', { id })

export const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
