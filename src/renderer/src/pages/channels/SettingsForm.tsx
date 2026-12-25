import type { Channel } from '../../../../shared/types'
import { useAssistBlock } from '../../assist/useAssistBlock'
import { Button, Card, ErrorNote, Field } from '../../ui'
import { isWatchable } from '../feed/watching-line'
import { AiTextField, AutoReplyFields, LimitFields, LocationField, NewsFields, ScheduleFields, WatchFields, useFallbackPlace } from './SettingsFields'
import { useSettingsDraft } from './useSettingsDraft'

/**
 * Language, style, topics, queries, how often to check and how far back the first look goes (a preset or a number of minutes; DEC-040), limits, automatic
 * categories (a channel the app does not read has no interval, first look, topics, queries or automatic replies; one the AI watches in the browser has all but the
 * automatic replies, which need a connector, DEC-042), daily summary and notifications. "Save settings" is the filled
 * button only while the form has unsaved changes (then the setup stage's own button steps back to a bezel, see `useOpenForm`). The AI can
 * write or improve the style, the topics and the queries; numbers and switches that decide what goes out stay the owner's choice.
 */
export function SettingsForm({ channel }: { channel: Channel }) {
  const form = useSettingsDraft(channel)
  const { blocked } = useAssistBlock({ productId: channel.productId })
  // The channel's own place of posts, only where the application puts one on a post; empty: the product's, else the one of Settings.
  const fallbackPlace = useFallbackPlace(channel)
  // What only matters when the app looks at the channel (how often, how far back the first look goes, what to watch) is left out of a channel it neither reads nor watches in the
  // browser (DEC-034, DEC-042), and which replies may go out by themselves is left out of every channel without a connector; the values stay in the draft, so saving never drops them.
  const reads = channel.reads
  const watched = isWatchable(channel)
  const edit = { draft: form.draft, set: form.set }

  return (
    <Card title="Channel settings">
      <div className="form-row">
        <Field label="Languages" hint="Language codes, separated by commas, e.g. en, es.">
          <input className="input" value={form.draft.languages} onChange={(e) => form.set('languages', e.target.value)} data-testid="settings-languages" />
        </Field>
        {watched && (
          <ScheduleFields {...edit} customInterval={form.customInterval} onPickInterval={form.pickInterval} storedLookBack={form.initial.lookBackDays} lookedBackAt={channel.lookedBackAt} />
        )}
        {fallbackPlace && <LocationField {...edit} fallback={fallbackPlace} />}
        <div className="wide">
          <AiTextField name="style" label={reads ? 'Style of replies' : 'Style of posts'} hint="How the product should sound here, e.g. warm, short, no hype." channelId={channel.id} blocked={blocked} {...edit} />
        </div>
        {watched && <WatchFields {...edit} channel={channel} blocked={blocked} />}
        <LimitFields {...edit} />
        {reads && <AutoReplyFields {...edit} />}
        <NewsFields {...edit} />
      </div>
      <ErrorNote error={form.error} />
      <div className="row">
        <Button variant={form.saveVariant} onClick={() => void form.submit()} disabled={!form.dirty || form.saving} data-testid="settings-save">
          {form.saving ? 'Saving…' : 'Save settings'}
        </Button>
        {form.dirty && (
          <Button onClick={form.discard} data-testid="settings-reset">
            Discard changes
          </Button>
        )}
      </div>
    </Card>
  )
}
