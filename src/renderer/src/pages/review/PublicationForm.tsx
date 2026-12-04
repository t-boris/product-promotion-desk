import { useEffect, useRef, useState } from 'react'
import { postTypeOfPlatform } from '../../../../shared/quick-post'
import { hasTopicField } from '../../../../shared/topic-tag'
import { originIds, postAbout, type PostOrigin } from '../../../../shared/studio'
import type { GroupChannelOption, Id, IsoTime } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote, useOpenForm } from '../../ui'
import { DraftEditor, emptyForm, toInput, type DraftForm } from './DraftEditor'
import { PostDrafter } from './PostDrafter'
import { toAttachment } from './PostEditorParts'
import { PostFromMaterial } from './PostFromMaterial'
import type { PostAuthor } from './PostPreview'
import { saveIntent, saveLabel, toggled, whereRows } from './post-group'
import { WhereToPost, useChannelOptions } from './WhereToPost'
import { plannedTimeNote } from '../posts/planned-note'
import { materialNote } from '../studio/material-view'
import { ANGLE_FORMAT_LABEL } from '../studio/workbench-view'
import { blockedChannels, chosenPlatforms, kindOfChannels } from './quick/kinds'
import { QuickComposer } from './quick/QuickComposer'
import { QUICK_SLOTS } from './quick/quick-slots'
import { previewVoices } from './quick/preview-model'
import { emptyQuickForm, formAsSent, isCardPicture, quickInput, quickQuestion, quickReason, reelChoice, withMaterial, type QuickForm } from './quick/quick-form'
import { useSendWays } from './send-ways'
import { savePlan, saveReason } from './quick/save-plan'
import { storeCard } from './quick/store-card'

/**
 * Write a post by hand for one channel, or for several (DEC-032). It is saved as a draft (a version for each channel): nothing is
 * published until it is approved. `onCreated` says which channel the post is for, so the screen can show it.
 *
 * The form follows the channels ticked (REQ-001): Instagram, Threads and Facebook make a picture post (a caption and one picture, with the card the
 * app draws as the default), every other channel an article (a title, the text, pictures in it). The two are never ticked together, so the other
 * kind's channels are off, with the reason, while one kind is ticked; with nothing ticked the article form shows and every channel is offered.
 * Each kind keeps what was typed in it while the form is open, so ticking the other kind and coming back loses nothing.
 *
 * Opened from the Studio (`origin`: an idea, and the angle chosen for it in the workbench), the form says what it is made from, tells the AI helps of
 * both kinds of post what the post is about, and the saved post remembers it. Nothing is written for the owner: the fields start empty, as always.
 */
export function PublicationForm({ productId, channelId, platform, author, plannedAt = null, origin = null, onCreated, onCancel }: { productId: Id; channelId: Id; platform: string; author: PostAuthor; /** What the post is made from in the Studio, or null. */ origin?: PostOrigin | null; /** The time the post is planned for when it was started from a day of the calendar; the draft is saved with it. */ plannedAt?: IsoTime | null; /** `note` says what could not be done beside saving (a time a channel cannot take). */ onCreated: (channelId: Id, note?: string) => void; onCancel: () => void }) {
  // The form is open on demand, so "Save as draft" is the screen's filled button while it is the form opened last.
  const saveVariant = useOpenForm()
  // One form for each kind of post; the channels ticked decide which one is shown.
  const [form, setForm] = useState<DraftForm>(emptyForm(true))
  // A picture post is saved with the link the owner wrote (none): the core gives each version its own channel's site address with that channel's tags
  // (DEC-044), and the preview shows each platform's own, with its own account's name, from the core's answer about the channels (`previewVoices`).
  const [quick, setQuick] = useState<QuickForm>(emptyQuickForm())
  // The channel the screen is on is ticked until the owner ticks anything; nothing else is ticked for them.
  const [picked, setPicked] = useState<Id[] | null>(null)
  const chosen = picked ?? [channelId]
  // The platform of every channel, from the last answer of the core: the kind is known before the next answer comes (the question depends on the kind).
  const [known, setKnown] = useState<GroupChannelOption[] | undefined>(undefined)
  const own = { channelId, platform }
  const platforms = chosenPlatforms(known, chosen, own)
  const kind = kindOfChannels(platforms)
  // The preview can also look at the post as the product's other connected channels of the same kind (nothing is sent to them): Threads next to Instagram.
  const lookAlso = [...new Set([own.platform, ...(known ?? []).map((row) => row.platform)])].filter((p) => postTypeOfPlatform(p) === kind)
  // A topic is sent only when one of the chosen channels has a field for it (Threads): for the others it would be a part of the post nothing can type.
  const whole = toInput(form, true)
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
  // Each sketch names its own channel's account from the latest answer (the last one while the next is asked).
  const voices = previewVoices(options.data ?? known, chosen, own)
  const blocked = blockedChannels(rows, chosen, own)
  const intent = saveIntent(chosen, rows)
  // What the AI helps of the form are told the post is about: the idea, and the angle chosen for it.
  const about = origin ? postAbout(origin) : ''
  // A post made from a session starts with the session's material: the picture or the video the chosen angle uses (else the first video, else
  // the first picture) is put in the post once; the owner changes or removes it like any other. The rest stays one press away, in the library.
  const sessionId = origin?.sessionId ?? null
  const offered = useQuery('studio.materials.forPost', { sessionId: sessionId ?? '' }, [], { skip: sessionId === null })
  const first = useQuery('media.item', { id: offered.data?.preselect ?? '' }, [], { skip: !offered.data?.preselect })
  const placed = useRef(false)
  useEffect(() => {
    if (placed.current || !first.data) return
    placed.current = true
    const file = toAttachment(first.data)
    setQuick((current) => withMaterial(current, file))
    setForm((current) => (current.attachments.length > 0 ? current : { ...current, attachments: [file] }))
  }, [first.data])
  const fromMaterial = sessionId !== null && offered.data ? materialNote(offered.data, first.data?.name ?? null) : null
  const [create, creating] = useAction(async () => {
    // A card is drawn and stored when the post is saved, not before: nothing is stored for a post that is never saved.
    const sent = formAsSent(quick, reelShown)
    const draft = kind === 'quick' ? quickInput(sent, isCardPicture(sent) ? await storeCard(productId, sent) : undefined) : input
    const plan = savePlan(intent, productId, draft, originIds(origin))
    if (!plan) return
    const made = plan.method === 'publications.create' ? [(await call('publications.create', plan.args)).opportunity.id] : (await call('postGroups.create', plan.args)).versions.map((v) => v.card.opportunity.id)
    // A time chosen on the calendar goes on every version the channel can take; a refusal is reported, the draft stays.
    const refused: string[] = []
    if (plannedAt) {
      for (const id of made) {
        try {
          await call('publications.schedule', { id, at: plannedAt })
        } catch (error) {
          refused.push(error instanceof Error ? error.message : String(error))
        }
      }
    }
    setForm(emptyForm(true))
    setQuick(emptyQuickForm())
    setPicked(null)
    onCreated(intent.kind === 'single' ? intent.channelId : channelId, plannedTimeNote(made.length, refused))
  })
  const empty = !input.text && !input.title && !input.link && (input.attachments?.length ?? 0) === 0
  const reason = kind === 'quick' ? saveReason(quick, intent) : empty ? 'Write a title, a text or a link first.' : intent.kind === 'none' ? intent.reason : null
  const stopped = kind === 'quick' ? quickReason(quick) !== null : empty

  return (
    <Card title="New publication">
      <div className="review-body">
        {origin && (
          <div className="note post-idea" data-testid="post-from-idea">
            <div>
              <span className="muted small">From your idea</span> <strong data-no-i18n>{origin.title}</strong>
            </div>
            {origin.detail && <div data-no-i18n>{origin.detail}</div>}
            {origin.angle && (
              <div className="post-idea-angle" data-testid="post-from-angle">
                <div>
                  <span className="muted small">Chosen angle</span> <strong data-no-i18n>{origin.angle.title}</strong> <Badge>{ANGLE_FORMAT_LABEL[origin.angle.format]}</Badge>
                </div>
                <blockquote className="post-idea-hook" data-no-i18n>
                  {origin.angle.hook}
                </blockquote>
                <div data-no-i18n>{origin.angle.sketch}</div>
              </div>
            )}
            {fromMaterial && (
              <div data-testid="post-from-material">
                {fromMaterial.placed && (
                  <>
                    <span className="muted small">From the material</span> <strong data-no-i18n>{fromMaterial.placed}</strong>{' '}
                  </>
                )}
                {fromMaterial.lines.map((line) => (
                  <span key={line} className="muted small">
                    {line}{' '}
                  </span>
                ))}
              </div>
            )}
            <div className="muted small">The AI here is told about it, and the post you save is remembered on the idea in the Studio.</div>
          </div>
        )}
        {kind === 'quick' ? (
          <QuickComposer {...QUICK_SLOTS} productId={productId} channelId={chosen[0] ?? null} form={quick} onChange={setQuick} platforms={platforms} lookAlso={lookAlso} author={author} voices={voices} disabled={creating.busy} autoFocus={picked === null} idea={about} sessionId={sessionId} />
        ) : (
          <>
            <PostFromMaterial productId={productId} channelId={channelId} form={form} onChange={setForm} />
            <PostDrafter productId={productId} channelId={channelId} form={form} onChange={setForm} startAbout={about || undefined} sessionId={sessionId} />
            <DraftEditor form={form} onChange={setForm} withTitle disabled={creating.busy} draft={null} autoFocus={picked === null} ai={{ channelId }} post={{ productId, platform, author, voices, waysOf: channelId, platforms }} />
          </>
        )}
        <WhereToPost
          heading="Where to post"
          note="Tick every channel this post should go to. Nothing is ticked for you but the channel you are on; “Suggested” only marks a channel the post fits. A picture post (Instagram, Threads, Facebook) and an article cannot go together."
          rows={rows}
          loading={options.loading}
          error={options.error}
          chosen={chosen}
          onToggle={(id) => setPicked(toggled(chosen, id))}
          disabled={creating.busy}
          blocked={blocked}
          alone="This product has no other channel that can post. Connect another one to write a post for several channels."
        />
        <ErrorNote error={creating.error} />
        <div className="form-actions">
          {reason && (
            <span className="muted small" data-testid="create-publication-reason">
              {reason}
            </span>
          )}
          <Button onClick={onCancel} disabled={creating.busy}>
            Cancel
          </Button>
          <Button variant={saveVariant} onClick={() => void create()} disabled={creating.busy || stopped || intent.kind === 'none'} data-testid={kind === 'quick' ? 'quick-save' : 'create-publication'} data-post-type={kind}>
            {saveLabel(intent)}
          </Button>
        </div>
      </div>
    </Card>
  )
}
