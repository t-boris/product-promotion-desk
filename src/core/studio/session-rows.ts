// The turns and the angles of a session of the workbench as the database keeps them, read for the screen and for the AI.

import { jsonOrUndefined } from '../../shared/problems'
import { ANGLE_FORMATS, ANGLE_STATUSES, IDEA_SCORE_KEYS, SESSION_ASKS, type IdeaScores, type PlatformFit, type StudioAngle, type StudioTurn, type TurnAsk } from '../../shared/studio'
import type { Id } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import type { StudioMaterials } from './session-material'
import { parseList } from './stored-list'

type Row = Record<string, unknown>

const ASKS_KEPT: readonly TurnAsk[] = [...SESSION_ASKS, 'cross']

/** The scores of an angle as they were stored: the four judgements, and the fit per platform. A row that cannot be read whole has plain middles. */
function parseAngleScores(json: unknown): {
  scores: IdeaScores
  fit: PlatformFit[]
} {
  const value = jsonOrUndefined(typeof json === 'string' ? json : '{}')
  const read = isRecord(value) ? value : {}
  const scores = {} as IdeaScores
  for (const key of IDEA_SCORE_KEYS) {
    const entry = read[key]
    const judged = isRecord(entry) && typeof entry.value === 'number'
    scores[key] = judged ? { value: entry.value as number, reason: typeof entry.reason === 'string' ? entry.reason : '' } : { value: 5, reason: '' }
  }
  const fit = (Array.isArray(read.fit) ? (read.fit as unknown[]) : []).flatMap((entry): PlatformFit[] =>
    isRecord(entry) && typeof entry.platform === 'string' && typeof entry.value === 'number'
      ? [{ platform: entry.platform, value: entry.value, reason: typeof entry.reason === 'string' ? entry.reason : '' }]
      : []
  )
  return { scores, fit }
}

/** The uses of an angle as they were stored; what cannot be read is left out. */
function parseUses(json: unknown): { materialId: string; atMs: number | null; why: string }[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    if (!Array.isArray(value)) return []
    return (value as unknown[]).flatMap((entry) =>
      isRecord(entry) && typeof entry.materialId === 'string' ? [{ materialId: entry.materialId, atMs: typeof entry.atMs === 'number' ? entry.atMs : null, why: typeof entry.why === 'string' ? entry.why : '' }] : []
    )
  } catch {
    return []
  }
}

/** The angles of a session, those of the latest turn first; each with the angles it was crossed from and the material it stands on that are still there. */
export function readAngles(core: Core, materials: StudioMaterials, sessionId: Id): StudioAngle[] {
  const rows = core.db.prepare('SELECT a.* FROM studio_angles a JOIN studio_turns t ON t.id = a.turn_id WHERE a.session_id = ? ORDER BY t.position DESC, a.position, a.rowid').all(sessionId) as Row[]
  const title = new Map(rows.map((r) => [r.id as string, r.title as string]))
  const material = new Map(rows.length > 0 ? materials.list({ sessionId }).map((item) => [item.id, item.kind === 'note' ? 'a note' : item.title] as const) : [])
  return rows.map((r) => {
    const { scores, fit } = parseAngleScores(r.scores_json)
    return {
      id: r.id as string,
      sessionId,
      turnId: r.turn_id as string,
      title: r.title as string,
      hook: r.hook as string,
      sketch: r.sketch as string,
      audience: r.audience as string,
      format: ANGLE_FORMATS.find((format) => format === r.format) ?? 'text',
      platforms: parseList(r.platforms_json),
      scores,
      fit,
      risks: r.risks as string,
      needs: r.needs as string,
      parents: parseList(r.parents_json).flatMap((id) => (title.has(id) ? [{ id, title: title.get(id) as string }] : [])),
      uses: parseUses(r.uses_json).flatMap((use) => (material.has(use.materialId) ? [{ ...use, title: material.get(use.materialId) as string }] : [])),
      status: ANGLE_STATUSES.find((status) => status === r.status) ?? 'new',
      createdAt: r.created_at as string
    }
  })
}

/** The turns of a session, the oldest first, each with its own of the session's angles. */
export function readTurns(core: Core, sessionId: Id, angles: readonly StudioAngle[]): StudioTurn[] {
  return (core.db.prepare('SELECT * FROM studio_turns WHERE session_id = ? ORDER BY position').all(sessionId) as Row[]).map((r) => ({
    id: r.id as string,
    role: r.role === 'ai' ? 'ai' : 'owner',
    text: r.text as string,
    ask: ASKS_KEPT.find((ask) => ask === r.ask) ?? 'free',
    // In the order the AI gave them.
    angles: angles.filter((angle) => angle.turnId === r.id),
    createdAt: r.created_at as string
  }))
}
