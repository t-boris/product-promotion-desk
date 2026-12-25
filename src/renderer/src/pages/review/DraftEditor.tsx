import type { Dispatch, ReactNode, SetStateAction } from 'react'
import type { SendWays } from '../../../../shared/post-format'
import { cleanTopicTag } from '../../../../shared/topic-tag'
import type { Draft, Id } from '../../../../shared/types'
import { Badge } from '../../ui'
import { previewContent, type DraftForm } from './draft-form'
import { DraftAttachments, DraftLinkRow, DraftTextField, DraftTitleField, type PostBox } from './DraftFields'
import { FoundSources } from './FoundSources'
import { OutlineDraft } from './OutlineDraft'
import { PostMediaFields, PostPlaceFields } from './PostFields'
import { PostPreview, type PostAuthor } from './PostPreview'
import type { PreviewVoice } from './quick/preview-model'
import { SectionAssist } from './SectionAssist'
import { rangeOf } from './section-assist'
import { TranslateDraft } from './TranslateDraft'
import { useDraftEditor } from './useDraftEditor'

export { emptyForm, toInput, useDraftForm, type DraftForm } from './draft-form'

/** What a draft is for, named to the AI that helps with it: an item with a card, or the channel of a new publication. */
export interface DraftAi {
  opportunityId?: Id
  channelId?: Id
}

/** A post in the post editor (DEC-030): where it goes, and whose pictures it takes. */
export interface DraftPost {
  productId: Id
  platform: string
  author: PostAuthor
  /** A new post for several channels: each platform's own account and link (`previewVoices`), so each sketch names its own channel's. */
  voices?: Readonly<Record<string, PreviewVoice>>
  /** The channel whose way of sending judges the post in the preview: the one it is for, or the one a new post is written on. */
  waysOf: Id
  /** The channel this version of the post is for: its community's own form (the flairs it offers) is read for the Flair line. Left out, there is no such line. */
  channelId?: Id
  /** The platforms of the channels a new post is written for, when the owner chooses them in the same form: the Topic line shows when any of them has a topic field. Left out: `platform` alone. */
  platforms?: readonly string[]
}

export interface DraftEditorProps {
  form: DraftForm
  /** A state setter: a change is applied to the form as it is then, never to the one a slow answer was asked from (lesson 84). */
  onChange: Dispatch<SetStateAction<DraftForm>>
  withTitle: boolean
  disabled: boolean
  /** Who wrote the saved draft and what it was based on, shown above the text. */
  draft: Draft | null
  /** Put the cursor in the first field when the editor appears (a form opened on demand: the button that opened it is gone). */
  autoFocus?: boolean
  /**
   * The AI beside the title and the text: it writes an empty one and improves a filled one. Name the item the text is for (a reply or a post
   * that has a card) or the channel (a new publication). Left out, the editor has no AI control (a draft that can no longer change).
   */
  ai?: DraftAi
  /** A reply: the channel it goes out on, so what the platform charges for an answer is said under the text. Left out for a post, whose preview says its price. */
  replyOn?: Id
  /** A post is written in the post editor (DEC-030): the product whose library holds its pictures, and the platform the preview shows it as. */
  post?: DraftPost
}

/** Who wrote the saved draft, and what it was based on. */
function DraftMeta({ draft }: { draft: Draft }) {
  return (
    <div className="draft-meta">
      <Badge>{draft.author === 'ai' ? 'Prepared by the AI' : 'Written by you'}</Badge>
      {draft.rationale && <span data-testid="draft-rationale">Why: {draft.rationale}</span>}
    </div>
  )
}

/** The text of a post beside the sketch of how its platform shows it. */
function PostPair({ post, form, ways, children }: { post: DraftPost; form: DraftForm; ways: SendWays | undefined; children: ReactNode }) {
  return (
    <div className="post-pair">
      <div className="post-text-col">{children}</div>
      <PostPreview content={previewContent(form, ways)} flair={form.flair} topic={cleanTopicTag(form.topicTag) || null} channelPlatform={post.platform} author={post.author} voices={post.voices} ways={ways} />
    </div>
  )
}

function ReplyPrice({ price }: { price: string | null }) {
  if (!price) return null
  return (
    <p className="muted small" data-testid="reply-price">
      {price}
    </p>
  )
}

/** What the AI does with the whole draft: its translation, and a plan of it as a carousel or a video. */
function WholeDraftTools({ form, withTitle, disabled, set }: { form: DraftForm; withTitle: boolean; disabled: boolean; set: (patch: Partial<DraftForm>) => void }) {
  return (
    <>
      <TranslateDraft title={form.title} text={form.text} disabled={disabled} onTranslated={(translated) => set(withTitle ? translated : { text: translated.text })} />
      <OutlineDraft title={form.title} text={form.text} disabled={disabled} />
    </>
  )
}

/** The box of the post editor for the text, with "Change a part" in it where the AI helps; null for a draft that is not written there. */
function postBoxOf({ form, onChange, ai, disabled }: DraftEditorProps, { inPost, editor, picked, setPicked, blocked }: ReturnType<typeof useDraftEditor>): PostBox | null {
  if (!inPost) return null
  const range = rangeOf(picked?.start, picked?.end, form.text)
  const changePart = ai ? <SectionAssist form={form} onChange={onChange} ai={ai} range={range} onPick={setPicked} editor={editor} blocked={blocked} disabled={disabled} /> : null
  return { editor, onSelection: (start, end) => setPicked({ start, end }), slot: changePart }
}

/** Editor for a reply or a publication. Editing never changes what was approved: saving creates a new draft. */
export function DraftEditor(props: DraftEditorProps) {
  const { form, onChange, withTitle, disabled, draft, autoFocus = false, ai } = props
  const state = useDraftEditor(props)
  const { inPost, ways, replyPrice, editor, blocked, help, sources, set } = state
  const field = { form, set, disabled, help }
  const text = (
    <>
      <DraftTextField {...field} withTitle={withTitle} autoFocus={autoFocus && !withTitle} postBox={postBoxOf(props, state)} />
      <FoundSources sources={sources} />
    </>
  )

  return (
    <div className="draft-form" data-testid="draft-editor">
      {draft && <DraftMeta draft={draft} />}
      {withTitle && <DraftTitleField {...field} autoFocus={autoFocus} />}
      {inPost ? (
        <PostPair post={inPost} form={form} ways={ways}>
          {text}
        </PostPair>
      ) : (
        <>
          {text}
          <ReplyPrice price={replyPrice} />
        </>
      )}
      {ai && <WholeDraftTools form={form} withTitle={withTitle} disabled={disabled || blocked !== null} set={set} />}
      {inPost && <PostPlaceFields post={inPost} form={form} onChange={onChange} disabled={disabled} blocked={blocked} />}
      <DraftLinkRow form={form} set={set} disabled={disabled} withImages={!inPost} />
      {inPost ? <PostMediaFields post={inPost} form={form} onChange={onChange} ways={ways} editor={editor} disabled={disabled} /> : <DraftAttachments form={form} set={set} disabled={disabled} />}
    </div>
  )
}
