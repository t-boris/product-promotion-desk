import type {
  AudienceChannelState,
  AudienceReadStarted,
} from "../../../../shared/people";
import { Button, ErrorNote } from "../../ui";
import {
  audienceSummary,
  audienceWay,
  followersLine,
  isReading,
  likesLine,
  type Locale,
} from "./people-view";

/**
 * Followers and likes, as one quiet line under the filters: for how many channels they were read and when last, and the owner's press to read them
 * now. Opened, it says for each channel where its followers and likes come from and how the last reading went. Nothing is drawn while the core
 * names no channel.
 */
export function AudienceStrip({
  states,
  open,
  busy,
  error,
  started,
  now,
  locale,
  onToggle,
  onRead,
}: {
  states: readonly AudienceChannelState[];
  open: boolean;
  /** The owner's press is on its way to the core. */
  busy: boolean;
  error: string | null;
  /** What the last press started: the channels left out are said with the reason. */
  started: AudienceReadStarted | null;
  now: Date;
  locale: Locale;
  onToggle: () => void;
  onRead: () => void;
}) {
  if (states.length === 0) return null;
  const reading = isReading(states);
  return (
    <div className="people-audience" data-testid="people-audience">
      <div className="people-audience-line">
        <button
          type="button"
          className="people-audience-toggle"
          aria-expanded={open}
          aria-controls={open ? "people-audience-channels" : undefined}
          onClick={onToggle}
          data-testid="people-audience-toggle"
        >
          <span
            className={`people-audience-chevron${open ? " open" : ""}`}
            aria-hidden="true"
          >
            ›
          </span>
          {reading && (
            <span
              className="ai-ring"
              aria-hidden="true"
              data-testid="people-audience-spinner"
            />
          )}
          <span>{audienceSummary(states, now, locale)}</span>
        </button>
        <Button
          onClick={onRead}
          disabled={busy || reading}
          data-testid="people-audience-read"
        >
          Read now
        </Button>
      </div>
      {started && started.skipped.length > 0 && (
        <div
          className="note warn"
          role="status"
          data-testid="people-audience-skipped"
        >
          <div>Some channels were not read:</div>
          <ul className="people-audience-skipped">
            {started.skipped.map((skip) => (
              <li key={skip.channelName}>
                <strong data-no-i18n>{skip.channelName}</strong>
                <span>: </span>
                <span>{skip.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ErrorNote error={error} />
      {open && (
        <ul
          className="people-audience-channels"
          id="people-audience-channels"
          data-testid="people-audience-channels"
        >
          {states.map((state) => {
            const way = audienceWay(state);
            return (
              <li
                key={state.channelId}
                data-testid={`people-audience-${state.channelId}`}
              >
                <strong className="people-audience-name" data-no-i18n>
                  {state.channelName}
                </strong>
                <span
                  className={way.problem ? "people-audience-problem" : "muted"}
                >
                  {way.text}
                </span>
                <span className="muted">
                  {followersLine(state, now, locale)}
                </span>
                <span className="muted">{likesLine(state, now, locale)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
