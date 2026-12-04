import { MAX_IDEA_WISH } from '../../../../shared/studio'
import { Button } from '../../ui'
import { mixBar } from './studio-view'

/**
 * The bar that stays at the bottom of the board while ideas are ticked: "Mix selected (N)" with an optional wish. The AI makes new ideas from the
 * ticked ones and keeps them beside the others; the ticked ideas stay as they are.
 */
export function MixBar({
  selected,
  wish,
  busy,
  blocked,
  onWish,
  onMix,
  onClear
}: {
  selected: number
  wish: string
  busy: boolean
  /** The AI cannot help now (no engine, no approved passport): the reason is said above, at "Ask the AI for ideas". */ blocked: boolean
  onWish: (text: string) => void
  onMix: () => void
  onClear: () => void
}) {
  const model = mixBar(selected)
  if (!model) return null
  return (
    <div className="studio-mix" role="region" aria-label="Mix ideas" data-testid="studio-mix">
      <input
        className="input studio-mix-wish"
        value={wish}
        maxLength={MAX_IDEA_WISH}
        onChange={(e) => onWish(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && model.canMix && !busy && !blocked) onMix()
        }}
        disabled={busy}
        placeholder="Optional: what the mix should be like"
        aria-label="What the mix should be like"
        data-testid="studio-mix-wish"
      />
      {model.hint && (
        <span className="muted small" role="status" data-testid="studio-mix-hint">
          {model.hint}
        </span>
      )}
      <Button variant="secondary" icon="sparkles" onClick={onMix} disabled={!model.canMix || busy || blocked} data-testid="studio-mix-run">
        {busy ? 'Mixing…' : model.label}
      </Button>
      <Button variant="quiet" onClick={onClear} disabled={busy} data-testid="studio-mix-clear">
        Clear selection
      </Button>
    </div>
  )
}
