import { DEFAULT_SCHEDULE_GRACE_HOURS, graceChoices } from '../../../shared/schedule'
import { Card, ErrorNote, Field, Hint, More, Switch } from '../ui'
import type { SettingsSaving } from './settings-saving'

/** How posts go out: whether the AI publishes in the browser, and what the application does so that a scheduled item goes out on time. */
export function PublishingCard({ saving }: { saving: SettingsSaving }) {
  return (
    <Card title="Publishing">
      <Hint>
        Posts go out through each platform's connector. A channel the app does not read (Instagram, Facebook, Threads) has no connector: the AI always publishes there, in the account's own browser, on your press of Send or at the time you set,
        and needs Claude Code as the engine. The switch below is for the other channels, where a connector cannot carry a post (several pictures, or pictures with words on Reddit).
      </Hint>
      <ErrorNote error={saving.updating.error} />
      <AiPublishing saving={saving} />
      <ScheduleSwitches saving={saving} />
      <LatenessField saving={saving} />
    </Card>
  )
}

function AiPublishing({ saving: { current, update, waiting } }: { saving: SettingsSaving }) {
  const publishWithAi = current?.publishWith === 'ai_browser'
  return (
    <>
      <div className="group-row">
        <Switch
          checked={publishWithAi}
          disabled={waiting}
          onChange={(next) => void update({ publishWith: next ? 'ai_browser' : 'connector' })}
          label="Let the AI publish in the account's browser"
          testId="publish-with-switch"
        />
      </div>
      <More label="What the AI may and may not do">
        <Hint>
          It types only the post you approved, puts in only the pictures you approved, and presses only the button that publishes, and only when you press Send; you watch it in the account's browser window and can stop it.
          A post or a reply you gave a time goes out the same way when its time comes, with nobody pressing; a reply approved by an automatic rule never uses it. Either engine may do it. Claude Code is held to the application's browser tools alone; Codex cannot be held that way, so while it works it could also run commands and read files on this Mac. Choose Claude Code if that matters to you.
        </Hint>
      </More>
      {publishWithAi && !current?.engineId && <div className="hint warn">No AI engine is selected, so the AI cannot publish yet: select Claude Code or Codex above, or a send will stop and tell you.</div>}
    </>
  )
}

/** What lets a scheduled item go out by itself: the application running, and the Mac awake. */
function ScheduleSwitches({ saving: { current, update, waiting } }: { saving: SettingsSaving }) {
  return (
    <div className="rows">
      <div className="group-row">
        <Switch
          checked={current?.startAtLogin ?? false}
          disabled={waiting}
          onChange={(next) => void update({ startAtLogin: next })}
          label="Start at login"
          note="The application starts in the menu bar when you log in to this Mac, with no window, so scheduled items go out without you opening it."
          testId="start-at-login-switch"
        />
      </div>
      <div className="group-row">
        <Switch
          checked={current?.keepAwake ?? true}
          disabled={waiting}
          onChange={(next) => void update({ keepAwake: next })}
          label="Keep the Mac awake for scheduled items"
          note="On mains power from 12 hours before an approved item's time, on battery from 15 minutes before, and while something is being sent. A Mac that already sleeps is not woken, and a closed lid still puts a laptop to sleep."
          testId="keep-awake-switch"
        />
      </div>
    </div>
  )
}

function LatenessField({ saving: { current, update, waiting } }: { saving: SettingsSaving }) {
  const hours = current?.scheduleGraceHours ?? DEFAULT_SCHEDULE_GRACE_HOURS
  return (
    <Field label="A scheduled item may be late by" hint="Nothing is sent while the app is closed or the Mac sleeps. An item whose time passed by less than this goes out as soon as the app runs again; a later one comes back to you for review.">
      <select
        className="input"
        value={hours}
        disabled={waiting}
        onChange={(e) => void update({ scheduleGraceHours: Number(e.target.value) })}
        data-testid="schedule-grace"
      >
        {graceChoices(hours).map((choice) => (
          <option key={choice.hours} value={choice.hours}>
            {choice.label}
          </option>
        ))}
      </select>
    </Field>
  )
}
