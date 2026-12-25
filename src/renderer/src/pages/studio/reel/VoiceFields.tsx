import { useId } from 'react'
import type { ReelServiceView } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { Own } from './parts'
import { chosenService, keyWorks, languageName } from './reel-view'
import { useVoiceSample } from './voice-sample'

export const SETTINGS_HREF = '#/settings'

type VoiceSample = ReturnType<typeof useVoiceSample>

/** The fields of one `VoiceFields`: their identifiers begin with the same `id`. */
interface FieldProps {
  id: string
  service: ReelServiceView
  disabled: boolean
}

/** Without a voice service there is nothing to choose from: what waits for it, and where it is chosen. */
function NoVoiceService({ id }: { id: string }) {
  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-none`}>
          Language and voice of the voice-over
        </label>
        <select className="input" id={`${id}-none`} disabled>
          <option>No voice service chosen</option>
        </select>
        <span className="hint warn">Languages and voices appear once you choose a voice service. The script and the visuals can be prepared now, but no video is made without a voice-over.</span>
      </div>
      <div className="row">
        <a className="btn" href={SETTINGS_HREF} data-testid="reel-voice-choose">
          Choose a voice service
        </a>
      </div>
    </>
  )
}

function LanguageField({ id, service, disabled }: FieldProps) {
  const { reel, act } = useDesk()
  const languages = service.languages.includes(reel.language) ? service.languages : [reel.language, ...service.languages]
  return (
    <div className="field">
      <label className="field-label" htmlFor={`${id}-language`}>
        Language of the voice-over
      </label>
      <select className="input" id={`${id}-language`} value={reel.language} disabled={disabled} onChange={(event) => void act(() => call('reels.update', { id: reel.id, language: event.target.value }))} data-testid="reel-language">
        {languages.map((code) => (
          <option key={code} value={code} translate="no">
            {languageName(code)}
          </option>
        ))}
      </select>
      <span className="hint">The words of the script and the subtitles are written in this language.</span>
    </div>
  )
}

function VoiceField({ id, service, disabled, sample }: FieldProps & { sample: VoiceSample }) {
  const { reel, act } = useDesk()
  return (
    <div className="field">
      <label className="field-label" htmlFor={`${id}-voice`}>
        Voice
      </label>
      <div className="reel-key-row">
        <select className="input" id={`${id}-voice`} value={reel.voice ?? ''} disabled={disabled} onChange={(event) => void act(() => call('reels.update', { id: reel.id, voice: event.target.value }))} data-testid="reel-voice">
          {reel.voice === null && <option value="">Choose a voice</option>}
          {service.voices.map((voice) => (
            <option key={voice.id} value={voice.id}>{`${voice.name} · ${voice.gender}, ${voice.tone.toLowerCase()}`}</option>
          ))}
        </select>
        <SampleButton service={service} sample={sample} />
      </div>
      {sample.error && (
        <span className="hint bad" role="alert">
          {sample.error}
        </span>
      )}
      <span className="hint">
        <span>Languages and voices:</span> <Own>{service.label}</Own>. <a href={SETTINGS_HREF}>Change the service</a>
      </span>
    </div>
  )
}

/** Plays the chosen voice, or stops it. */
function SampleButton({ service, sample }: { service: ReelServiceView; sample: VoiceSample }) {
  const { voice, language } = useDesk().reel
  const playing = sample.at === 'playing'
  const press = (): void => {
    if (playing) sample.stop()
    else if (voice) sample.play(voice, language)
  }
  return (
    <Button icon={playing ? 'pause' : 'play'} disabled={voice === null || sample.at === 'loading' || !keyWorks(service)} onClick={press} data-testid="reel-sample">
      {playing ? 'Stop' : 'Sample'}
    </Button>
  )
}

/** The language of the words and the voice that says them, as the chosen voice service offers them. */
export function VoiceFields({ disabled = false }: { disabled?: boolean }) {
  const { services, busy } = useDesk()
  const id = useId()
  const sample = useVoiceSample()
  const service = chosenService(services, 'voice')
  if (!services) return null
  if (!service) return <NoVoiceService id={id} />
  const off = disabled || busy
  return (
    <>
      <LanguageField id={id} service={service} disabled={off} />
      <VoiceField id={id} service={service} disabled={off} sample={sample} />
    </>
  )
}
