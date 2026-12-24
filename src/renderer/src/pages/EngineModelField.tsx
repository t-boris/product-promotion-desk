import type { AssistantModelUse, EngineId } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { Button, ErrorNote } from '../ui'
import { modelNote, modelOptions } from './engine-detail'

const ASSISTANT_USES: { use: AssistantModelUse; name: string; note: string }[] = [
  { use: 'chat', name: 'For the conversation', note: 'Answers you in the panel and prepares cards.' },
  { use: 'background', name: 'For the background', note: 'The first word and the summary of an ended search, without your press.' }
]

/**
 * The model an engine is asked for, chosen from the list the engine itself gives (what it offers this account). The first choice is the engine's own
 * default. Nothing is typed: a name the engine does not list cannot be kept.
 */
export function EngineModelField({ engine, label, saved, assistant, installed }: {
  engine: EngineId; label: string; saved: string; /** The models of the marketing assistant; empty means the general one. */ assistant: Record<AssistantModelUse, string>; installed: boolean
}) {
  const models = useQuery('engines.models', { id: engine }, [], { skip: !installed })
  const [choose, state] = useAction((model: string) => call('engines.setModel', { id: engine, model }))
  const [chooseAssistant, assistantState] = useAction((use: AssistantModelUse, model: string) => call('engines.setAssistantModel', { id: engine, use, model }))
  const offered = models.data ?? []
  const options = modelOptions(offered, saved)
  const note = models.data ? modelNote(offered, saved) : ''

  return (
    <div className="engine-model" data-testid={`engine-model-${engine}`}>
      <label className="engine-model-row">
        <span className="field-label">Model</span>
        <select
          className="input"
          value={saved}
          onChange={(e) => void choose(e.target.value)}
          disabled={!installed || state.busy || (models.loading && !models.data)}
          aria-label={`Model for ${label}`}
          data-testid={`engine-model-select-${engine}`}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {models.loading && !models.data && installed && <span className="hint">Reading the models {label} offers…</span>}
      {note && (
        <span className="hint" data-testid={`engine-model-note-${engine}`}>
          {note}
        </span>
      )}
      {models.error && (
        <span className="hint warn" data-testid={`engine-model-error-${engine}`}>
          {label} did not give its list of models: {models.error}{' '}
          <Button variant="quiet" onClick={() => models.reload()}>
            Try again
          </Button>
        </span>
      )}
      <fieldset className="engine-assistant-models" disabled={!installed || assistantState.busy || (models.loading && !models.data)}>
        <legend><span>Models of the assistant</span> · <span className="muted">optional</span></legend>
        {ASSISTANT_USES.map(({ use, name, note: purpose }) => {
          const gone = Boolean(assistant[use] && models.data && !offered.some((model) => model.id === assistant[use]))
          return (
            <div key={use}>
              <label className="engine-model-row">
                <span className="field-label">{name}</span>
                <select className="input" value={assistant[use]} onChange={(event) => void chooseAssistant(use, event.target.value)} aria-invalid={gone} data-testid={`engine-assistant-${use}-${engine}`}>
                  {modelOptions(offered, assistant[use]).map((option) => (
                    <option key={option.value} value={option.value}>{option.value === '' ? 'Same as the general model' : option.label}</option>
                  ))}
                </select>
              </label>
              <span className={`hint${gone ? ' warn' : ''}`}>{gone ? 'Choose another model or “Same as the general model”. The model is not replaced by itself.' : purpose}</span>
            </div>
          )
        })}
      </fieldset>
      <ErrorNote error={state.error ?? assistantState.error} />
    </div>
  )
}
