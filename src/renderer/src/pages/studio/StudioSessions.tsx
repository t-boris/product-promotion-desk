import { useId } from 'react'
import { MAX_SESSION_TOPIC, type StudioSessionListItem } from '../../../../shared/studio'
import { Button, ErrorNote } from '../../ui'
import { sessionLine, sessionsLine } from './workbench-view'

/**
 * The way into the workbench without an idea: a topic typed here starts a session on it, and the recent sessions are listed under the field so
 * that the owner returns to one. Nothing is asked of the AI here; the session opens empty.
 */
export function StudioSessions({
  sessions,
  open,
  topic,
  busy,
  error,
  hrefOf,
  onToggle,
  onTopic,
  onStart
}: {
  sessions: readonly StudioSessionListItem[]
  open: boolean
  topic: string
  busy: boolean
  error: string | null
  /** Where a session's workbench is. */
  hrefOf: (session: StudioSessionListItem) => string
  onToggle: () => void
  onTopic: (text: string) => void
  onStart: () => void
}) {
  const id = useId()
  const can = topic.trim() !== '' && !busy
  return (
    <section className="studio-sessions" data-testid="studio-sessions">
      <button type="button" className="studio-sources-line" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle} data-testid="studio-sessions-toggle">
        {sessionsLine(sessions.length)}
      </button>
      {open && (
        <div id={`${id}-body`} className="studio-sessions-body">
          <div className="studio-ask-row">
            <input
              className="input studio-ask-wish"
              value={topic}
              maxLength={MAX_SESSION_TOPIC}
              onChange={(e) => onTopic(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && can) onStart()
              }}
              disabled={busy}
              placeholder="A topic to develop with the AI, without an idea"
              aria-label="A topic to develop"
              data-testid="studio-topic"
            />
            <Button variant="secondary" onClick={onStart} disabled={!can} data-testid="studio-topic-start">
              Develop the topic
            </Button>
          </div>
          <ErrorNote error={error} />
          {sessions.length > 0 && (
            <ul className="studio-session-list" aria-label="Recent sessions">
              {sessions.map((session) => (
                <li key={session.id} className="studio-session" data-testid={`studio-session-${session.id}`}>
                  <a href={hrefOf(session)} data-no-i18n>
                    {session.title}
                  </a>
                  <span className="muted small">{sessionLine(session)}</span>
                  {session.chosen && (
                    <span className="muted small">
                      <span>Chosen:</span> <span data-no-i18n>{session.chosen}</span>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
