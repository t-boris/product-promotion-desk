// The window's content security policy (src/renderer/index.html): what the screens may load. A video of the library plays from a `blob:` address
// made in the window from the bytes `media.read` returns (DEC-093); nothing else is loaded from outside the application.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const html = readFileSync(join(__dirname, '..', 'renderer', 'index.html'), 'utf8')
const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? ''
const directives = new Map(
  policy
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter((words) => words[0])
    .map(([name, ...sources]) => [name, sources])
)

describe('what the window may load', () => {
  it('says exactly these rules, so a new way to load something is a decision, not a slip', () => {
    expect([...directives.keys()]).toEqual(['default-src', 'script-src', 'style-src', 'img-src', 'media-src', 'connect-src'])
    expect(directives.get('style-src')).toEqual(["'self'", "'unsafe-inline'"])
    // A blob is played as a video, and nothing else is taken from one; nothing is evaluated from text.
    expect(policy.match(/blob:/g)).toHaveLength(1)
    expect(policy).not.toMatch(/unsafe-eval|wasm-unsafe-eval/)
  })

  it('plays a video from the application or from a blob made in the window, and from nowhere else', () => {
    expect(directives.get('media-src')).toEqual(["'self'", 'blob:'])
  })

  it('loads everything else from the application only: no other site, and no blob for scripts', () => {
    expect(directives.get('default-src')).toEqual(["'self'"])
    expect(directives.get('script-src')).toEqual(["'self'"])
    expect(directives.get('connect-src')).toEqual(["'self'"])
    expect(directives.get('img-src')).toEqual(["'self'", 'data:'])
    expect(policy).not.toMatch(/https?:|\*/)
  })
})
