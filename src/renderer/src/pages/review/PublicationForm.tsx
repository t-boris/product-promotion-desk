import { useEffect, useMemo, useRef, useState } from 'react'
import { postTypeOfPlatform, type PostType } from '../../../../shared/quick-post'
import { hasTopicField } from '../../../../shared/topic-tag'
import { originIds, postAbout, type MediaSuggestion, type PostOrigin } from '../../../../shared/studio'
import type { Attachment, GroupChannelOption, Id, IsoTime } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote, useOpenForm } from '../../ui'
import { openReel } from '../studio/reel/start-reel'
import { DraftEditor, emptyForm, toInput, type DraftForm } from './DraftEditor'
import { dropPost, keepPost, newPostKey, type KeptPost } from './kept-post'
import { PostDrafter } from './PostDrafter'
import { toAttachment } from './PostEditorParts'
import { PostFromMaterial } from './PostFromMaterial'
import type { PostAuthor } from './PostPreview'
import { saveIntent, saveLabel, toggled, whereRows } from './post-group'
import { WhereToPost, useChannelOptions } from './WhereToPost'
import { plannedTimeNote } from '../posts/planned-note'
import { materialNote } from '../studio/material-view'
import { SuggestionLine } from '../studio/SuggestionLine'
import { ANGLE_FORMAT_LABEL } from '../studio/workbench-view'
import { blockedChannels, channelOnPlatform, chosenPlatforms } from './quick/kinds'
import { QuickComposer } from './quick/QuickComposer'
import { QUICK_SLOTS } from './quick/quick-slots'
import { previewVoices } from './quick/preview-model'
import { chooseVideo, emptyQuickForm, formAsSent, quickInput, quickQuestion, quickReason, reelChoice, withMaterial, type QuickForm } from './quick/quick-form'
import { useSendWays } from './send-ways'
import { savePlan, saveReason } from './quick/save-plan'
import { storeDrawn } from './quick/store-card'
import type { StudioWrite } from './quick/studio-write'
import { NOTHING_GIVEN, afterTicks, kindAfter } from './quick/switch-kind'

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
export function PublicationForm({ productId, channelId, platform, author, plannedAt = null, origin = null, kept = null, video = null, onCreated, onCancel }: { /** The form as it was left for the Studio, to go on with. */ kept?: KeptPost | null; /** The finished video the post starts with. */ video?: Attachment | null; productId: Id; channelId: Id; platform: string; author: PostAuthor; /** What the post is made from in the Studio, or null. */ origin?: PostOrigin | null; /** The time the post is planned for when it was started from a day of the calendar; the draft is saved with it. */ plannedAt?: IsoTime | null; /** `note` says what could not be done beside saving (a time a channel cannot take). */ onCreated: (channelId: Id, note?: string) => void; onCancel: () => void }) {
  // The form is open on demand, so "Save as draft" is the screen's filled button while it is the form opened last.
  const saveVariant = useOpenForm()
  // One form for each kind of post; the channels ticked decide which one is shown.
  const [form, setForm] = useState<DraftForm>(() => {
    const start = kept?.form ?? emptyForm(true)
    // A channel of articles shows the video among the files of the post.
    return video && !kept ? { ...start, attachments: [video] } : start
  })
  // A picture post is saved with the link the owner wrote (none): the core gives each version its own channel's site address with that channel's tags
  // (DEC-044), and the preview shows each platform's own, with its own account's name, from the core's answer about the channels (`previewVoices`).
  const [quick, setQuick] = useState<QuickForm>(() => {
    const start = kept?.quick ?? emptyQuickForm()
    return video ? chooseVideo(start, video) : start
  })
  // The channel the screen is on is ticked until the owner ticks anything; nothing else is ticked for them.
  const [picked, setPicked] = useState<Id[] | null>(kept?.picked ?? null)
  const chosen = picked ?? [channelId]
  // The platform of every channel, from the last answer of the core: the kind is known before the next answer comes (the question depends on the kind).
  const [known, setKnown] = useState<GroupChannelOption[] | undefined>(undefined)
  const own = { channelId, platform }
  const platforms = chosenPlatforms(known, chosen, own)
  // With nothing ticked the form stays the kind it was: unticking the last channel must not swap the fields for the other kind's empty ones.
  const [lastKind, setLastKind] = useState<PostType>(() => kept?.lastKind ?? postTypeOfPlatform(platform))
  const kind = kindAfter(platforms, lastKind)
  // What each kind's fields were last given from the other's, so that words changed there are never written over (`carried`).
  const [given, setGiven] = useState(kept?.given ?? NOTHING_GIVEN)
  // A post from the Studio is being written by itself right now. When the ticks swap the fields for the other kind's meanwhile, its answer has
  // nowhere to go: the start is armed again at once, so the writer of the fields shown writes the post and the form is not left empty.
  const flying = useRef(false)
  const [auto, setAuto] = useState(origin !== null && kept === null)
  const toggle = (id: Id): void => {
    const next = toggled(chosen, id)
    const after = afterTicks(chosenPlatforms(known, next, own), kind, { form, quick, given })
    if (after.kind !== kind && flying.current) setAuto(true)
    setPicked(next)
    setLastKind(after.kind)
    setForm(after.pair.form)
    setQuick(after.pair.quick)
    setGiven(after.pair.given)
  }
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
  const placed = useRef(kept !== null)
  const [placedNow, setPlacedNow] = useState(false)
  useEffect(() => {
    if (placed.current || !first.data) return
    placed.current = true
    const file = toAttachment(first.data)
    setQuick((current) => withMaterial(current, file))
    setForm((current) => (current.attachments.length > 0 ? current : { ...current, attachments: [file] }))
    setPlacedNow(true)
  }, [first.data])
  // The writer starts by itself once, and only after the session's picture or video is in the post: it is told whether the post shows a video.
  const materialSettled = sessionId === null || offered.error !== null || (offered.data !== undefined && (!offered.data.preselect || first.error !== null || first.data === null || placedNow))
  // The AI's line about the picture or the video, from the call that wrote the post; saved with the post, and kept while channels change.
  const [suggestion, setSuggestion] = useState<MediaSuggestion | null>(kept?.suggestion ?? null)
  const starts = auto && materialSettled
  const studio = useMemo<StudioWrite | null>(() => (origin ? { auto: starts, onStarted: () => { flying.current = true; setAuto(false) }, onDropped: () => setAuto(true), onEnded: () => { flying.current = false }, onSuggestion: setSuggestion } : null), [origin !== null, starts])
  const fromMaterial = sessionId !== null && offered.data ? materialNote(offered.data, first.data?.name ?? null) : null
  // Once the owner has left for a video, the form is kept under its key, and what is changed afterwards is kept too.
  const [keptKey, setKeptKey] = useState<string | null>(kept?.key ?? null)
  const asKept = (key: string): KeptPost => ({ key, productId, channelId, plannedAt, origin, form, quick, picked, lastKind, given, suggestion })
  useEffect(() => {
    if (keptKey) keepPost(asKept(keptKey))
  }, [keptKey, form, quick, picked, lastKind, given, suggestion])
  const [createVideo, creatingVideo] = useAction(async () => {
    const key = keptKey ?? newPostKey()
    keepPost(asKept(key))
    setKeptKey(key)
    await openReel(productId, { kind: 'post', originId: key, title: quick.caption.trim().split('\n')[0].slice(0, 80) || author.name })
  })
  const [create, creating] = useAction(async () => {
    // A card, and every slide of a carousel, is drawn and stored when the post is saved, not before: nothing is stored for a post that is never saved.
    const sent = formAsSent(quick, reelShown)
    const draft = kind === 'quick' ? quickInput(sent, await storeDrawn(productId, sent)) : input
    const plan = savePlan(intent, productId, draft, originIds(origin, suggestion))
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
    setKeptKey(null)
    dropPost(keptKey)
    setForm(emptyForm(true))
    setQuick(emptyQuickForm())
    setGiven(NOTHING_GIVEN)
    setSuggestion(null)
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
            <div className="muted small">The AI writes the post from it: read it and change it before you save. The post you save is remembered on the idea in the Studio.</div>
          </div>
        )}
        {kind === 'quick' ? (
          <QuickComposer {...QUICK_SLOTS} productId={productId} channelId={chosen[0] ?? null} form={quick} onChange={setQuick} platforms={platforms} channelOn={(wanted) => channelOnPlatform(known, chosen, wanted, own)} lookAlso={lookAlso} author={author} voices={voices} disabled={creating.busy} autoFocus={picked === null} idea={about} sessionId={sessionId} studio={studio} onCreateVideo={() => void createVideo()} />
        ) : (
          <>
            <PostFromMaterial productId={productId} channelId={channelId} form={form} onChange={setForm} />
            <PostDrafter productId={productId} channelId={channelId} form={form} onChange={setForm} startAbout={about || undefined} sessionId={sessionId} studio={studio} />
            <DraftEditor form={form} onChange={setForm} withTitle disabled={creating.busy} draft={null} autoFocus={picked === null} ai={{ channelId }} post={{ productId, platform, author, voices, waysOf: channelId, platforms }} />
          </>
        )}
        {suggestion && <SuggestionLine suggestion={suggestion} />}
        <WhereToPost
          heading="Where to post"
          note="Tick every channel this post should go to. Nothing is ticked for you but the channel you are on; “Suggested” only marks a channel the post fits. A picture post (Instagram, Threads, Facebook) and an article cannot go together."
          rows={rows}
          loading={options.loading}
          error={options.error}
          chosen={chosen}
          onToggle={toggle}
          disabled={creating.busy}
          blocked={blocked}
          alone="This product has no other channel that can post. Connect another one to write a post for several channels."
        />
        <ErrorNote error={creating.error ?? creatingVideo.error} />
        <div className="form-actions">
          {reason && (
            <span className="muted small" data-testid="create-publication-reason">
              {reason}
            </span>
          )}
          <Button
            onClick={() => {
              dropPost(keptKey)
              onCancel()
            }}
            disabled={creating.busy}
          >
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
