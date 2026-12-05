import { suggestionTexts } from '../../../../shared/studio-translate'
import { suggestionLabel, type MediaSuggestion } from '../../../../shared/studio'
import { useQuery } from '../../hooks'
import { StudioTranslate } from './StudioTranslate'

/**
 * The AI's line about which picture or video would suit a post it wrote from an idea. It is advice to the owner, in the application's language,
 * with "Translate" like every text the AI says in the Studio; it is never a part of the post and nothing here changes the post.
 */
export function SuggestionLine({ suggestion }: { suggestion: MediaSuggestion }) {
  return (
    <div className="note post-suggestion" data-testid="post-suggestion" data-kind={suggestion.kind}>
      <div>
        <span className="muted small">{suggestionLabel(suggestion.kind)}</span> <span data-no-i18n>{suggestion.text}</span>
      </div>
      <StudioTranslate kind="suggestion" id={suggestion.id} fields={suggestionTexts(suggestion)} />
    </div>
  )
}

/** The suggestion a saved post was made with, under its text; nothing for a post that has none. */
export function PostSuggestion({ opportunityId }: { opportunityId: string }) {
  const kept = useQuery('studio.suggestions.ofPost', { opportunityId }, ['studio'])
  return kept.data ? <SuggestionLine suggestion={kept.data} /> : null
}
