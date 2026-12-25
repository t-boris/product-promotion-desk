import { chmodSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AiError } from '../core/ports'
import { createEngines } from './index'
import { ClaudeCodeEngine } from './claude-code'
import { CodexEngine } from './codex'
import { binDir, env, LAUNCH, logDir, read, useFakeClis } from './engines-fixture'

useFakeClis()

describe('agent missions (DEC-018)', () => {
  it('Claude Code gets full access and only the application\'s MCP server, the goal on stdin and the server last', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    expect(engine.supportsAgent).toBe(true)
    await engine.run({ label: 'agent', prompt: 'create the account', system: 'be brief', agent: { server: 'ppd', launch: LAUNCH } })
    expect(read('stdin')).toBe('create the account')
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv).toContain('[-p]')
    expect(argv).toContain('[--dangerously-skip-permissions]')
    expect(argv).toContain('[--strict-mcp-config]')
    expect(argv.join('')).toContain('[--system-prompt][be brief]')
    expect(argv.join(' ')).not.toMatch(/--tools|dontAsk/)
    const index = argv.indexOf('[--mcp-config]')
    expect(index).toBe(argv.length - 2)
    const config = JSON.parse((argv.at(-1) as string).slice(1, -1))
    expect(config).toEqual({ mcpServers: { ppd: { command: LAUNCH.command, args: LAUNCH.args, env: LAUNCH.env } } })
  })

  it('Codex gets full access, ignores the user\'s configuration and receives the server through -c', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    expect(engine.supportsAgent).toBe(true)
    await engine.run({ label: 'agent', prompt: 'create the account', agent: { server: 'ppd', launch: LAUNCH } })
    const argv = read('argv').split('\n').filter(Boolean)
    expect(argv[0]).toBe('[exec]')
    expect(argv).toContain('[--dangerously-bypass-approvals-and-sandbox]')
    expect(argv).toContain('[--ignore-user-config]')
    expect(argv.join(' ')).not.toContain('--sandbox')
    expect(argv.at(-1)).toBe('[-]')
    const overrides = argv.filter((a, i) => argv[i - 1] === '[-c]').map((a) => a.slice(1, -1))
    expect(overrides).toEqual([
      `mcp_servers.ppd.command="${LAUNCH.command}"`,
      `mcp_servers.ppd.args=["${LAUNCH.args[0]}"]`,
      'mcp_servers.ppd.env={ELECTRON_RUN_AS_NODE="1",PPD_MCP_SOCKET="/tmp/ppd.sock",PPD_MCP_TOKEN="tok\\"1"}'
    ])
  })

  it('Codex makes a picture in the folder it is given, with the sandbox that lets it write there and nowhere else (DEC-019)', async () => {
    const out = mkdtempSync(join(tmpdir(), 'ppd-pic-'))
    try {
      const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
      expect(engine.makesImages).toBe(true)
      expect((new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }) as { makesImages?: boolean }).makesImages).toBeUndefined()
      await engine.run({ label: 'accounts.picture', prompt: 'a portrait', makeFiles: { dir: out } })
      const argv = read('argv').split('\n').filter(Boolean)
      expect(argv.join('')).toContain('[--sandbox][workspace-write]')
      expect(argv.join('')).toContain(`[--cd][${out}]`)
      expect(argv.join(' ')).not.toMatch(/dangerously|mcp_servers/)
      expect(realpathSync(read('cwd').trim())).toBe(realpathSync(out))
      // The folder is the caller's: the engine does not remove it.
      expect(existsSync(out)).toBe(true)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })

  it('keeps the text-only runs exactly as they were: no agent, no full access', async () => {
    await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 't', prompt: 'x' })
    expect(read('argv')).not.toMatch(/dangerously|\[--mcp-config\]/)
    await new CodexEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 't', prompt: 'x' })
    expect(read('argv')).not.toMatch(/dangerously|mcp_servers/)
  })
})

describe('the post mission: the engine has no power but the application\'s tools (H-A)', () => {
  const CONFINED = { server: 'ppd', launch: LAUNCH, confined: true }
  const argvOf = (): string[] => read('argv').split('\n').filter(Boolean).map((a) => a.slice(1, -1))
  const config = { mcpServers: { ppd: { command: LAUNCH.command, args: LAUNCH.args, env: LAUNCH.env } } }

  it('Claude Code starts with no built-in tool, refuses what is not allowed, allows only the application\'s server, and has no skip-permissions flag', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    expect(engine.confinesAgent).toBe(true)
    await engine.run({ label: 'agent.post', prompt: 'post it', system: 'be brief', agent: CONFINED })
    expect(read('stdin')).toBe('post it')
    // The whole list, in order: a flag that is added, removed or moved is a change someone has to look at. `--mcp-config` takes several values, so it is last.
    expect(argvOf()).toEqual([
      '-p',
      '--output-format',
      'text',
      '--tools',
      '',
      '--permission-mode',
      'dontAsk',
      '--allowedTools',
      'mcp__ppd',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--system-prompt',
      'be brief',
      '--strict-mcp-config',
      '--mcp-config',
      JSON.stringify(config)
    ])
    expect(read('argv')).not.toMatch(/dangerously|bypassPermissions|acceptEdits|--disallowedTools/)
  })

  it('names the application\'s server and nothing else in the allow-list: no wildcard, no built-in tool', async () => {
    await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 'agent.post', prompt: 'x', agent: { ...CONFINED, server: 'ppd-browser' } })
    const argv = argvOf()
    const allowed = argv[argv.indexOf('--allowedTools') + 1]
    expect(allowed).toBe('mcp__ppd-browser')
    expect(argv.filter((a) => a === '--allowedTools')).toHaveLength(1)
    expect(allowed).not.toMatch(/[*\s,]|Bash|Read|Write|Edit|Web/)
  })

  it.each(['pp d', 'ppd,Bash', 'ppd*', '*', '', 'ppd__x y', 'mcp__ppd Bash'])('does not run when the server name (%j) would make the allow-list say more than one thing', async (server) => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }).run({ label: 'agent.post', prompt: 'x', agent: { ...CONFINED, server } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect(existsSync(join(logDir, 'argv'))).toBe(false) // the engine was never started
  })

  it('leaves every other run exactly as it was: the same arguments for the missions of the owner and for the text-only runs', async () => {
    const engine = new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 'agent.signup', prompt: 'x', system: 'be brief', agent: { server: 'ppd', launch: LAUNCH } })
    expect(argvOf()).toEqual([
      '-p', '--output-format', 'text', '--dangerously-skip-permissions', '--disable-slash-commands', '--no-session-persistence',
      '--system-prompt', 'be brief', '--strict-mcp-config', '--mcp-config', JSON.stringify(config)
    ])
    // `confined: false` is not confined.
    await engine.run({ label: 'agent.profile', prompt: 'x', agent: { server: 'ppd', launch: LAUNCH, confined: false } })
    expect(argvOf()).toContain('--dangerously-skip-permissions')
    expect(argvOf()).not.toContain('--allowedTools')
    await engine.run({ label: 'draft.reply', prompt: 'x', system: 'be brief' })
    expect(argvOf()).toEqual(['-p', '--output-format', 'text', '--tools', '', '--permission-mode', 'dontAsk', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--system-prompt', 'be brief'])
  })

  it('Codex cannot be held to the application\'s tools, so a confined run is refused and Codex is never started with full access instead', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    expect((engine as { confinesAgent?: boolean }).confinesAgent).toBeUndefined()
    const error = await engine.run({ label: 'agent.post', prompt: 'post it', agent: CONFINED }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect(error).toMatchObject({ kind: 'unavailable', message: expect.stringMatching(/^Codex cannot be held to the browser tools alone .* so it does not publish for you\.$/) })
    expect(existsSync(join(logDir, 'argv'))).toBe(false) // the CLI was never started: no full-access run in its place
  })

  it('leaves the Codex missions of the owner and its text-only runs as they were', async () => {
    const engine = new CodexEngine({ searchPaths: [binDir], env: env('ok') })
    await engine.run({ label: 'agent.signup', prompt: 'x', agent: { server: 'ppd', launch: LAUNCH } })
    expect(read('argv')).toContain('[--dangerously-bypass-approvals-and-sandbox]')
    await engine.run({ label: 'draft.reply', prompt: 'x' })
    expect(read('argv').replace(/\n/g, '')).toContain('[--sandbox][read-only]')
  })

  it('says through createEngines which engine can be held to the tools', () => {
    expect(Object.fromEntries(createEngines().map((e) => [e.id, e.confinesAgent === true]))).toEqual({ claude: true, codex: false })
  })
})

describe('a confined run (the post mission) puts nothing the engine printed into an error', () => {
  const task = { label: 'agent.post', prompt: 'x', agent: { server: 'ppd', launch: LAUNCH, confined: true } }

  it('says only that the engine failed, with its exit code', async () => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('fail') }).run(task).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect(error).toMatchObject({ kind: 'failed', message: 'Claude Code exited with code 2.' })
  })

  it('says only that the engine is not signed in', async () => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('auth') }).run(task).catch((e: unknown) => e)
    expect(error).toMatchObject({ kind: 'unavailable', message: expect.not.stringContaining('login') })
  })

  it('says only that a signal ended it', async () => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('crash') }).run(task).catch((e: unknown) => e)
    expect(error).toMatchObject({ kind: 'failed', message: expect.stringMatching(/^Claude Code was terminated by \w+\.$/) })
  })

  it('leaves out the system\'s words when the engine cannot be started', async () => {
    const notExecutable = join(binDir, 'broken')
    writeFileSync(notExecutable, '#!/nonexistent/interpreter\n')
    chmodSync(notExecutable, 0o755)
    const error = await new ClaudeCodeEngine({ commandOverride: notExecutable, env: env('ok') }).run(task).catch((e: unknown) => e)
    expect((error as AiError).kind).toBe('unavailable')
    expect((error as AiError).message).toMatch(/^Claude Code could not be started( \(\w+\))?\.$/)
  })

  it('keeps what an engine prints in the message of a run that is not confined', async () => {
    const error = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('fail') }).run({ label: 'job', prompt: 'x' }).catch((e: unknown) => e)
    expect((error as AiError).message).toBe('Claude Code exited with code 2: something broke')
    const unconfined = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('fail') }).run({ ...task, agent: { ...task.agent, confined: undefined } }).catch((e: unknown) => e)
    expect((unconfined as AiError).message).toBe('Claude Code exited with code 2: something broke')
  })

  it('does the same for a quiet run: an engine that cannot be held to the tools (Codex) still puts nothing it printed into an error', async () => {
    const quiet = { label: 'agent.post', prompt: 'x', agent: { server: 'ppd', launch: LAUNCH, quiet: true } }
    const codex = await new CodexEngine({ searchPaths: [binDir], env: env('fail') }).run(quiet).catch((e: unknown) => e)
    expect(codex).toBeInstanceOf(AiError)
    expect((codex as AiError).message).toBe('Codex exited with code 2.')
    const claude = await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('fail') }).run(quiet).catch((e: unknown) => e)
    expect((claude as AiError).message).toBe('Claude Code exited with code 2.')
  })
})

describe('a quiet run that is not confined (any selected engine may work the browser for the owner)', () => {
  const quiet = { label: 'agent.post', prompt: 'post it', agent: { server: 'ppd', launch: LAUNCH, quiet: true } }

  it('starts Codex with the access the owner decided on for agent missions: the post is not refused', async () => {
    await new CodexEngine({ searchPaths: [binDir], env: env('ok') }).run(quiet)
    expect(read('argv')).toContain('[--dangerously-bypass-approvals-and-sandbox]')
  })

  it('starts Claude Code with that access too, when it was not asked to be confined', async () => {
    await new ClaudeCodeEngine({ searchPaths: [binDir], env: env('ok') }).run(quiet)
    expect(read('argv')).toContain('--dangerously-skip-permissions')
    expect(read('argv')).not.toContain('--allowedTools')
  })

  it('still refuses to run Codex confined: confinement is never claimed for an engine that cannot give it', async () => {
    const error = await new CodexEngine({ searchPaths: [binDir], env: env('ok') }).run({ ...quiet, agent: { ...quiet.agent, confined: true } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
  })
})
