import { useId } from 'react'
import type { IdeaSourceItem, IdeaSourcesView } from '../../../../shared/studio'
import { Button, ErrorNote } from '../../ui'
import { sourceGroups, sourceParts } from './studio-view'

/** One thing an idea can be made of, with the button that makes it. */
function SourceItem({ item, busy, onAdd }: { item: IdeaSourceItem; busy: boolean; onAdd: (item: IdeaSourceItem) => void }) {
  return (
    <li className="studio-source-item">
      <div className="studio-source-words" data-no-i18n>
        <strong>{item.title}</strong>
        {item.detail && <span className="muted">{item.detail}</span>}
      </div>
      <Button onClick={() => onAdd(item)} disabled={busy} data-testid={`studio-source-add-${item.key}`}>
        Add as an idea
      </Button>
    </li>
  )
}

/** The items of one kind under their heading. */
function SourceGroup({ group, busy, onAdd }: { group: ReturnType<typeof sourceGroups>[number]; busy: boolean; onAdd: (item: IdeaSourceItem) => void }) {
  return (
    <section aria-label={group.heading}>
      <h3>{group.heading}</h3>
      <ul className="studio-source-list">
        {group.items.map((item) => (
          <SourceItem key={item.key} item={item} busy={busy} onAdd={onAdd} />
        ))}
      </ul>
    </section>
  )
}

/**
 * What the application already knows that can become an idea without the AI: one quiet line that says how much there is, and opens into the
 * items, each with "Add as an idea". Nothing when there is nothing to offer.
 */
export function IdeaSources({
  view,
  open,
  busy,
  error,
  onToggle,
  onAdd
}: {
  view: IdeaSourcesView | undefined
  open: boolean
  /** An item is being added: the buttons wait. */ busy: boolean
  error: string | null
  onToggle: () => void
  onAdd: (item: IdeaSourceItem) => void
}) {
  const id = useId()
  const parts = sourceParts(view?.counts)
  if (parts.length === 0) return null
  return (
    <div className="studio-sources" data-testid="studio-sources">
      <button type="button" className="studio-sources-line" aria-expanded={open} aria-controls={`${id}-items`} onClick={onToggle} data-testid="studio-sources-toggle">
        <span className="muted">Can also come from:</span>
        {parts.map((part) => (
          <span key={part.kind} className="studio-source-part" data-testid={`studio-sources-${part.kind}`}>
            {part.text}
          </span>
        ))}
      </button>
      {open && (
        <div id={`${id}-items`} className="studio-sources-items" data-testid="studio-sources-items">
          <ErrorNote error={error} />
          {sourceGroups(view?.items ?? []).map((group) => (
            <SourceGroup key={group.kind} group={group} busy={busy} onAdd={onAdd} />
          ))}
        </div>
      )}
    </div>
  )
}
