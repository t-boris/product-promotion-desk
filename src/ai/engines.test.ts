import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createEngines } from './index'
import { ClaudeCodeEngine } from './claude-code'
import { CodexEngine } from './codex'
import { binDir, dir, env, LAUNCH, read, useFakeClis } from './engines-fixture'
import { defaultSearchDirs, findExecutable, nvmBinDirs } from './locate'

useFakeClis()

describe('binary lookup', () => {
  it('finds an executable in the given directories and ignores non-executables', () => {
    expect(findExecutable('claude', [binDir])).toBe(join(binDir, 'claude'))
    writeFileSync(join(binDir, 'plain'), 'x')
    expect(findExecutable('plain', [binDir])).toBeNull()
    expect(findExecutable('nothing', [binDir])).toBeNull()
  })

  it('searches PATH first and then the macOS install locations a GUI-launched app does not see', () => {
    const home = join(dir, 'home')
    mkdirSync(join(home, '.nvm/versions/node/v20.1.0/bin'), { recursive: true })
    mkdirSync(join(home, '.nvm/versions/node/v22.10.0/bin'), { recursive: true })
    mkdirSync(join(home, '.nvm/versions/node/v22.9.1/bin'), { recursive: true })
    const dirs = defaultSearchDirs({ PATH: '/usr/bin:/bin' }, home)
    expect(dirs.slice(0, 2)).toEqual(['/usr/bin', '/bin'])
    for (const expected of ['/opt/homebrew/bin', '/usr/local/bin', join(home, '.local/bin'), join(home, '.npm-global/bin'), join(home, '.bun/bin')]) {
      expect(dirs).toContain(expected)
    }
    // Newest Node version first.
    expect(nvmBinDirs(home).map((d) => d.split('/').at(-2))).toEqual(['v22.10.0', 'v22.9.1', 'v20.1.0'])
    expect(dirs.filter((d) => d.includes('.nvm'))).toHaveLength(3)
  })
})

describe('availability check', () => {
  it('reports installed, version and ready for a working CLI', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    const status = await engine.check()
    expect(status).toMatchObject({ id: 'claude', installed: true, ready: true, version: '1.2.3', path: join(binDir, 'claude') })
    expect(status.detail).toMatch(/installed/)
  })

  it('parses the Codex version format', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok', { FAKE_VERSION: 'codex-cli 0.167.0' }) })
    expect((await engine.check()).version).toBe('0.167.0')
  })

  it('reports not installed without throwing', async () => {
    const empty = join(dir, 'empty')
    mkdirSync(empty)
    const status = await new CodexEngine({ searchPaths: [empty], env: env('ok') }).check()
    expect(status).toMatchObject({ installed: false, ready: false, version: null, path: null })
    expect(status.detail).toMatch(/not found/)
  })

  it('reports installed but not ready when --version fails', async () => {
    const status = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('badversion') }).check()
    expect(status.installed).toBe(true)
    expect(status.ready).toBe(false)
    expect(status.detail).toMatch(/--version/)
  })
})

describe('Claude Code run', () => {
  it('sends the prompt on stdin, asks for text and disables every tool', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    const answer = await engine.run({ label: 't', prompt: 'hello engine', system: 'be brief' })
    expect(answer).toBe('ANSWER:hello engine')
    expect(read('stdin')).toBe('hello engine')
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv).toContain('[-p]')
    expect(argv.join('')).toContain('[--output-format][text]')
    // `--tools ""` is the switch that removes all built-in tools; an empty argument must be passed through.
    expect(argv.join('')).toContain('[--tools][]')
    expect(argv).toContain('[--strict-mcp-config]')
    expect(argv.join('')).toContain('[--permission-mode][dontAsk]')
    expect(argv.join('')).toContain('[--system-prompt][be brief]')
    expect(argv.join(' ')).not.toMatch(/dangerously|bypassPermissions|allowedTools/i)
  })
})

describe('tool-free flag', () => {
  it('Claude Code is tool-free only because every tool and MCP server is switched off', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    expect(engine.toolFree).toBe(true)
    await engine.run({ label: 't', prompt: 'x' })
    const argv = read('argv').split('\n').filter(Boolean).join('')
    expect(argv).toContain('[--tools][]')
    expect(argv).toContain('[--strict-mcp-config]')
    expect(argv).not.toContain('--mcp-config')
    expect((await engine.check()).detail).toMatch(/Writing: tool-free, it can only return text/)
  })

  it('Codex is not tool-free: its sandbox limits changes, not what it can read', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    expect(engine.toolFree).toBe(false)
    const detail = (await engine.check()).detail
    expect(detail).toMatch(/not tool-free/)
    expect(detail).not.toMatch(/tool-free, it can only/)
  })

  it('says so in the message even when the engine is missing or broken', async () => {
    const empty = join(dir, 'empty')
    mkdirSync(empty)
    expect((await new CodexEngine({ searchPaths: [empty], env: env('ok') }).check()).detail).toMatch(/not tool-free/)
    expect((await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('badversion') }).check()).detail).toMatch(/tool-free/)
  })

  it('exposes the flag through createEngines', () => {
    expect(Object.fromEntries(createEngines().map((e) => [e.id, e.toolFree]))).toEqual({ claude: true, codex: false })
  })
})

describe('Codex run', () => {
  it('uses exec with a read-only sandbox and never a permissive mode', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    const answer = await engine.run({ label: 't', prompt: 'hello codex', system: 'be brief' })
    expect(answer).toBe('ANSWER:be brief\n\nhello codex')
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv[0]).toBe('[exec]')
    expect(argv.join('')).toContain('[--sandbox][read-only]')
    expect(argv.at(-1)).toBe('[-]')
    expect(argv.join(' ')).not.toMatch(/danger-full-access|workspace-write|dangerously|bypass/i)
  })
})

describe('a run that may search the web (a post is written with it)', () => {
  it('Codex: the global --search goes before exec, and the sandbox stays read-only', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'x', search: true })
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv.slice(0, 2)).toEqual(['[--search]', '[exec]'])
    expect(argv.join('')).toContain('[--sandbox][read-only]')
    expect(argv).toContain('[--ignore-user-config]')
    expect(argv.join(' ')).not.toMatch(/danger-full-access|workspace-write|dangerously|bypass/i)
  })

  it('Codex: a run that does not ask for a search has no --search', async () => {
    await new CodexEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 't', prompt: 'x' })
    expect(read('argv')).not.toContain('--search')
  })

  it('Claude Code: the search and the reading of a page are the only tools, and nothing else is allowed', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'x', system: 'be brief', search: true })
    const argv = read('argv').split('\n').filter(Boolean).join('')
    expect(argv).toContain('[--tools][WebSearch,WebFetch]')
    expect(argv).toContain('[--allowedTools][WebSearch,WebFetch]')
    expect(argv).toContain('[--permission-mode][dontAsk]')
    expect(argv).toContain('[--strict-mcp-config]')
    expect(argv).not.toMatch(/dangerously|bypassPermissions|Bash|Read\]|Edit|Write/)
  })

  it('Claude Code: a run that does not ask for a search still has no tool at all', async () => {
    await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 't', prompt: 'x' })
    const argv = read('argv').split('\n').filter(Boolean).join('')
    expect(argv).toContain('[--tools][]')
    expect(argv).not.toMatch(/WebSearch|WebFetch|allowedTools/)
  })

  it('Codex: the searches it makes are shown as progress, and its banner and prompt are not', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('codexlog') })
    const messages: string[] = []
    await engine.run({ label: 't', prompt: 'x', search: true }, { onProgress: (m) => messages.push(m) })
    expect(messages).toContain('web search: swiss ephemeris history')
    expect(messages.join('\n')).not.toMatch(/whole prompt|OpenAI Codex|tokens used/)
    expect(messages).not.toContain('web search:')
  })

  it('Codex: the answer it prints into its transcript is not shown as progress, line after line of JSON; what it says before it is', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('codexjson') })
    const messages: string[] = []
    await engine.run({ label: 't', prompt: 'x', search: true }, { onProgress: (m) => messages.push(m) })
    expect(messages).toContain('I will search for sources first.')
    expect(messages).toContain('web search: swiss ephemeris history')
    expect(messages).toContain('Here is the result.')
    expect(messages.join('\n')).not.toMatch(/[{}\]]|"title"|"url"|"text"|statesProductFacts|swisseph|tokens used/)
  })
})

describe('the model an engine is asked for', () => {
  const argvOf = (): string[] => read('argv').split('\n').filter(Boolean)

  it('Claude Code gets --model in a text run and in a mission, and none when no model is named', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'hi', model: 'opus' })
    expect(argvOf().join('')).toContain('[--model][opus]')
    await engine.run({ label: 'agent', prompt: 'go', model: 'claude-sonnet-5-5', agent: { server: 'ppd', launch: LAUNCH } })
    expect(argvOf().join('')).toContain('[--model][claude-sonnet-5-5]')
    await engine.run({ label: 'agent', prompt: 'go', model: 'opus', agent: { server: 'ppd', launch: LAUNCH, confined: true } })
    expect(argvOf().join('')).toContain('[--model][opus]')
    await engine.run({ label: 't', prompt: 'hi' })
    expect(argvOf().join('')).not.toContain('--model')
    await engine.run({ label: 't', prompt: 'hi', model: '' })
    expect(argvOf().join('')).not.toContain('--model')
  })

  it('Codex gets --model right after exec in a text run, a picture run and a mission, and none when no model is named', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 't', prompt: 'hi', model: 'gpt-5.5' })
    expect(argvOf().slice(0, 3)).toEqual(['[exec]', '[--model]', '[gpt-5.5]'])
    await engine.run({ label: 'agent', prompt: 'go', model: 'gpt-5.5', agent: { server: 'ppd', launch: LAUNCH } })
    expect(argvOf().slice(0, 3)).toEqual(['[exec]', '[--model]', '[gpt-5.5]'])
    await engine.run({ label: 't', prompt: 'hi' })
    expect(argvOf().join('')).not.toContain('--model')
  })

  it('never hands a name that could be read as another option or a command to the engine', async () => {
    for (const model of ['--dangerously-bypass-approvals-and-sandbox', 'a b', '$(whoami)']) {
      const claude = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
      await claude.run({ label: 't', prompt: 'hi', model })
      expect(argvOf().join('')).not.toContain('--model')
      const codex = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
      await codex.run({ label: 't', prompt: 'hi', model })
      expect(argvOf().join('')).not.toContain('--model')
      expect(argvOf().join(' ')).not.toMatch(/dangerously|whoami/)
    }
  })
})

describe('the models an engine offers', () => {
  // What the real CLIs printed (Claude Code 2.1.x: `initialize` over stream-json; Codex: `debug models`), cut down to the fields that are read.
  const CLAUDE_OUT = [
    '{"type":"system","subtype":"hook_started","hook_name":"SessionStart:startup"}',
    'plain text a hook printed',
    JSON.stringify({
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: 'models',
        response: {
          models: [
            { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', description: 'Opus 5.5 · Best for everyday, complex tasks' },
            { value: 'opus', displayName: 'Opus 5.5', description: 'For complex work and everyday tasks' },
            { value: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5', description: 'Fastest for quick answers' },
            { value: 'bad name', displayName: 'Not a name' },
            { value: 'sonnet' }
          ]
        }
      }
    })
  ].join('\n')
  const CODEX_OUT = JSON.stringify({
    models: [
      { slug: 'gpt-6.1-terra', display_name: 'GPT-6.1 Terra', description: 'Efficient model', visibility: 'list', priority: 3 },
      { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', priority: 4 },
      { slug: 'gpt-6.2-sol', display_name: 'GPT-6.2-Sol', description: 'Fast, go-to model', visibility: 'list', priority: 1 },
      { slug: 'gpt-6.2-astra', visibility: 'list', priority: 2 },
      { slug: '--help', visibility: 'list', priority: 0 }
    ]
  })

  it('Claude Code lists them through the initialize request, with no model asked anything, and leaves out "default" and names that are not names', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('print', { FAKE_OUT: CLAUDE_OUT }) })
    expect(await engine.models()).toEqual([
      { id: 'opus', label: 'Opus 5.5', description: 'For complex work and everyday tasks' },
      { id: 'claude-haiku-4-5-20251001', label: 'Haiku 4.5', description: 'Fastest for quick answers' },
      { id: 'sonnet', label: 'sonnet', description: '' }
    ])
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv.join('')).toContain('[--input-format][stream-json]')
    expect(argv.join('')).toContain('[--tools][]')
    expect(argv.join('')).toContain('[--setting-sources][]')
    expect(JSON.parse(read('stdin'))).toEqual({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })
  })

  it('Codex lists the ones it offers (not the hidden ones), in its own order', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('print', { FAKE_OUT: CODEX_OUT }) })
    expect(await engine.models()).toEqual([
      { id: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', description: 'Fast, go-to model' },
      { id: 'gpt-6.2-astra', label: 'gpt-6.2-astra', description: '' },
      { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Efficient model' }
    ])
    expect(read('argv').split('\n').filter(Boolean)).toEqual(['[debug]', '[models]'])
  })

  it('says so when the output is not what that CLI prints, when it fails, and when it is not installed', async () => {
    await expect(new ClaudeCodeEngine({ searchPaths: [binDir], env: env('print', { FAKE_OUT: 'nothing useful' }) }).models()).rejects.toMatchObject({ kind: 'invalid_output', message: expect.stringContaining('no answer to "initialize"') })
    await expect(new CodexEngine({ searchPaths: [binDir], env: env('print', { FAKE_OUT: 'not json' }) }).models()).rejects.toMatchObject({ kind: 'invalid_output' })
    await expect(new CodexEngine({ searchPaths: [binDir], env: env('print', { FAKE_OUT: '{"models":5}' }) }).models()).rejects.toMatchObject({ kind: 'invalid_output', message: expect.stringContaining('no "models" list') })
    await expect(new CodexEngine({ searchPaths: [binDir], env: env('fail') }).models()).rejects.toMatchObject({ kind: 'failed', message: expect.stringContaining('exit code 2') })
    await expect(new CodexEngine({ searchPaths: [join(dir, 'empty')], env: env('ok') }).models()).rejects.toMatchObject({ kind: 'unavailable' })
  })
})

describe('createEngines', () => {
  it('provides both engines with their stable ids', () => {
    expect(createEngines().map((e) => e.id)).toEqual(['claude', 'codex'])
  })
})
