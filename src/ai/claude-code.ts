import { AiError, type AiTask } from '../core/ports'
import { parseModelName } from '../shared/engine-model'
import { jsonOrUndefined } from '../shared/problems'
import type { EngineModel } from '../shared/types'
import { readFileSync } from 'node:fs'
import { CliEngine, type CliEngineOptions } from './cli-engine'
import { pictureList, type ShownImage } from './images'
import type { ProcessResult } from './process'

/**
 * What a web search may use, and nothing else: the search and the reading of a page. Checked with a real run (Claude Code 2.1.330, `-p` with
 * `--tools WebSearch,WebFetch --permission-mode dontAsk --allowedTools ...`): it found and opened pages and answered with their addresses. `--tools` names
 * the only built-in tools there are, `--allowedTools` lets them run without a question, and `dontAsk` refuses anything else. Without a search the run has
 * no tool at all (`--tools ""`), and `toolFree` is about that run: a search run is never one that answers comments on its own.
 */
const SEARCH_TOOLS = 'WebSearch,WebFetch'

/**
 * How a run that is shown pictures talks: Claude Code with no tools sees nothing by a file's path (measured 2026-12-03), so the pictures go in
 * the message itself, which only the stream protocol carries; `--verbose` is what `-p` needs to print a stream. It stays tool-free: the same
 * `--tools ""` follows.
 */
const STREAM_FORMAT = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose']

/** The fields this application reads of the final event of a stream run. */
interface ResultEvent {
  type?: unknown
  subtype?: unknown
  is_error?: unknown
  result?: unknown
  errors?: unknown
}

/** The `result` event a line of the stream holds; null for a line that is not a JSON object and for every other event. */
function resultEvent(line: string): ResultEvent | null {
  const text = line.trim()
  if (!text.startsWith('{')) return null
  const event = jsonOrUndefined(text) as ResultEvent | undefined
  return event?.type === 'result' ? event : null
}

/** What the engine said in its final event: the answer, or the errors it lists instead of one. */
function wordsOf(event: ResultEvent): string {
  if (typeof event.result === 'string') return event.result
  if (!Array.isArray(event.errors)) return ''
  return event.errors.filter((x): x is string => typeof x === 'string').join(' ')
}

/**
 * The final event of a stream run (`{"type":"result","subtype":"success","is_error":false,"result":"..."}`): its text, and whether it reports a
 * failure. Lines that are not JSON objects, and every other event (the start, the assistant's messages, rate limits), are passed over; the last
 * `result` wins. Null when there is none.
 */
export function streamResult(stdout: string): { text: string; failed: boolean } | null {
  let found: { text: string; failed: boolean } | null = null
  for (const line of stdout.split('\n')) {
    const event = resultEvent(line)
    if (!event) continue
    const subtype = typeof event.subtype === 'string' ? event.subtype : null
    const failed = event.is_error === true || (subtype !== null && subtype !== 'success')
    found = { text: wordsOf(event) || (failed ? (subtype ?? '') : ''), failed }
  }
  return found
}

/** The list of models in a line of the answer to `initialize`; undefined for a line that is something else. */
function modelsInLine(line: string): unknown {
  if (!line.startsWith('{')) return undefined
  const message = jsonOrUndefined(line) as { type?: string; response?: { response?: { models?: unknown } } } | undefined
  return message?.type === 'control_response' ? message.response?.response?.models : undefined
}

/** One entry of that list as a choice for the owner; none for an entry that is not one. */
function modelChoice(entry: { value?: unknown; displayName?: unknown; description?: unknown }): EngineModel[] {
  // "default" is no choice of its own: it is the engine's own default, which the application's first option already is.
  if (typeof entry.value !== 'string' || entry.value === 'default' || !parseModelName(entry.value)) return []
  return [{ id: entry.value, label: typeof entry.displayName === 'string' && entry.displayName ? entry.displayName : entry.value, description: typeof entry.description === 'string' ? entry.description : '' }]
}

/** A server name that is one entry of an allow-list: a space or a comma would make it several, a wildcard would make it more. */
const PLAIN_SERVER_NAME = /^[A-Za-z0-9_-]+$/

/**
 * Claude Code in print mode. The prompt goes to stdin and the answer comes back as plain text.
 * The engine is given NO ability to act: every built-in tool is disabled (`--tools ""`), permission prompts are
 * answered with "deny" (`dontAsk`), MCP servers are ignored and user/project slash commands are off, so it can
 * only produce text. Sending anything is the application's job and always passes the SendGate (REQ-004).
 *
 * toolFree is true because of those flags, checked against `claude --help` ("--tools \"\"" disables all built-in
 * tools; "--strict-mcp-config" with no "--mcp-config" loads no MCP server) and against the real CLI: its stream-json
 * init event listed tools=[], mcp_servers=[], skills=[] and slash_commands=[] for exactly this argument list. The
 * listed agents are not callable because the tool that starts them is among the disabled built-ins. A future CLI
 * version that changed these flags would invalidate this claim, so the flags and this value must change together.
 *
 * An agent mission (`task.agent`, DEC-018) is a different run: the engine gets FULL ACCESS (`--dangerously-skip-permissions`, as MarkView
 * starts its agents) and only the application's MCP server (`--strict-mcp-config`, so the owner's other servers, among them other
 * browsers, are not loaded). `--mcp-config` takes several values, so it is the last option; the goal goes on stdin.
 *
 * The post mission (`task.agent.confined`) publishes for the owner, and what the engine reads on the pages is untrusted: there the engine has
 * NO power but the application's tools. Three flags, each checked against `claude --help` and by a real run (Claude Code 2.1.325, a stand-in
 * MCP server in an empty folder, the init event of `--output-format stream-json --verbose`):
 *  - `--tools ""` removes every built-in tool (the init event listed only `mcp__<server>__<tool>`). It is the one that matters: in
 *    `dontAsk` mode alone `ls` and a read of a file in the folder still ran, because read-only tools need no approval;
 *  - `--allowedTools mcp__<server>` allows the tools of the application's server and nothing else: without it `dontAsk` denied the toolbox too;
 *  - `--permission-mode dontAsk` denies whatever is not allowed, so a tool a future version adds despite `--tools ""` is refused, not asked.
 * `--dangerously-skip-permissions` is not given. These flags and `confinesAgent` must change together.
 */
export class ClaudeCodeEngine extends CliEngine {
  readonly id = 'claude' as const
  readonly label = 'Claude Code'
  readonly toolFree = true
  readonly supportsAgent = true
  readonly confinesAgent = true
  protected readonly binaryName = 'claude'

  constructor(options: CliEngineOptions = {}) {
    super(options)
  }

  /**
   * Claude Code has no command that lists models, but the protocol the Agent SDK speaks answers `initialize` with the models of this account
   * (`models`: value, displayName, description). With no user message nothing is sent to a model, so it costs nothing and takes under a second.
   * `--setting-sources ""` keeps the owner's own settings out of it.
   */
  protected modelsCommand(): { args: string[]; stdin: string } {
    return {
      args: ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--setting-sources', ''],
      stdin: `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`
    }
  }

  protected parseModels(stdout: string): EngineModel[] {
    for (const line of stdout.split('\n')) {
      const models = modelsInLine(line)
      if (Array.isArray(models)) return models.flatMap(modelChoice)
    }
    throw new Error('there was no answer to "initialize" in its output')
  }

  protected buildArgs(task: AiTask, _cwd?: string, images: readonly ShownImage[] = []): string[] {
    if (task.agent) return this.agentArgs(task, task.agent)
    const args = [
      '-p',
      // With pictures the prompt is one message of the stream protocol (the pictures as image blocks, then the text), and the answer comes back as
      // a stream of events. Without them the run is exactly what it always was: the prompt as text in, the answer as text out.
      ...(images.length > 0 ? STREAM_FORMAT : ['--output-format', 'text']),
      ...this.modelArgs(task),
      // A web search gives the engine the search and the reading of a page, and nothing else (no shell, no files, no other tool); otherwise no tool at all.
      '--tools',
      task.search ? SEARCH_TOOLS : '',
      '--permission-mode',
      'dontAsk',
      ...(task.search ? ['--allowedTools', SEARCH_TOOLS] : []),
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--no-session-persistence'
    ]
    if (task.system) args.push('--system-prompt', task.system)
    return args
  }

  private agentArgs(task: AiTask, agent: NonNullable<AiTask['agent']>): string[] {
    const { command, args: serverArgs, env } = agent.launch
    const config = { mcpServers: { [agent.server]: { command, args: serverArgs, env } } }
    const args = ['-p', '--output-format', 'text', ...this.modelArgs(task), ...this.accessFlags(agent), '--disable-slash-commands', '--no-session-persistence']
    if (task.system) args.push('--system-prompt', task.system)
    return [...args, '--strict-mcp-config', '--mcp-config', JSON.stringify(config)]
  }

  /** With pictures: one user message of the stream protocol, the pictures first (base64, each with its type), then the prompt with their list. */
  protected override buildInput(task: AiTask, images: readonly ShownImage[] = []): string {
    if (images.length === 0) return super.buildInput(task, images)
    const content = [
      ...images.map((image) => ({ type: 'image', source: { type: 'base64', media_type: image.mime, data: readFileSync(image.path).toString('base64') } })),
      { type: 'text', text: `${task.prompt}${pictureList(images)}` }
    ]
    return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`
  }

  /** A run with pictures printed a stream of events: its answer is the text of the final `result` event. Any other run is read as before. */
  protected override interpret(result: ProcessResult, task: AiTask): string {
    if (!task.images || task.images.length === 0 || task.agent) return super.interpret(result, task)
    const final = result.outcome === 'exited' ? streamResult(result.stdout) : null
    // No final event (stopped, crashed, or an output this application does not read): the events are not shown as if they were an answer.
    if (!final) return super.interpret({ ...result, stdout: '' }, task)
    // The process ended and said how: its own words are the answer or the failure, not the events around them.
    if (!final.failed) return super.interpret({ ...result, stdout: final.text }, task)
    return super.interpret({ ...result, exitCode: result.exitCode === 0 ? 1 : result.exitCode, stdout: '', stderr: final.text || result.stderr }, task)
  }

  /** What the engine may do besides calling the application's tools: everything (DEC-018), or, for a confined run, nothing at all. */
  private accessFlags(agent: NonNullable<AiTask['agent']>): string[] {
    if (!agent.confined) return ['--dangerously-skip-permissions']
    if (!PLAIN_SERVER_NAME.test(agent.server)) throw new AiError('failed', 'The name of the tool server is not a plain name, so the engine cannot be held to its tools.')
    return ['--tools', '', '--permission-mode', 'dontAsk', '--allowedTools', `mcp__${agent.server}`]
  }
}
