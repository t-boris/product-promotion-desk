// The AI engines: what one is asked for, and what it answers.

import type { EngineId, EngineModel, EngineStatus } from '../../shared/types'
import type { McpLaunch } from '../mcp/protocol'

export interface AiTask {
  /** Short label for logs, e.g. "passport.synthesize". */
  label: string
  /** What the progress panel calls this run, in words; without it the panel uses the label's usual name. */
  title?: string
  /** What this run is about (a profile id, an account id): the block that started it shows only its own runs. */
  subject?: string
  prompt: string
  system?: string
  /** Working directory for the engine process; read-only analysis only. */
  cwd?: string
  timeoutMs?: number
  /**
   * An agent run (DEC-018): the engine owns a goal and works for as long as it needs by calling the tools of this MCP server. It then runs with
   * FULL ACCESS, as the owner decided (like MarkView's agents). Without it the engine only answers with text, and a tool-free engine has no tools.
   */
  agent?: {
    server: string
    launch: McpLaunch
    /**
     * The post mission (B1): the engine has no power but the tools of this MCP server (no shell, no files, no web of its own), and nothing it
     * prints on a failure is put into an error message (a failure says only that the engine failed and its exit code): what an engine prints
     * can echo the pages it worked on, and an error message reaches the log and the owner's lists. An engine that cannot be held to the
     * tools (`confinesAgent` is not true) is never given `confined`: it refuses it, and the application does not ask (the owner decided on
     * 2026-11-20 that any selected agent may work the browser). Without it the run has full access, as in DEC-018.
     */
    confined?: boolean
    /**
     * The mission works pages of strangers or publishes (post, join, watch, research): nothing the engine or the system printed is put into an
     * error message, whatever the engine can be held to. Set for every such mission, so a run with full access leaks no page text either.
     */
    quiet?: boolean
  }
  /**
   * The engine may create files in this folder and nowhere else (the sandbox allows writing in it): the pictures of account profiles (DEC-019),
   * made with the engine's own image tool. Only an engine with `makesImages` accepts it.
   */
  makeFiles?: { dir: string }
  /** The model the engine is asked for, by the name it knows it. Without it the engine uses the model chosen for it in Settings, or its own default. */
  model?: string
  /**
   * The engine may search the web and read the pages it finds during this run, and has no other tool: a post is written with it, and the model decides
   * from the owner's wish whether to use it. What it reads is untrusted, so what it answers is checked before anything is made of it.
   */
  search?: boolean
  /**
   * Pictures the engine is shown with the prompt (a picture of the library, a frame of a video), at most `AI_IMAGES_MAX`. Only files inside the
   * application's media folder: the adapter checks each path again and refuses the whole run otherwise. The prompt names them in order by
   * their labels ("Picture 1: frame at 0:12 of yacht.mp4"). An agent run takes none.
   */
  images?: AiImage[]
}

/** A picture shown to the engine: the absolute path of a file in the media folder, and what the prompt calls it. */
export interface AiImage {
  path: string
  label: string
}

/** The most pictures one run of an engine is shown. */
export const AI_IMAGES_MAX = 8

export type AiErrorKind = 'unavailable' | 'failed' | 'cancelled' | 'timeout' | 'invalid_output'

export class AiError extends Error {
  readonly kind: AiErrorKind
  constructor(kind: AiErrorKind, message: string) {
    super(message)
    this.name = 'AiError'
    this.kind = kind
  }
}

export interface AiRunOptions {
  signal?: AbortSignal
  onProgress?: (message: string) => void
}

/** An installed command-line AI engine (Codex or Claude Code). It only returns text: it holds no sending tools. */
export interface AiEngine {
  readonly id: EngineId
  readonly label: string
  /**
   * True only when the adapter can guarantee the engine has no tools at all (cannot read files, run commands or
   * browse). Automatic replies are allowed only with a tool-free engine, because comment text is untrusted input.
   */
  readonly toolFree: boolean
  /** True when the engine can run an agent mission (`AiTask.agent`): it works the application's browser through the MCP server it is given. */
  readonly supportsAgent?: boolean
  /**
   * True when an agent run can be held to the tools of the application's MCP server and nothing else (`AiTask.agent.confined`): the engine
   * has no shell, no file access and no web of its own. Only such an engine may publish for the owner (the post mission).
   */
  readonly confinesAgent?: boolean
  /** True when the engine can make a picture with its own image tool (`AiTask.makeFiles`). */
  readonly makesImages?: boolean
  check(): Promise<EngineStatus>
  /** The models the engine offers for this account, as the engine itself lists them: no model is asked anything. Rejects with AiError when the list cannot be read. */
  models(): Promise<EngineModel[]>
  /** Resolves with the final text. A failure of the engine process rejects with AiError and never crashes the app. */
  run(task: AiTask, options?: AiRunOptions): Promise<string>
}
