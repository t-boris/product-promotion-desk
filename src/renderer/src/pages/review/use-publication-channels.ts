import { useEffect } from 'react'
import type { DraftInput } from '../../../../shared/api'
import { postTypeOfPlatform } from '../../../../shared/quick-post'
import { hasTopicField } from '../../../../shared/topic-tag'
import type { Id } from '../../../../shared/types'
import { toInput } from './DraftEditor'
import { saveIntent, whereRows, type SaveIntent, type WhereRow } from './post-group'
import type { PostAuthor } from './PostPreview'
import { blockedChannels } from './quick/kinds'
import { previewVoices, type PreviewVoice } from './quick/preview-model'
import { quickQuestion, reelChoice } from './quick/quick-form'
import { useSendWays } from './send-ways'
import type { PublicationFields, PublicationStart } from './use-publication-fields'
import { useChannelOptions } from './WhereToPost'

/** The channels a new post can go to, and what the ticked ones make of it. */
export interface PublicationChannels {
  /** The article as it would be saved. */
  input: DraftInput
  rows: WhereRow[] | undefined
  loading: boolean
  error: string | null
  /** Channels that cannot be ticked now, with the reason. */
  blocked: Record<Id, string>
  /** What saving does with the ticks. */
  intent: SaveIntent
  voices: Record<string, PreviewVoice>
  /** The platforms the preview can also show the post as. */
  lookAlso: string[]
  reelShown: boolean
}

export function usePublicationChannels({ productId, channelId, platform }: PublicationStart, fields: PublicationFields, author: PostAuthor): PublicationChannels {
  const { quick, chosen, known, setKnown, own, platforms, kind } = fields
  // The preview can also look at the post as the product's other connected channels of the same kind (nothing is sent to them): Threads next to Instagram.
  const lookAlso = [...new Set([own.platform, ...(known ?? []).map((row) => row.platform)])].filter((p) => postTypeOfPlatform(p) === kind)
  // A topic is sent only when one of the chosen channels has a field for it (Threads): for the others it would be a part of the post nothing can type.
  const whole = toInput(fields.form, true)
  const input = platforms.some(hasTopicField) ? whole : { ...whole, topicTag: null }
  const options = useChannelOptions(productId, kind === 'quick' ? quickQuestion(quick) : input)
  useEffect(() => {
    if (options.data) setKnown(options.data)
  }, [options.data])
  // The choice of a Reel is shown, and sent, only for the video of a post to one channel that publishes a Reel (the composer asks the same rule).
  const firstWays = useSendWays(chosen[0] ?? null)
  // The same count the composer asks with (one platform a ticked channel), so the save sends exactly what the composer shows.
  const reelShown = reelChoice(firstWays?.reels === true, platforms.length, quick)
  const rows = whereRows(options.data, chosen, { channelId, platform, target: author.target, accountLabel: author.name })
  return {
    input,
    rows,
    loading: options.loading,
    error: options.error,
    blocked: blockedChannels(rows, chosen, own),
    intent: saveIntent(chosen, rows),
    // Each sketch names its own channel's account from the latest answer (the last one while the next is asked).
    voices: previewVoices(options.data ?? known, chosen, own),
    lookAlso,
    reelShown
  }
}
