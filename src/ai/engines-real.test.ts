// The REAL installed engines read a picture through the application's own adapters. Off unless PPD_REAL_ENGINES=1: it needs Claude Code and Codex
// installed and signed in, and it asks each a real question.
//   PPD_REAL_ENGINES=1 npx vitest run src/ai/engines-real.test.ts

import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ClaudeCodeEngine } from './claude-code'
import { CodexEngine } from './codex'

const REAL = process.env.PPD_REAL_ENGINES === '1'
const PROMPT = 'Answer with only the words and the number written in the picture, exactly as they are written, and nothing else.'

describe.skipIf(!REAL)('a real engine reads the words of a picture', () => {
  let dir: string
  let media: string
  let picture: string
  beforeAll(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'ppd-real-engines-')))
    media = join(dir, 'media')
    mkdirSync(media)
    picture = join(media, 'words.png')
    copyFileSync(join(__dirname, 'fixtures', 'words.png'), picture)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  for (const make of [() => new ClaudeCodeEngine({ imageRoot: media }), () => new CodexEngine({ imageRoot: media })]) {
    it(`${make().label}`, { timeout: 240_000 }, async () => {
      const engine = make()
      const started = Date.now()
      const answer = await engine.run({ label: 'real.picture', prompt: PROMPT, images: [{ path: picture, label: 'a card with words' }], timeoutMs: 200_000 })
      console.log(`${engine.label} read "${answer}" in ${((Date.now() - started) / 1000).toFixed(1)} s`)
      expect(answer.toUpperCase()).toContain('HARBOR LANTERN 4172')
    })
    // A turn of the Studio's workbench with the owner's words may search the web: the pictures go with that run too.
    it(`${make().label}, with the web search allowed`, { timeout: 240_000 }, async () => {
      const answer = await make().run({ label: 'real.picture.search', prompt: `${PROMPT} Do not search the web.`, search: true, images: [{ path: picture, label: 'a card with words' }], timeoutMs: 200_000 })
      expect(answer.toUpperCase()).toContain('HARBOR LANTERN 4172')
    })
  }
})
