import { useEffect, useState } from 'react'
import type { ApiArgs } from '../../../shared/api'
import type { AppInfo } from '../../../shared/types'
import { parseWebPort, usablePort } from '../../../shared/web-port'
import { call, useAction } from '../hooks'
import { Card, ErrorNote, Hint, More, Switch } from '../ui'
import type { SettingsSaving } from './settings-saving'

/** The interface in a browser tab on this Mac: the switch, the port it is served on, and the link once it is on. */
export function WebAccessCard({ saving, info }: { saving: SettingsSaving; info: AppInfo | undefined }) {
  const { current, update, updating, waiting } = saving
  const webEnabled = current?.webMode.enabled ?? false
  const port = usePortField(webEnabled, usablePort(current?.webMode.port))
  /** The switch never turns access on with a port that cannot work, and turns it off whatever the field says. */
  const toggleWeb = (next: boolean): void => {
    const checked = port.checked()
    if (next && checked === null) return
    void update({ webMode: { enabled: next, port: checked ?? port.inUse } })
  }
  return (
    <Card title="Local web access">
      <Hint>Serves this interface on 127.0.0.1 so it can be opened in a browser tab on this Mac, for example to check the app.</Hint>
      <More label="How it is protected">
        <Hint>It needs the secret link below, is reachable only from this computer, and cannot send anything without the same approvals the app always requires. Off by default.</Hint>
      </More>
      <ErrorNote error={updating.error ?? port.updating.error} />
      <div className="rows">
        <div className="group-row">
          <Switch checked={webEnabled} disabled={waiting} onChange={toggleWeb} label="Enable local web access" testId="web-switch" />
        </div>
        <PortField port={port} disabled={!current} />
        {info?.webMode.enabled && info.webMode.url && (
          <p className="web-link">
            Open this link on this Mac: <code data-testid="web-url">{info.webMode.url}</code>
          </p>
        )}
      </div>
    </Card>
  )
}

interface PortEdit {
  inUse: number
  /** What the field shows: what the owner typed and has not applied yet, else the port in use. */
  shown: string
  /** Why the typed port was refused. */
  error: string | null
  updating: { busy: boolean; error: string | null }
  type: (text: string) => void
  /** The port to use now: the typed one when it is valid, else null with the reason beside the field. */
  checked: () => number | null
  /** A valid port applies when the field loses focus or on Enter; an invalid one stays in the field with its reason and nothing is sent. */
  apply: () => Promise<void>
}

function usePortField(webEnabled: boolean, inUse: number): PortEdit {
  // The port field: what the owner typed and has not applied yet (null shows the port in use), and why it was refused.
  const [draft, setDraft] = useState<string | null>(null)
  const [portError, setPortError] = useState<string | null>(null)
  // A port edit has its own action, so applying it when the field loses focus does not disable the switch under the next click.
  const [updatePort, updatingPort] = useAction((patch: ApiArgs<'app.settings.update'>) => call('app.settings.update', patch))
  // The field shows the port in use as soon as it changes, applied here or elsewhere, so it never shows another one.
  useEffect(() => {
    setDraft(null)
    setPortError(null)
  }, [inUse])

  const checked = (): number | null => {
    if (draft === null) return inUse
    const parsed = parseWebPort(draft)
    setPortError(parsed.ok ? null : parsed.message)
    return parsed.ok ? parsed.port : null
  }
  const apply = async (): Promise<void> => {
    const port = checked()
    if (port === null) return
    const saved = port === inUse ? undefined : await updatePort({ webMode: { enabled: webEnabled, port } })
    // Nothing to change, or the change was refused (the reason is above): the field shows the port in use again.
    if (!saved) setDraft(null)
  }
  const type = (text: string): void => {
    setDraft(text)
    setPortError(null)
  }
  return { inUse, shown: draft ?? String(inUse), error: portError, updating: updatingPort, type, checked, apply }
}

function PortField({ port, disabled }: { port: PortEdit; disabled: boolean }) {
  return (
    <label className="group-row">
      <span className="port-label">
        <span className="field-label">Port</span>
        {port.error && (
          <span className="hint bad" id="web-port-error" role="alert" data-testid="web-port-error">
            {port.error}
          </span>
        )}
      </span>
      <input
        className="input port-input"
        value={port.shown}
        onChange={(e) => port.type(e.target.value)}
        onBlur={() => void port.apply()}
        onKeyDown={(e) => {
          // Enter applies and stays in the field, so a refused port is fixed where it is and the cursor is not thrown to the page; a held key sends one update.
          if (e.key === 'Enter' && !port.updating.busy) void port.apply()
        }}
        inputMode="numeric"
        disabled={disabled}
        aria-invalid={port.error !== null}
        aria-describedby={port.error ? 'web-port-error' : undefined}
        data-testid="web-port"
      />
    </label>
  )
}
