import { useId, type ReactNode } from 'react'
import { Button } from '../../../ui'
import { useDraft } from './use-draft'

/** A message of a stage: what happened in bold, what it means, and what can be done about it. */
export function ReelNote({ tone = 'info', title, children, actions, testId }: { tone?: 'info' | 'warn' | 'good' | 'bad'; title?: ReactNode; children?: ReactNode; actions?: ReactNode; testId?: string }) {
  return (
    <div className={`${tone === 'bad' ? 'error-note' : `note${tone === 'info' ? '' : ` ${tone}`}`} reel-note`} role={tone === 'bad' ? 'alert' : undefined} data-testid={testId}>
      {title && <b>{title}</b>}
      {children}
      {actions && <div className="row">{actions}</div>}
    </div>
  )
}

/** Something is being made: the turning ring and what is happening, read aloud when it changes. */
/** What is being done now, with the way to stop it when there is one. */
export function Working({ children, stop }: { children: ReactNode; stop?: { press: () => void; disabled: boolean } }) {
  return (
    <p className="row muted reel-working" role="status">
      <span className="ai-ring" aria-hidden="true" />
      <span>{children}</span>
      {stop && (
        <Button onClick={stop.press} disabled={stop.disabled}>
          Stop
        </Button>
      )}
    </p>
  )
}

/** Words of the owner, the AI or a site inside a sentence of the application: shown as they are, never translated. */
export const Own = ({ children }: { children: ReactNode }) => <span translate="no">{children}</span>

export function Kv({ rows }: { rows: { name: string; value: ReactNode }[] }) {
  return (
    <dl className="kv reel-kv">
      {rows.map((row) => (
        <div key={row.name} className="reel-kv-row">
          <dt>{row.name}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A labelled text of several lines or one, saved a moment after the typing pauses and when the field is left. */
export function DraftField({ label, value, onSave, rows, hint, problem, placeholder, disabled, maxLength, testId }: { label: string; value: string; onSave: (value: string) => Promise<boolean>; /** One line when it is not given. */ rows?: number; hint?: string; problem?: string | null; placeholder?: string; disabled?: boolean; maxLength?: number; testId?: string }) {
  const id = useId()
  const draft = useDraft(value, onSave)
  const shared = {
    id,
    className: `input${problem ? ' reel-invalid' : ''}`,
    value: draft.shown,
    disabled,
    maxLength,
    placeholder,
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': problem || hint ? `${id}-says` : undefined,
    onBlur: draft.flush,
    'data-testid': testId
  }
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {rows ? <textarea {...shared} rows={rows} onChange={(event) => draft.change(event.target.value)} /> : <input {...shared} type="text" onChange={(event) => draft.change(event.target.value)} />}
      {(problem || hint) && (
        <span id={`${id}-says`} className={`hint${problem ? ' bad' : ''}`} role={problem ? 'alert' : undefined}>
          {problem ?? hint}
        </span>
      )}
    </div>
  )
}

/** The bar at the end of a stage: what stands in the way (or what comes next), and the way on. It stays in sight while the stage is scrolled. */
export function StageFoot({ says, bad = false, children }: { says: ReactNode; bad?: boolean; children: ReactNode }) {
  return (
    <div className="reel-foot">
      <p className={`hint${bad ? ' bad' : ''}`} role={bad ? 'status' : undefined}>
        {says}
      </p>
      {children}
    </div>
  )
}
