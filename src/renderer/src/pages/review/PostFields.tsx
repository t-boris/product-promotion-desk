// The fields only a post in the post editor has: where the community or the platform files it, and what it shows.

import type { Dispatch, SetStateAction } from 'react'
import type { SendWays } from '../../../../shared/post-format'
import { hasTopicField } from '../../../../shared/topic-tag'
import { reelProblem } from '../../../../shared/video-as'
import { coverVideoOf } from '../../../../shared/video-cover'
import type { Blocked } from '../../assist/block'
import { coverKey, videoCoverOf, type DraftForm } from './draft-form'
import type { DraftPost } from './DraftEditor'
import { PostFlair } from './PostFlair'
import { PostInstagramOptions } from './PostInstagramOptions'
import { PostPictures, type PostEditorState } from './PostEditorParts'
import { PostTopic } from './PostTopic'
import { PostVideoAs } from './PostVideoAs'
import { PostVideoCoverOf } from './PostVideoCover'

interface PostFieldsProps {
  post: DraftPost
  form: DraftForm
  onChange: Dispatch<SetStateAction<DraftForm>>
  disabled: boolean
}

/** The topic, on a platform that files a post under one, and the flair, in a community that has them. */
export function PostPlaceFields({ post, form, onChange, disabled, blocked }: PostFieldsProps & { blocked: Blocked | null }) {
  const shared = { title: form.title, text: form.text, disabled, blocked }
  return (
    <>
      {(post.platforms ?? [post.platform]).some(hasTopicField) && <PostTopic value={form.topicTag} onChange={(topicTag) => onChange((current) => ({ ...current, topicTag }))} {...shared} />}
      {post.channelId && <PostFlair channelId={post.channelId} value={form.flair} onChange={(flair) => onChange((current) => ({ ...current, flair }))} {...shared} />}
    </>
  )
}

/** The pictures and videos, the cover of the one video, and what the channel's way of sending can do with them. */
export function PostMediaFields({ post, form, onChange, disabled, ways, editor }: PostFieldsProps & { ways: SendWays | undefined; editor: PostEditorState }) {
  const { productId, channelId } = post
  return (
    <>
      <PostPictures form={form} productId={productId} disabled={disabled} editor={editor} />
      <PostVideoCoverOf
        productId={productId}
        attachments={form.attachments}
        cover={videoCoverOf(form)}
        onChange={(videoCover) => onChange((current) => ({ ...current, videoCover, videoCoverFor: videoCover ? coverKey(coverVideoOf(current.attachments)) : null }))}
        disabled={disabled}
      />
      {channelId && ways?.reels && reelProblem(form.attachments) === null && (
        <PostVideoAs value={form.videoAs} onChange={(videoAs) => onChange((current) => ({ ...current, videoAs }))} disabled={disabled} />
      )}
      {channelId && ways?.instagramMedia && (
        <PostInstagramOptions
          attachments={form.attachments}
          postForm={form.postForm}
          altText={form.altText}
          userTags={form.userTags}
          onChange={(patch) => onChange((current) => ({ ...current, ...patch }))}
          disabled={disabled}
        />
      )}
    </>
  )
}
