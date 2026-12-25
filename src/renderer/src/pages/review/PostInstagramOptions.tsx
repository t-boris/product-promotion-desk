import { useId } from 'react'
import {
  ALT_TEXT_MAX,
  STORY_HINT,
  altTextProblem,
  storyProblem,
  type InstagramPostForm,
  type InstagramUserTag
} from '../../../../shared/instagram-media'
import { kindsOf } from '../../../../shared/post-format'
import type { Attachment } from '../../../../shared/types'
import { Field, Hint, SegmentedControl } from '../../ui'
import { InstagramPeopleTags } from './InstagramPeopleTags'
import { usePeopleTags } from './use-people-tags'

type FormChoice = 'feed' | InstagramPostForm

/**
 * Instagram API publishing options (DEC-097): choose Feed post vs 24-hour Story when there is one attachment,
 * and on picture feed posts optionally set custom `alt_text` and tag people (`user_tags`). Every choice is
 * bound into the approval hash so what is approved is exactly what Instagram receives.
 */
export function PostInstagramOptions({
  attachments,
  postForm,
  altText,
  userTags,
  onChange,
  disabled
}: {
  attachments: readonly Attachment[]
  postForm: InstagramPostForm | null
  altText: string
  userTags: InstagramUserTag[]
  onChange: (patch: Partial<{ postForm: InstagramPostForm | null; altText: string; userTags: InstagramUserTag[] }>) => void
  disabled: boolean
}) {
  const people = usePeopleTags(userTags, (tags) => onChange({ userTags: tags }))
  const canStory = storyProblem(attachments) === null
  const { pictures, videos } = kindsOf(attachments)
  const isStory = postForm === 'story' && canStory

  if (!canStory && pictures === 0) return null

  const chooseForm = (next: FormChoice): void => {
    people.clearError()
    onChange({ postForm: next === 'story' ? 'story' : null })
  }

  return (
    <div className="rows" data-testid="draft-instagram-options">
      {canStory && <StoryChoice isStory={isStory} isVideo={videos > 0} onChoose={chooseForm} disabled={disabled} />}

      {!isStory && pictures > 0 && (
        <>
          <AltText value={altText} onChange={(next) => onChange({ altText: next })} disabled={disabled} />
          <InstagramPeopleTags people={people} disabled={disabled} />
        </>
      )}
    </div>
  )
}

/** Feed post (a Reel, for a video) or a 24-hour Story, for a post with one attachment. */
function StoryChoice({ isStory, isVideo, onChoose, disabled }: { isStory: boolean; isVideo: boolean; onChoose: (form: FormChoice) => void; disabled: boolean }) {
  const id = useId()
  return (
    <div className="field" data-testid="draft-instagram-form">
      <span className="field-label">Publish on Instagram as</span>
      <SegmentedControl<FormChoice>
        label="Publish on Instagram as"
        name={`ig-form-${id}`}
        options={[
          // One video goes out as a Reel that is shown in the feed too (DEC-082): it is named so, not "Feed post".
          { value: 'feed', label: isVideo ? 'Reel' : 'Feed post' },
          { value: 'story', label: 'Story' }
        ]}
        value={isStory ? 'story' : 'feed'}
        onChange={onChoose}
        disabled={disabled}
        testIdPrefix="draft-ig-form-"
        describedBy={isStory ? `${id}-story-hint` : undefined}
      />
      {isStory && <Hint id={`${id}-story-hint`}>{STORY_HINT}</Hint>}
    </div>
  )
}

function AltText({ value, onChange, disabled }: { value: string; onChange: (altText: string) => void; disabled: boolean }) {
  return (
    <Field label="Alt text (optional)" hint={altTextProblem(value) ?? `Custom accessibility description sent to Instagram (${[...value.trim()].length}/${ALT_TEXT_MAX}).`}>
      <input
        className="input"
        value={value}
        disabled={disabled}
        maxLength={ALT_TEXT_MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Describe what the picture shows"
        data-testid="draft-ig-alt-text"
      />
    </Field>
  )
}
