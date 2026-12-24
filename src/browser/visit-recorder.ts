// The film of a visit to a website (REQ-012): which pictures of the page are kept, and where each stands in the recording. The browser sends a picture
// whenever the page changes; it waits in memory until the page was looked at again, and is written to a file only when no password field was there before
// it and after it. The clock of the recording stands still while the visit is paused and while a password field is on the page, so neither leaves a gap.

import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VisitFrame } from '../core/ports'
import { SecretGate, type SecretCheck } from './password-watch'

/** The recording has thirty places a second: of the pictures that fall into one, the last is kept. */
const PER_SECOND = 30
/** Longer than this without an answer of the page, what was shown meanwhile is not kept: nobody can say what it was. */
const MAX_UNSEEN_MS = 700

interface Waiting {
  data: string
  at: number
  /** The page fills only the corner of the picture: its window is in the owner's sight, where it has its own size. */
  corner: boolean
}

export class VisitRecorder {
  private readonly gate = new SecretGate()
  private waiting: Waiting[] = []
  private readonly kept = new Map<number, string>()
  private lastData = ''
  /** What is recorded already, up to the last time the clock was stopped. */
  private recorded = 0
  /** Since when the clock runs; null while it stands still. */
  private since: number | null = null
  private wanted = false
  private lastClear = 0
  private writing: Promise<void> = Promise.resolve()

  /** `fresh` asks the browser for a new picture of the page as it is: it sends none by itself while nothing changes. */
  constructor(
    private readonly dir: string,
    private readonly fresh: () => void,
    /** The bytes of the file for a picture; `corner` as in `picture`. */
    private readonly bytes: (data: string, corner: boolean) => Buffer = (data) => Buffer.from(data, 'base64'),
    private readonly now: () => number = Date.now,
    private readonly write: (path: string, bytes: Buffer) => Promise<void> = (path, bytes) => writeFile(path, bytes)
  ) {}

  get running(): boolean {
    return this.since !== null
  }

  /** The clock starts at the first check that finds the page clear. */
  start(): void {
    if (this.wanted) return
    this.wanted = true
    this.gate.shut()
  }

  pause(): void {
    this.wanted = false
    this.stopClock(this.since === null ? 0 : Math.max(this.since, this.lastClear))
    this.gate.shut()
  }

  private stopClock(at: number): void {
    if (this.since !== null) this.recorded += Math.max(0, at - this.since)
    this.since = null
    this.waiting = []
  }

  picture(data: string, at: number, corner = false): void {
    if (this.since === null || at < this.since) return
    this.waiting.push({ data, at, corner })
  }

  checked(check: SecretCheck): void {
    if (!this.wanted) return
    const { clearBefore, opened } = this.gate.note(check)
    if (check.state === 'password') return this.stopClock(this.since === null ? 0 : Math.max(this.since, this.lastClear))
    if (check.state === 'unknown') return
    if (opened) {
      this.since = check.endedAt
      this.waiting = []
      this.fresh()
    } else if (clearBefore) {
      const seenBefore = check.startedAt - this.lastClear <= MAX_UNSEEN_MS
      const ready = this.waiting.filter((picture) => picture.at <= check.startedAt)
      this.waiting = this.waiting.filter((picture) => picture.at > check.startedAt)
      if (seenBefore) for (const picture of this.thinned(ready)) this.keep(picture)
      else if (ready.length > 0) this.fresh()
    }
    this.lastClear = check.endedAt
  }

  /** One picture for each place of the recording; of pictures that must be cut first, which takes a moment, only the last of the few. */
  private thinned(ready: Waiting[]): Waiting[] {
    return ready.filter((picture, i) => {
      const next = ready[i + 1]
      return !next || (!picture.corner && this.placeOf(next) !== this.placeOf(picture))
    })
  }

  private placeOf(picture: Waiting): number {
    return this.place(this.recorded + picture.at - (this.since ?? picture.at))
  }

  private place(ms: number): number {
    return Math.floor((ms * PER_SECOND) / 1000)
  }

  private keep(picture: Waiting): void {
    if (picture.data === this.lastData || this.since === null) return
    this.lastData = picture.data
    const place = this.placeOf(picture)
    const path = join(this.dir, `frame-${String(place).padStart(7, '0')}.jpg`)
    const bytes = this.bytes(picture.data, picture.corner)
    this.kept.set(place, path)
    this.writing = this.writing.then(() => this.write(path, bytes)).catch(() => void this.kept.delete(place))
  }

  recordedMs(): number {
    return Math.round(this.recorded + (this.since === null ? 0 : Math.max(0, this.now() - this.since)))
  }

  /** Every kept picture in its place; the last one is given again at the end of the recording, so that a still end has its length. */
  frames(): VisitFrame[] {
    const places = [...this.kept.keys()].sort((a, b) => a - b)
    const frames = places.map((place) => ({ path: this.kept.get(place) as string, atMs: (place * 1000) / PER_SECOND }))
    const last = places.at(-1)
    const end = this.place(this.recordedMs())
    if (last !== undefined && end > last) frames.push({ path: this.kept.get(last) as string, atMs: (end * 1000) / PER_SECOND })
    return frames
  }

  /** Resolves when everything kept is on the disk. */
  async written(): Promise<void> {
    await this.writing
  }
}
