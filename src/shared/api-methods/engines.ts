import type {
  AgentAsk, AgentLesson, AgentReadiness, AgentRun, AgentTaskKind, AiTaskState, AppSettings, AssistantModelUse, EngineId, EngineModel, EngineStatus, Id
} from '../types'

/** The AI engines, and the AI at work: its runs in the browser, its questions to the owner and what it learned from the answers. */
export interface EngineMethods {
  // AI engines (REQ-006)
  'engines.list': [void, EngineStatus[]]
  'engines.check': [{ id: EngineId }, EngineStatus]
  'engines.select': [{ id: EngineId }, AppSettings]
  /** The models the engine offers (the engine's own list, kept until the next re-check). */
  'engines.models': [{ id: EngineId }, EngineModel[]]
  /** The model of the assistant's conversation, or of all AI work without a conversation; empty means the engine's general model (DEC-004, DEC-011). */
  'engines.setAssistantModel': [{ id: EngineId; use: AssistantModelUse; model: string }, AppSettings]
  /** The model an engine is asked for: empty for the engine's own default, otherwise one the engine offers. */
  'engines.setModel': [{ id: EngineId; model: string }, AppSettings]
  /** `channelId` names the channel of a `join` task; `sourceAccountId` names the Page account for `create_page` and `fill_page` tasks. */
  'agent.canStart': [{ accountId: Id; kind: AgentTaskKind | 'watch'; channelId?: Id; sourceAccountId?: Id }, AgentReadiness]
  'agent.start': [{ accountId: Id; kind: AgentTaskKind; channelId?: Id; sourceAccountId?: Id }, AgentRun]
  'agent.state': [{ accountId: Id }, AgentRun | null]
  'agent.stop': [{ accountId: Id }, AgentRun | null]
  /** Brings the browser the AI works in to the front, for the owner to act in the page the AI waits on (a CAPTCHA). */
  'agent.showBrowser': [{ accountId: Id }, { shown: boolean }]
  /** What the AI learned from the owner's answers (and the rules the owner wrote): one list, for every platform or one. */
  'lessons.list': [void, AgentLesson[]]
  'lessons.add': [{ rule: string; platform?: string | null }, AgentLesson]
  'lessons.save': [{ id: Id; rule?: string; platform?: string | null; enabled?: boolean }, AgentLesson]
  'lessons.remove': [{ id: Id }, void]
  /** The owner answers the AI's question (the pop-up): a text, or "done" for "I did it". */
  'agent.answer': [{ accountId: Id; answer: string }, AgentRun | null]
  /** Every question an AI is waiting on now, for the pop-up that appears on any screen. */
  'agent.questions': [void, AgentAsk[]]
  /** The AI runs now and those that ended in the last minute, for the progress panel. */
  'ai.activity': [void, AiTaskState[]]
  /** Stops one AI run (the engine process is ended). */
  'ai.stop': [{ id: Id }, void]
}
