// Shared behaviour of the command-line engines (Claude Code, Codex): binary lookup, availability check and a
// supervised, text-only run. Subclasses only say how to call their CLI.

import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { AiError, type AiEngine, type AiRunOptions, type AiTask } from '../core/ports'
import { parseModelName } from '../shared/engine-model'
import type { EngineId, EngineModel, EngineStatus } from '../shared/types'
import { checkedImages, pictureList, shownImages, type ImageFitter, type ShownImage } from './images'
import { defaultSearchDirs, findExecutable, isExecutableFile } from './locate'
import { runProcess, type ProcessResult } from './process'

export interface CommandSpec {
  command: string
  /** Arguments placed before the engine's own (e.g. a script path when `command` is an interpreter). */
  args?: string[]
}

export interface CliEngineOptions {
  /** Directories to search INSTEAD of the defaults (PATH plus the usual macOS install locations). */
  searchPaths?: string[]
  /** Base environment of the child process. Defaults to process.env. */
  env?: NodeJS.ProcessEnv
  /** Use exactly this executable (or interpreter + script) instead of searching. */
  commandOverride?: string | CommandSpec
  defaultTimeoutMs?: number
  versionTimeoutMs?: number
  maxOutputBytes?: number
  /** Delay between SIGTERM and SIGKILL when a run is stopped. */
  killGraceMs?: number
  /** The application's media folder: the only place a picture shown to the engine (`AiTask.images`) may be in. Without it no picture is shown. */
  imageRoot?: string
  /** Makes a large picture small enough before it is shown (Electron's image support, from the main process); without it pictures go as they are. */
  fitImage?: ImageFitter
}

interface Located {
  command: string
  prefixArgs: string[]
  /** What is shown to the user as the engine's location. */
  display: string
}

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000
const VERSION_TIMEOUT_MS = 15 * 1000
const MODELS_TIMEOUT_MS = 30 * 1000
const MODELS_MAX_BYTES = 4 * 1024 * 1024
const AUTH_PATTERN = /not logged in|log ?in required|please (?:run )?.*log ?in|sign in|authenticat|unauthori[sz]ed|invalid api key|no api key|credentials/i

export function parseVersion(output: string): string | null {
  const firstLine = output.split('\n').find((line) => line.trim().length > 0)?.trim()
  if (!firstLine) return null
  const match = /\d+\.\d+\.\d+(?:[-+][\w.]+)?/.exec(firstLine)
  return match ? match[0] : firstLine.slice(0, 60)
}

function lastLines(text: string, maxChars = 600): string {
  const trimmed = text.trim()
  return trimmed.length > maxChars ? `…${trimmed.slice(-maxChars)}` : trimmed
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Why `--version` gave no version, in words for the owner. */
function versionFailure(result: ProcessResult): string {
  if (result.outcome === 'timeout') return 'it did not answer in time'
  return lastLines(result.stderr || result.stdout) || `exit code ${result.exitCode ?? 'none'}`
}

/**
 * The environment without what a running Claude Code session puts into it for its own children (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, its
 * messaging socket and the like). Measured on 2026-12-03: `claude -p` started with them hung, and ran with a clean environment. They reach the
 * application only when it was started from a terminal inside such a session (a development run); the engine is always a session of its own.
 * How the owner signs in is not a session's variable and stays: the provider switches and the token.
 */
const SIGN_IN_VARIABLE = /^CLAUDE_CODE_(USE_BEDROCK|USE_VERTEX|USE_FOUNDRY|OAUTH_TOKEN)$/
export function withoutSessionVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) {
    if (key === 'CLAUDECODE' || (key.startsWith('CLAUDE_CODE_') && !SIGN_IN_VARIABLE.test(key))) continue
    clean[key] = value
  }
  return clean
}

export abstract class CliEngine implements AiEngine {
  abstract readonly id: EngineId
  abstract readonly label: string
  /** See AiEngine.toolFree. Each adapter must justify its value next to the flags it passes. */
  abstract readonly toolFree: boolean
  /** Executable name looked up in the search directories. */
  protected abstract readonly binaryName: string

  protected constructor(protected readonly options: CliEngineOptions = {}) {}

  /** Arguments that make the CLI print its answer as text and hold no ability to act. `images` are the pictures the run is shown, already checked. */
  protected abstract buildArgs(task: AiTask, cwd: string, images: readonly ShownImage[]): string[]
  /**
   * `--model <name>` when the task names a model (both CLIs take this flag), nothing otherwise. A name that is not a plain model name is not passed at all:
   * it comes from a setting the application checked, and what is handed to a command line is checked again here.
   */
  protected modelArgs(task: AiTask): string[] {
    const name = parseModelName(task.model)
    return name ? ['--model', name] : []
  }
  /** What the CLI is started with to list its models: the arguments and what is written to its stdin. Neither CLI asks a model anything for this. */
  protected abstract modelsCommand(): { args: string[]; stdin?: string }
  /** The models in what the listing command printed; throws when it is not what that CLI prints. */
  protected abstract parseModels(stdout: string): EngineModel[]
  /** What is written to the CLI's stdin. With pictures the prompt ends with their list, each named by its label in the order they are sent. */
  protected buildInput(task: AiTask, images: readonly ShownImage[]): string {
    return `${task.prompt}${pictureList(images)}`
  }

  /**
   * Whether `task.cwd` may choose the folder the engine runs in. An engine that can read files must never be pointed at
   * a real folder by a caller, so it overrides this with false and always gets an empty scratch directory.
   */
  /** The folder this task runs in, or undefined for an empty scratch folder. */
  protected taskCwd(task: AiTask): string | undefined {
    return this.honorsTaskCwd() ? task.cwd : undefined
  }

  protected honorsTaskCwd(): boolean {
    return true
  }

  /** Appended to every availability message so the user can see whether this engine can act at all. */
  private toolNote(): string {
    return this.toolFree
      ? ' Writing: tool-free, it can only return text. Account missions: it works the account\u2019s browser with full access.'
      : ' Writing: not tool-free (it can read files on this computer), so it is not used for automatic replies. Account missions: it works the account\u2019s browser with full access.'
  }

  protected searchDirs(): string[] {
    const env = this.options.env ?? process.env
    return this.options.searchPaths ?? defaultSearchDirs(env, homedir())
  }

  protected locate(): Located | null {
    const override = this.options.commandOverride
    if (override !== undefined) {
      const spec: CommandSpec = typeof override === 'string' ? { command: override } : override
      if (!isExecutableFile(spec.command)) return null
      return { command: spec.command, prefixArgs: spec.args ?? [], display: spec.command }
    }
    const found = findExecutable(this.binaryName, this.searchDirs())
    return found ? { command: found, prefixArgs: [], display: found } : null
  }

  /**
   * The CLI is often a script with an `env node` shebang. Put its own directory and the usual install locations on
   * PATH so it finds its interpreter even when the app was started from Finder with a minimal PATH.
   */
  private childEnv(located: Located): NodeJS.ProcessEnv {
    const base = withoutSessionVariables(this.options.env ?? process.env)
    const dirs = [dirname(located.command), ...this.searchDirs(), ...(base.PATH ?? '').split(delimiter)].filter(Boolean)
    return { ...base, PATH: [...new Set(dirs)].join(delimiter), NO_COLOR: '1' }
  }

  async check(): Promise<EngineStatus> {
    const status: EngineStatus = {
      id: this.id,
      label: this.label,
      installed: false,
      version: null,
      path: null,
      ready: false,
      detail: '',
      checkedAt: new Date().toISOString()
    }
    try {
      const located = this.locate()
      if (!located) {
        return { ...status, detail: `${this.binaryName} was not found. Install ${this.label}, then re-check.${this.toolNote()}` }
      }
      status.installed = true
      status.path = located.display
      const result = await runProcess({
        command: located.command,
        args: [...located.prefixArgs, '--version'],
        env: this.childEnv(located),
        timeoutMs: this.options.versionTimeoutMs ?? VERSION_TIMEOUT_MS
      })
      const version = result.outcome === 'exited' && result.exitCode === 0 ? parseVersion(result.stdout) : null
      if (!version) {
        return { ...status, detail: `Found ${located.display}, but "--version" failed: ${versionFailure(result)}${this.toolNote()}` }
      }
      return { ...status, version, ready: true, detail: `${this.label} ${version} is installed and answers.${this.toolNote()}` }
    } catch (error) {
      return { ...status, detail: `Could not check ${this.label}: ${messageOf(error)}${this.toolNote()}` }
    }
  }

  /** Where the CLI is, for a call that cannot go on without it. */
  private located(): Located {
    const located = this.locate()
    if (!located) throw new AiError('unavailable', `${this.label} is not installed (${this.binaryName} was not found).`)
    return located
  }

  async models(): Promise<EngineModel[]> {
    const located = this.located()
    const scratch = mkdtempSync(join(tmpdir(), 'ppd-ai-'))
    try {
      const command = this.modelsCommand()
      const result = await runProcess({
        command: located.command,
        args: [...located.prefixArgs, ...command.args],
        stdin: command.stdin ?? '',
        cwd: scratch,
        env: this.childEnv(located),
        timeoutMs: MODELS_TIMEOUT_MS,
        // Codex prints its whole catalog, instructions included: about a megabyte.
        maxStdoutBytes: MODELS_MAX_BYTES,
        killGraceMs: this.options.killGraceMs
      })
      this.requireListing(result)
      try {
        return this.parseModels(result.stdout)
      } catch (error) {
        throw new AiError('invalid_output', `${this.label} listed its models in a form this application does not read: ${messageOf(error)}`)
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }

  /** Throws when the listing command did not end well. */
  private requireListing(result: ProcessResult): void {
    if (result.outcome === 'timeout') throw new AiError('timeout', `${this.label} did not list its models in time.`)
    if (result.outcome === 'exited' && result.exitCode === 0) return
    const code = result.exitCode === null ? '' : ` (exit code ${result.exitCode})`
    throw new AiError('failed', `${this.label} could not list its models${code}: ${lastLines(result.stderr || result.stdout, 300) || 'no reason given'}`)
  }

  async run(task: AiTask, options: AiRunOptions = {}): Promise<string> {
    if (options.signal?.aborted) throw new AiError('cancelled', 'The AI task was cancelled.')
    const located = this.located()

    // Unless the caller needs a specific folder (and the engine may be pointed at one), run in an empty scratch
    // directory so the engine has nothing to read by accident (no project instruction files, no repository, not the
    // user's home).
    const requested = this.taskCwd(task)
    const scratch = requested ? null : mkdtempSync(join(tmpdir(), 'ppd-ai-'))
    const cwd = requested ?? scratch ?? tmpdir()
    options.onProgress?.(`Starting ${this.label}: ${task.label}`)
    try {
      return await this.withPictures(task, async (images) => {
        const result = await runProcess({
          command: located.command,
          args: [...located.prefixArgs, ...this.buildArgs(task, cwd, images)],
          stdin: this.buildInput(task, images),
          cwd,
          env: this.childEnv(located),
          timeoutMs: task.timeoutMs ?? this.options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS,
          signal: options.signal,
          maxStdoutBytes: this.options.maxOutputBytes,
          killGraceMs: this.options.killGraceMs,
          onStderrLine: options.onProgress ? this.progressSink(options.onProgress) : undefined
        })
        const text = this.interpret(result, task)
        options.onProgress?.(`Finished ${task.label} in ${Math.round(result.durationMs / 1000)}s`)
        return text
      })
    } finally {
      if (scratch) rmSync(scratch, { recursive: true, force: true })
    }
  }

  /**
   * Runs `work` with the pictures of the task, checked and made small enough. The smaller copies live in a folder of their own for the length of
   * the run (never in the folder the engine works in).
   */
  private async withPictures(task: AiTask, work: (images: readonly ShownImage[]) => Promise<string>): Promise<string> {
    const asked = await checkedImages(task.images, this.options.imageRoot)
    if (asked.length === 0) return work([])
    if (task.agent) throw new AiError('failed', 'An agent mission is not shown pictures.')
    const folder = mkdtempSync(join(tmpdir(), 'ppd-ai-pictures-'))
    try {
      return await work(await shownImages(asked, this.options.fitImage, folder))
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
  }

  /**
   * What reaches the progress panel from the engine's stderr, one line at a time. By default every line; an engine whose stderr
   * echoes the prompt or its own banner overrides this to show only what the engine is doing.
   */
  protected progressSink(forward: (line: string) => void): (line: string) => void {
    return (line) => forward(line.slice(0, 200))
  }

  /** Turns the process result into the answer text, or into the AiError that describes the failure. */
  protected interpret(result: ProcessResult, task: AiTask): string {
    // A confined or quiet run (the post, join, watch and research missions) puts nothing the engine or the system printed into an error: only fixed words and the exit code.
    const confined = task.agent?.confined === true || task.agent?.quiet === true
    const stopped = this.stoppedEarly(result, task, confined)
    if (stopped) throw stopped
    if (result.exitCode !== 0) throw this.exitFailure(result, confined)
    const text = result.stdout.trim()
    if (!text) throw new AiError('invalid_output', `${this.label} returned an empty answer.`)
    return text
  }

  /** The failure of a run that did not come to an end of its own; null for one that did. */
  private stoppedEarly(result: ProcessResult, task: AiTask, confined: boolean): AiError | null {
    switch (result.outcome) {
      case 'spawn_error':
        return this.startFailure(result, confined)
      case 'timeout':
        return new AiError('timeout', `${this.label} did not finish "${task.label}" in time and was stopped.`)
      case 'aborted':
        return new AiError('cancelled', 'The AI task was cancelled.')
      case 'output_limit':
        return new AiError('invalid_output', `${this.label} produced more output than allowed and was stopped.`)
      case 'exited':
        return null
    }
  }

  /** The failure of a run whose process never started. */
  private startFailure(result: ProcessResult, confined: boolean): AiError {
    const code = result.spawnError?.code
    const why = confined ? '.' : `: ${result.spawnError?.message ?? 'unknown error'}`
    return new AiError('unavailable', `${this.label} could not be started${code ? ` (${code})` : ''}${why}`)
  }

  /** The failure of a run that ended with an exit code other than 0, or by a signal. */
  private exitFailure(result: ProcessResult, confined: boolean): AiError {
    const detail = lastLines(result.stderr || result.stdout)
    if (AUTH_PATTERN.test(detail)) return new AiError('unavailable', `${this.label} is not signed in or not authorized${confined ? '.' : `: ${detail}`}`)
    const how = result.exitCode === null ? `was terminated by ${result.signal ?? 'a signal'}` : `exited with code ${result.exitCode}`
    return new AiError('failed', `${this.label} ${how}${confined ? '.' : detail ? `: ${detail}` : ''}`)
  }
}
