// Shared set-up for the tests of the review of drafts and publications. Not imported by production code.

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Attachment, Opportunity } from '../../shared/types'
import type { World } from './test-fixture'

export const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
export const dir = (): string => mkdtempSync(join(tmpdir(), 'ppd-review-'))
export function imageFile(name: string, body: Buffer = PNG_HEAD, extra = 'body'): string {
  const path = join(dir(), name)
  writeFileSync(path, Buffer.concat([body, Buffer.from(extra)]))
  return path
}
export const att = (path: string, name = 'image.png'): Attachment => ({ name, path, mime: '', sha256: '' })

export const draftRowsOf = (world: World, opp: Opportunity) => world.core.db.prepare('SELECT id, text, author FROM drafts WHERE opportunity_id = ? ORDER BY rowid').all(opp.id) as { id: string; text: string; author: string }[]
