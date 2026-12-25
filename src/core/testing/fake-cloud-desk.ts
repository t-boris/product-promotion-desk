// The desk functions of the Data API for the FakeCloud, with the semantics of cloud/schema.sql: who holds the desk, which copy is the last one,
// who asks for the desk. Each gets the desks of all users and changes only that of the user who calls.

export interface DeskRow {
  holderId: string | null
  holderName: string | null
  generation: number
  snapshotKey: string | null
  savedAt: string | null
  checkedAt: string | null
  requestId: string | null
  requestName: string | null
  requestedAt: string | null
  vaultSalt: string | null
}

export const emptyDesk = (): DeskRow => ({
  holderId: null,
  holderName: null,
  generation: 0,
  snapshotKey: null,
  savedAt: null,
  checkedAt: null,
  requestId: null,
  requestName: null,
  requestedAt: null,
  vaultSalt: null
})

export interface DeskCall {
  desks: Map<string, DeskRow>
  /** The user who calls. */
  me: string
  /** The computer the call is made from. */
  computerId: string
  now: string
  args: Record<string, unknown>
}

/** What the function raises instead of an answer. */
type Refusal = 'not_holder' | 'stale'

/** The desk of the user, made when there is none yet. */
function ensureDesk({ desks, me }: DeskCall): DeskRow {
  let desk = desks.get(me)
  if (!desk) {
    desk = emptyDesk()
    desks.set(me, desk)
  }
  return desk
}

function claim(call: DeskCall): DeskRow {
  const { computerId, now, args } = call
  const desk = ensureDesk(call)
  const force = args.force === true
  if (desk.holderId !== null && desk.holderId !== computerId && !force) return desk
  const clear = desk.requestId === computerId || force
  Object.assign(desk, { holderId: computerId, holderName: String(args.computer_name ?? ''), checkedAt: now })
  if (clear) Object.assign(desk, { requestId: null, requestName: null, requestedAt: null })
  return desk
}

function check({ desks, me, computerId, now }: DeskCall): DeskRow | undefined {
  const desk = desks.get(me)
  if (desk && desk.holderId === computerId) desk.checkedAt = now
  return desk
}

function save({ desks, me, computerId, now, args }: DeskCall): DeskRow | Refusal {
  const desk = desks.get(me)
  if (!desk || desk.holderId !== computerId) return 'not_holder'
  if (desk.generation !== Number(args.base)) return 'stale'
  return Object.assign(desk, { generation: desk.generation + 1, snapshotKey: String(args.key), savedAt: now, checkedAt: now })
}

function request({ desks, me, computerId, now, args }: DeskCall): DeskRow | undefined {
  const desk = desks.get(me)
  if (desk && desk.holderId !== computerId) Object.assign(desk, { requestId: computerId, requestName: String(args.computer_name ?? ''), requestedAt: now })
  return desk
}

function release({ desks, me, computerId }: DeskCall): DeskRow | undefined {
  const desk = desks.get(me)
  if (desk && desk.holderId === computerId) Object.assign(desk, { holderId: null, holderName: null })
  return desk
}

/** The first salt stays: a later caller is given that one. */
function vaultSalt(call: DeskCall): DeskRow {
  const desk = ensureDesk(call)
  if (desk.vaultSalt === null) desk.vaultSalt = String(call.args.salt)
  return desk
}

/** The functions by the names the Data API gives them. Undefined: the user has no desk yet. */
export const DESK_FUNCTIONS: Partial<Record<string, (call: DeskCall) => DeskRow | Refusal | undefined>> = {
  desk_state: ({ desks, me }) => desks.get(me),
  desk_claim: claim,
  desk_check: check,
  desk_save: save,
  desk_request: request,
  desk_release: release,
  desk_vault_salt: vaultSalt
}
