import { useId } from 'react'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { Own } from './parts'
import { chosenService, keyWorks, languageName } from './reel-view'
import { useVoiceSample } from './voice-sample'

export const SETTINGS_HREF = '#/settings'

/** The language of the words and the voice that says them, as the chosen voice service offers them. */
export function VoiceFields({ disabled = false }: { disabled?: boolean }) {
  const { reel, services, act, busy } = useDesk()
  const id = useId()
  const sample = useVoiceSample()
  const service = chosenService(services, 'voice')
  if (!services) return null
  if (!service) {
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
  const languages = service.languages.includes(reel.language) ? service.languages : [reel.language, ...service.languages]
  const off = disabled || busy
  return (
    <>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-language`}>
          Language of the voice-over
        </label>
        <select className="input" id={`${id}-language`} value={reel.language} disabled={off} onChange={(event) => void act(() => call('reels.update', { id: reel.id, language: event.target.value }))} data-testid="reel-language">
          {languages.map((code) => (
            <option key={code} value={code} translate="no">
              {languageName(code)}
            </option>
          ))}
        </select>
        <span className="hint">The words of the script and the subtitles are written in this language.</span>
      </div>
      <div className="field">
        <label className="field-label" htmlFor={`${id}-voice`}>
          Voice
        </label>
        <div className="reel-key-row">
          <select className="input" id={`${id}-voice`} value={reel.voice ?? ''} disabled={off} onChange={(event) => void act(() => call('reels.update', { id: reel.id, voice: event.target.value }))} data-testid="reel-voice">
            {reel.voice === null && <option value="">Choose a voice</option>}
            {service.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>{`${voice.name} · ${voice.gender}, ${voice.tone.toLowerCase()}`}</option>
            ))}
          </select>
          <Button icon={sample.at === 'playing' ? 'pause' : 'play'} disabled={reel.voice === null || sample.at === 'loading' || !keyWorks(service)} onClick={() => (sample.at === 'playing' ? sample.stop() : reel.voice && sample.play(reel.voice, reel.language))} data-testid="reel-sample">
            {sample.at === 'playing' ? 'Stop' : 'Sample'}
          </Button>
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
    </>
  )
}
