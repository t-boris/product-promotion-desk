import type { PostType } from '../../../../shared/quick-post'
import { postAbout, type PostOrigin } from '../../../../shared/studio'
import type { Attachment, Id, IsoTime } from '../../../../shared/types'
import { Button, Card, ErrorNote, useOpenForm } from '../../ui'
import { DraftEditor } from './DraftEditor'
import type { KeptPost } from './kept-post'
import { PostDrafter } from './PostDrafter'
import { PostFromMaterial } from './PostFromMaterial'
import type { PostAuthor } from './PostPreview'
import { PublicationOrigin } from './PublicationOrigin'
import { saveLabel } from './post-group'
import { WhereToPost } from './WhereToPost'
import { SuggestionLine } from '../studio/SuggestionLine'
import { channelOnPlatform } from './quick/kinds'
import { QuickComposer } from './quick/QuickComposer'
import { QUICK_SLOTS } from './quick/quick-slots'
import type { StudioWrite } from './quick/studio-write'
import { usePublicationChannels, type PublicationChannels } from './use-publication-channels'
import { usePublicationFields, type PublicationFields, type PublicationStart } from './use-publication-fields'
import { useKeptForm, useSavePublication, whyNotSaved } from './use-publication-save'
import { useSessionMaterial, useStudioWriter } from './use-publication-studio'

interface Props {
  productId: Id
  channelId: Id
  platform: string
  author: PostAuthor
  /** The time the post is planned for when it was started from a day of the calendar; the draft is saved with it. */
  plannedAt?: IsoTime | null
  /** What the post is made from in the Studio, or null. */
  origin?: PostOrigin | null
  /** The form as it was left for the Studio, to go on with. */
  kept?: KeptPost | null
  /** The finished video the post starts with. */
  video?: Attachment | null
  /** `note` says what could not be done beside saving (a time a channel cannot take). */
  onCreated: (channelId: Id, note?: string) => void
  onCancel: () => void
}

/**
 * Write a post by hand for one channel, or for several (DEC-032). It is saved as a draft (a version for each channel): nothing is
 * published until it is approved. `onCreated` says which channel the post is for, so the screen can show it.
 *
 * The form follows the channels ticked (REQ-001): Instagram, Threads and Facebook make a picture post (a caption and one picture, with the card the
 * app draws as the default), every other channel an article (a title, the text, pictures in it). The two are never ticked together, so the other
 * kind's channels are off, with the reason, while one kind is ticked; with nothing ticked the form stays the kind it was and every channel is offered.
 * Changing the channels never loses a word (owner, 2026-12-04): channels of the same kind share the one text, and when the kind changes, the text
 * and the picture or video go to the other kind's fields (`switch-kind.ts`). Each channel's own version is made from that text when the post is saved.
 *
 * Opened from the Studio (`origin`: an idea, and the angle chosen for it in the workbench), the form says what it is made from, and arrives written
 * (owner, 2026-12-04: "there must be no empty place when we make a post from an idea"): the writer of the kind shown starts once by itself and
 * gives the text, the title or the card's headline, and one line about which picture or video would suit the post, shown under the fields and
 * saved with the post. The session's picture or video is put in the post as before. Nothing is saved, approved or sent by this: the owner reads,
 * changes and saves the draft, and the saved post remembers what it was made from.
 *
 * "Create a video with AI" leaves for the Studio: the form is kept as it is (`kept-post.ts`) and opened again with `kept`; `video` is a finished
 * video to put into the post, the kept one or a new one.
 */
export function PublicationForm({ productId, channelId, platform, author, plannedAt = null, origin = null, kept = null, video = null, onCreated, onCancel }: Props) {
  // The form is open on demand, so "Save as draft" is the screen's filled button while it is the form opened last.
  const saveVariant = useOpenForm()
  const start: PublicationStart = { productId, channelId, platform, plannedAt, origin, kept, video }
  const fields = usePublicationFields(start)
  const channels = usePublicationChannels(start, fields, author)
  const material = useSessionMaterial(start, fields)
  const { suggestion, setSuggestion, studio } = useStudioWriter(start, fields, material.settled)
  const left = useKeptForm(start, fields, { suggestion, name: author.name })
  const [create, creating] = useSavePublication({ start, fields, channels, suggestion, left, onSaved: () => setSuggestion(null), onCreated })
  const { reason, stopped } = whyNotSaved(fields.kind, fields.quick, channels)
  const giveUp = (): void => {
    left.drop()
    onCancel()
  }

  return (
    <Card title="New publication">
      <div className="review-body">
        {origin && <PublicationOrigin origin={origin} material={material.note} />}
        <PublicationEditor start={start} fields={fields} channels={channels} author={author} studio={studio} disabled={creating.busy} onCreateVideo={left.createVideo} />
        {suggestion && <SuggestionLine suggestion={suggestion} />}
        <WhereToPost
          heading="Where to post"
          note="Tick every channel this post should go to. Nothing is ticked for you but the channel you are on; “Suggested” only marks a channel the post fits. A picture post (Instagram, Threads, Facebook) and an article cannot go together."
          rows={channels.rows}
          loading={channels.loading}
          error={channels.error}
          chosen={fields.chosen}
          onToggle={fields.toggle}
          disabled={creating.busy}
          blocked={channels.blocked}
          alone="This product has no other channel that can post. Connect another one to write a post for several channels."
        />
        <ErrorNote error={creating.error ?? left.error} />
        <FormActions kind={fields.kind} reason={reason} busy={creating.busy} stopped={stopped} variant={saveVariant} label={saveLabel(channels.intent)} onSave={() => void create()} onCancel={giveUp} />
      </div>
    </Card>
  )
}

interface FormActionsProps {
  kind: PostType
  /** Why the post cannot be saved as it stands, said beside the buttons. */
  reason: string | null
  busy: boolean
  stopped: boolean
  variant: ReturnType<typeof useOpenForm>
  label: string
  onSave: () => void
  onCancel: () => void
}

function FormActions({ kind, reason, busy, stopped, variant, label, onSave, onCancel }: FormActionsProps) {
  return (
    <div className="form-actions">
      {reason && (
        <span className="muted small" data-testid="create-publication-reason">
          {reason}
        </span>
      )}
      <Button onClick={onCancel} disabled={busy}>
        Cancel
      </Button>
      <Button variant={variant} onClick={onSave} disabled={busy || stopped} data-testid={kind === 'quick' ? 'quick-save' : 'create-publication'} data-post-type={kind}>
        {label}
      </Button>
    </div>
  )
}

interface PublicationEditorProps {
  start: PublicationStart
  fields: PublicationFields
  channels: PublicationChannels
  author: PostAuthor
  studio: StudioWrite | null
  disabled: boolean
  onCreateVideo: () => void
}

/** The fields of the kind of post the ticked channels make: the composer of a picture post, or the editor of an article with its helpers. */
function PublicationEditor({ start, fields, channels, author, studio, disabled, onCreateVideo }: PublicationEditorProps) {
  const { productId, channelId, platform, origin } = start
  const { form, setForm, chosen, platforms } = fields
  const { voices } = channels
  // What the AI helps of the form are told the post is about: the idea, and the angle chosen for it.
  const about = origin ? postAbout(origin) : ''
  const sessionId = origin?.sessionId ?? null
  const autoFocus = fields.picked === null
  if (fields.kind === 'quick') {
    return (
      <QuickComposer
        {...QUICK_SLOTS}
        productId={productId}
        channelId={chosen[0] ?? null}
        form={fields.quick}
        onChange={fields.setQuick}
        platforms={platforms}
        channelOn={(wanted) => channelOnPlatform(fields.known, chosen, wanted, fields.own)}
        lookAlso={channels.lookAlso}
        author={author}
        voices={voices}
        disabled={disabled}
        autoFocus={autoFocus}
        idea={about}
        sessionId={sessionId}
        studio={studio}
        onCreateVideo={onCreateVideo}
      />
    )
  }
  return (
    <>
      <PostFromMaterial productId={productId} channelId={channelId} form={form} onChange={setForm} />
      <PostDrafter productId={productId} channelId={channelId} form={form} onChange={setForm} startAbout={about || undefined} sessionId={sessionId} studio={studio} />
      <DraftEditor form={form} onChange={setForm} withTitle disabled={disabled} draft={null} autoFocus={autoFocus} ai={{ channelId }} post={{ productId, platform, author, voices, waysOf: channelId, platforms }} />
    </>
  )
}
