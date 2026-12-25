import type { AppInfo } from '../../../shared/types'
import { useQuery } from '../hooks'
import { Card, Hint, Page, Switch } from '../ui'
import { AppearanceCard } from './AppearanceCard'
import { CloudCard } from './cloud/CloudCard'
import { LanguageCard } from './LanguageCard'
import { MailboxesCard } from './channels/MailboxesCard'
import { EnginesCard } from './EnginesCard'
import { FilePlaceCard } from './FilePlaceCard'
import { LessonsCard } from './LessonsCard'
import { LocationCard } from './LocationCard'
import { PublishingCard } from './PublishingCard'
import { ReelServicesCard } from './ReelServicesCard'
import { useSettingsSaving, type SettingsSaving } from './settings-saving'
import { SpeechCard } from './SpeechCard'
import { WebAccessCard } from './WebAccessCard'
import './settings.css'

export function SettingsPage() {
  const engines = useQuery('engines.list', undefined, ['settings'])
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const info = useQuery('app.info', undefined, ['settings'])
  // The base mailbox of the account library (DEC-037, phase C5): the Accounts screen lists logins only, the address they are made from is a setting.
  const mailboxes = useQuery('mailboxes.list', undefined, ['accounts'])
  const filePlace = useQuery('filePlace.get', undefined, ['settings'])
  // The cloud copy (one copy of the work in the cloud, one active computer): followed through its own events, a save's progress included.
  const cloud = useQuery('cloud.state', undefined, ['cloud'])
  const saving = useSettingsSaving(settings.data)

  return (
    <Page title="Settings" subtitle="AI engine, video generation, voice-over, language, notifications, appearance, publishing, base mailbox, local web access and version">
      <EnginesCard engines={engines} current={settings.data} />

      <LessonsCard />

      <NotificationsCard saving={saving} />

      <LanguageCard />

      <AppearanceCard />

      <PublishingCard saving={saving} />

      <LocationCard />

      <ReelServicesCard role="video" />

      <ReelServicesCard role="voice" />

      <SpeechCard />

      <MailboxesCard mailboxes={mailboxes.data ?? []} />

      <FilePlaceCard state={filePlace.data} />

      <CloudCard view={cloud.data} />

      <WebAccessCard saving={saving} info={info.data} />

      <AboutCard info={info.data} />
    </Page>
  )
}

function NotificationsCard({ saving: { current, update, waiting } }: { saving: SettingsSaving }) {
  return (
    <Card title="Notifications">
      <div className="group-row">
        <Switch
          checked={current?.notifications ?? true}
          disabled={waiting}
          onChange={(next) => void update({ notifications: next })}
          label="Show macOS notifications for items that need you"
          testId="notifications-switch"
        />
        <Hint>This includes the results of searches and the new proposals of the assistant. While notifications are off, only the dot on the “Assistant” button tells about something new.</Hint>
      </div>
    </Card>
  )
}

function AboutCard({ info }: { info: AppInfo | undefined }) {
  return (
    <Card title="About">
      <dl className="rows about" id="about">
        <div className="group-row">
          <dt>Version</dt>
          <dd data-testid="app-version">{info?.version ?? '…'}</dd>
        </div>
        <div className="group-row">
          <dt>Platform</dt>
          <dd>{info?.platform ?? '…'}</dd>
        </div>
        <div className="group-row">
          <dt>Data folder</dt>
          <dd>
            <code>{info?.dataDir ?? '…'}</code>
          </dd>
        </div>
      </dl>
    </Card>
  )
}
