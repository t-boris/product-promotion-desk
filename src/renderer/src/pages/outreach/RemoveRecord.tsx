import type { OwnerRecordKind } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { ConfirmAction } from '../../ui'
import { useDesk } from './parts'

/** Removes one record of the owner's own, after asking. */
export function RemoveRecord({ kind, id }: { kind: OwnerRecordKind; id: Id }) {
  const { run, busy, locked } = useDesk()
  return locked ? null : <ConfirmAction label="Delete" question="Delete this record?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={() => run('outreach.record.remove', { kind, id })} />
}
