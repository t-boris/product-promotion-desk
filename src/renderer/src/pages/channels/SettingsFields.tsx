import { DEFAULT_POST_LOCATION, MAX_LOCATION_LENGTH, takesLocation } from '../../../../shared/post-location'
import type { AssistField, Channel } from '../../../../shared/types'
import { AiField } from '../../assist/AiField'
import type { Blocked } from '../../assist/block'
import { useQuery } from '../../hooks'
import { Field } from '../../ui'
import { clockTime } from '../feed/watching-line'
import { CUSTOM_INTERVAL, CUSTOM_INTERVAL_HINT, INTERVAL_HINT, LOOK_BACK_HINT, intervalChoice, intervalChoices, lookBackChoices, lookBackDoneHint, queriesHint, type Choice } from './check-schedule'
import type { SettingsDraft } from './form'
import type { SetSetting } from './useSettingsDraft'

/** What every group of fields of the settings form edits. */
interface DraftProps {
  draft: SettingsDraft
  set: SetSetting
}

function Options({ choices }: { choices: Choice[] }) {
  return choices.map((choice) => (
    <option key={choice.value} value={choice.value}>
      {choice.label}
    </option>
  ))
}

/** How often the channel is checked (a preset or a number of minutes) and how far back its first look goes; the first look is closed once it is made. */
export function ScheduleFields({
  draft,
  set,
  customInterval,
  onPickInterval,
  storedLookBack,
  lookedBackAt
}: DraftProps & { customInterval: boolean; onPickInterval: (value: string) => void; storedLookBack: string; lookedBackAt: string | null }) {
  const interval = intervalChoice(draft.checkIntervalMin, customInterval)
  return (
    <>
      <Field label="Check every" hint={INTERVAL_HINT}>
        <select className="input" value={interval} onChange={(e) => onPickInterval(e.target.value)} data-testid="settings-interval-choice">
          <Options choices={intervalChoices()} />
        </select>
      </Field>
      {interval === CUSTOM_INTERVAL && (
        <Field label="Custom (minutes)" hint={CUSTOM_INTERVAL_HINT}>
          <input className="input" inputMode="numeric" value={draft.checkIntervalMin} onChange={(e) => set('checkIntervalMin', e.target.value)} data-testid="settings-interval" />
        </Field>
      )}
      <Field label="First look" hint={lookedBackAt ? lookBackDoneHint(clockTime(lookedBackAt, { now: new Date() })) : LOOK_BACK_HINT}>
        <select className="input" value={draft.lookBackDays} onChange={(e) => set('lookBackDays', e.target.value)} disabled={lookedBackAt !== null} data-testid="settings-look-back">
          <Options choices={lookBackChoices(storedLookBack)} />
        </select>
      </Field>
    </>
  )
}

/** The place a post gets when the channel has none of its own: the product's, else the one of Settings. */
export interface FallbackPlace {
  name: string
  /** The name with where it comes from. */
  described: string
}

/** The fallback place of a channel's posts, or null where the application puts no place on a post (DEC-005). */
export function useFallbackPlace(channel: Channel): FallbackPlace | null {
  const placed = takesLocation(channel.platform)
  const appLocation = useQuery('app.settings.get', undefined, ['settings'], { skip: !placed }).data?.postLocation ?? DEFAULT_POST_LOCATION
  const productLocation = useQuery('products.list', undefined, ['products'], { skip: !placed }).data?.find((p) => p.id === channel.productId)?.location ?? null
  if (!placed) return null
  return { name: productLocation ?? appLocation, described: productLocation ? `${productLocation} (the product's)` : `${appLocation} (Settings)` }
}

export function LocationField({ draft, set, fallback }: DraftProps & { fallback: FallbackPlace }) {
  return (
    <div className="wide">
      <Field label="Location of posts" hint={`Empty: ${fallback.described}. Posts on this channel are published with this place.`}>
        <input className="input" value={draft.location} maxLength={MAX_LOCATION_LENGTH} placeholder={fallback.name} onChange={(e) => set('location', e.target.value)} data-testid="settings-location" />
      </Field>
    </div>
  )
}

/** The texts of the form the AI can write or improve, with the names it knows them by. */
const AI_TEXTS = [
  { key: 'style', label: 'Style of replies' },
  { key: 'topics', label: 'Topics to watch' },
  { key: 'queries', label: 'Search queries' }
] as const
type AiTextKey = (typeof AI_TEXTS)[number]['key']

/** What is written in the other text fields of the form, so the AI fits the field into the channel's settings. */
function textsAround(draft: SettingsDraft, skip: AiTextKey): { label: string; text: string }[] {
  return AI_TEXTS.filter(({ key }) => key !== skip && draft[key].trim() !== '').map(({ key, label }) => ({ label, text: draft[key] }))
}

/** One text of the channel's settings, written by the owner or with the AI. */
export function AiTextField({ name, label, hint, draft, set, channelId, blocked }: DraftProps & { name: AiTextKey; label: string; hint: string; channelId: string; blocked: Blocked | null }) {
  const field: AssistField = `channel.${name}`
  return (
    <AiField label={label} hint={hint} field={field} channelId={channelId} value={draft[name]} onChange={(text) => set(name, text)} around={textsAround(draft, name)} blocked={blocked} testId={`settings-${name}-ai`}>
      {(id) => <textarea id={id} className="input short" value={draft[name]} onChange={(e) => set(name, e.target.value)} data-testid={`settings-${name}`} />}
    </AiField>
  )
}

/** What to look for on the channel. */
export function WatchFields({ channel, blocked, ...edit }: DraftProps & { channel: Channel; blocked: Blocked | null }) {
  return (
    <div className="wide form-pair">
      <AiTextField name="topics" label="Topics to watch" hint="One per line or separated by commas." channelId={channel.id} blocked={blocked} {...edit} />
      <AiTextField name="queries" label="Search queries" hint={queriesHint(channel)} channelId={channel.id} blocked={blocked} {...edit} />
    </div>
  )
}

export function LimitFields({ draft, set }: DraftProps) {
  return (
    <>
      <Field label="Messages per hour (at most)" hint="0 means none.">
        <input className="input" inputMode="numeric" value={draft.perHour} onChange={(e) => set('perHour', e.target.value)} data-testid="settings-per-hour" />
      </Field>
      <Field label="Messages per day (at most)">
        <input className="input" inputMode="numeric" value={draft.perDay} onChange={(e) => set('perDay', e.target.value)} data-testid="settings-per-day" />
      </Field>
    </>
  )
}

export function AutoReplyFields({ draft, set }: DraftProps) {
  return (
    <div className="wide">
      <span className="field-label">Replies that may go out automatically</span>
      <p className="muted small">Used only in automatic mode, and only for simple cases. Everything else still waits for you.</p>
      <label className="check">
        <input type="checkbox" checked={draft.thanks} onChange={(e) => set('thanks', e.target.checked)} data-testid="settings-auto-thanks" />
        Thank-you messages
      </label>
      <label className="check">
        <input type="checkbox" checked={draft.faq} onChange={(e) => set('faq', e.target.checked)} data-testid="settings-auto-faq" />
        Factual questions answered from approved facts
      </label>
    </div>
  )
}

/** What the owner is told about the channel: the daily summary with its time, and the notifications. */
export function NewsFields({ draft, set }: DraftProps) {
  return (
    <>
      <div>
        <label className="check">
          <input type="checkbox" checked={draft.digestOn} onChange={(e) => set('digestOn', e.target.checked)} data-testid="settings-digest-on" />
          Daily summary
        </label>
        <input className="input" type="time" value={draft.digestTime} disabled={!draft.digestOn} onChange={(e) => set('digestTime', e.target.value)} data-testid="settings-digest-time" />
      </div>
      <div>
        <label className="check">
          <input type="checkbox" checked={draft.notifications} onChange={(e) => set('notifications', e.target.checked)} data-testid="settings-notifications" />
          Notify me about this channel
        </label>
      </div>
    </>
  )
}
