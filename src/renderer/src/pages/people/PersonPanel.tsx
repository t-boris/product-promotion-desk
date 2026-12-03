import { useEffect, useRef, useState } from "react";
import {
  MAX_HANDLE,
  MAX_NOTE,
  MAX_OWED,
  MAX_SOURCE,
  MAX_TESTIMONIAL,
  MAX_WHERE,
  PERMISSIONS,
  PERMISSION_LABEL,
  emptyPerson,
  personChanged,
  type Person,
  type PersonFields,
  type PersonInteraction,
} from "../../../../shared/people";
import { call, useAction, useQuery } from "../../hooks";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  Hint,
  IconButton,
  Loading,
} from "../../ui";
import { AddressLink } from "../AddressLink";
import {
  HISTORY_STEP,
  dayText,
  fieldsOf,
  interactionSentence,
  mergeInteractions,
  platformText,
  savedFields,
  seenLine,
  showingLine,
  type Locale,
} from "./people-view";

type KnownPlatforms = readonly { platform: string; label: string }[];

/** What the application read of a person, the newest first: the day, what they did, their words, the channel, and the way to the page. */
function PersonHistory({
  interactions,
  total,
  busy,
  now,
  locale,
  onMore,
}: {
  interactions: readonly PersonInteraction[];
  total: number;
  busy: boolean;
  now: Date;
  locale: Locale;
  onMore: () => void;
}) {
  return (
    <section
      className="people-history"
      aria-label="What they did"
      data-testid="person-history"
    >
      <h3>What they did</h3>
      {interactions.length === 0 ? (
        <Hint>Nothing read from them yet.</Hint>
      ) : (
        <ol className="people-history-list">
          {interactions.map((one) => (
            <li key={one.id} data-testid={`interaction-${one.id}`}>
              <div className="people-history-head">
                <span className="muted small people-history-day">
                  {dayText(one.at, now, locale)}
                </span>
                <span>{interactionSentence(one)}</span>
              </div>
              {one.text.trim() !== "" && (
                <blockquote className="people-history-words" data-no-i18n>
                  {one.text}
                </blockquote>
              )}
              {(one.url !== "" ||
                (one.channelName !== "" && one.kind !== "follow")) && (
                <div className="people-history-foot muted small">
                  {one.channelName !== "" && one.kind !== "follow" && (
                    <span data-no-i18n>{one.channelName}</span>
                  )}
                  {one.url !== "" && (
                    <AddressLink
                      url={one.url}
                      channelId={one.channelId ?? undefined}
                      testId={`interaction-open-${one.id}`}
                    >
                      Open the page
                    </AddressLink>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {interactions.length < total && (
        <div className="show-more">
          <span className="muted small">
            {showingLine(interactions.length, total, locale)}
          </span>
          <Button
            variant="secondary"
            onClick={onMore}
            disabled={busy}
            data-testid="person-history-more"
          >
            Show more
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * The owner's own notes on a person: where they met, what was said, what is owed, their words about the product and the permission to quote them.
 * The name and the platform are fields for a person the owner types (a new one, or one added by hand); for a person the application met they are
 * the site's own and are not asked. Save is offered only when something differs from what is kept.
 */
function PersonForm({
  productId,
  person,
  start,
  onSaved,
  onGone,
}: {
  productId: string;
  person: Person | null;
  /** What a new person's form starts with (a comment in the Feed); nothing is kept until Add. */ start: Partial<PersonFields> | null;
  onSaved: (id: string) => void;
  onGone: () => void;
}) {
  const kept = person ? fieldsOf(person) : emptyPerson();
  const [form, setForm] = useState<PersonFields>(
    person ? kept : { ...kept, ...start },
  );
  const stamp = person?.updatedAt ?? "";
  useEffect(() => {
    if (person) setForm(fieldsOf(person));
    // The form follows the kept entry when it changes underneath (a save): only its stamp is watched, so what the application reads meanwhile
    // (a new comment, a follow) never takes away what is being typed.
  }, [stamp]);
  const [save, saving] = useAction(async (fields: PersonFields) => {
    const saved = await call("people.save", {
      productId,
      id: person?.id ?? null,
      ...savedFields(fields, person?.origin ?? null),
    });
    onSaved(saved.id);
  });
  const [remove, removing] = useAction(async () => {
    if (!person) return;
    await call("people.remove", { id: person.id });
    onGone();
  });
  const [confirming, setConfirming] = useState(false);
  const busy = saving.busy || removing.busy;
  const set = (patch: Partial<PersonFields>): void =>
    setForm((current) => ({ ...current, ...patch }));
  const changed = personChanged(form, kept);
  const met = person?.origin === "app";
  return (
    <div className="stack" data-testid="person-form">
      <Card title="My notes">
        {!met && (
          <div className="people-pair">
            <Field label="Who" hint="A name or a handle, as you know them.">
              <input
                className="input"
                value={form.handle}
                maxLength={MAX_HANDLE}
                onChange={(e) => set({ handle: e.target.value })}
                disabled={busy}
                autoFocus={!person}
                data-testid="person-handle"
              />
            </Field>
            <Field label="Platform (optional)">
              <input
                className="input"
                value={form.platform}
                maxLength={40}
                onChange={(e) => set({ platform: e.target.value })}
                disabled={busy}
                placeholder="Reddit, Instagram, a fair…"
                data-testid="person-platform"
              />
            </Field>
          </div>
        )}
        <Field label="Where you met (optional)">
          <input
            className="input"
            value={form.where}
            maxLength={MAX_WHERE}
            onChange={(e) => set({ where: e.target.value })}
            disabled={busy}
            placeholder="A community, a thread, an event"
            data-testid="person-where"
          />
        </Field>
        <Field label="What was said">
          <textarea
            className="input short"
            value={form.note}
            maxLength={MAX_NOTE}
            onChange={(e) => set({ note: e.target.value })}
            disabled={busy}
            data-testid="person-note"
          />
        </Field>
        <Field label="What I owe" hint="Empty when nothing is owed.">
          <input
            className="input"
            value={form.owed}
            maxLength={MAX_OWED}
            onChange={(e) => set({ owed: e.target.value })}
            disabled={busy}
            data-testid="person-owed"
          />
        </Field>
        {person && kept.owed !== "" && (
          <Button
            onClick={() => void save({ ...form, owed: "" })}
            disabled={busy}
            data-testid="person-owed-done"
          >
            Done, nothing owed
          </Button>
        )}
        <Hint>
          These are your own notes: the application gives none of them to the AI
          and posts none of them.
        </Hint>
      </Card>
      <Card title="Their words about the product">
        <Field
          label="Testimonial (optional)"
          hint="Their words, as they wrote them."
        >
          <textarea
            className="input short"
            value={form.testimonial}
            maxLength={MAX_TESTIMONIAL}
            onChange={(e) => set({ testimonial: e.target.value })}
            disabled={busy}
            data-testid="person-testimonial"
          />
        </Field>
        <Field label="Where they said it (address, optional)">
          <input
            className="input"
            value={form.testimonialSource}
            maxLength={MAX_SOURCE}
            onChange={(e) => set({ testimonialSource: e.target.value })}
            disabled={busy}
            placeholder="https://…"
            data-testid="person-source"
          />
        </Field>
        <div
          className="people-permission"
          role="radiogroup"
          aria-label="Permission to quote"
        >
          <span className="muted">Permission to quote:</span>
          {PERMISSIONS.map((id) => (
            <label key={id} className="people-radio">
              <input
                type="radio"
                name="person-permission"
                checked={form.permission === id}
                onChange={() => set({ permission: id })}
                disabled={busy || form.testimonial.trim() === ""}
                data-testid={`person-permission-${id}`}
              />{" "}
              {PERMISSION_LABEL[id]}
            </label>
          ))}
        </div>
        <Hint>
          Only words with “Given” are marked as usable. The application never
          quotes anybody by itself.
        </Hint>
      </Card>
      <div className="people-actions">
        <Button
          variant="primary"
          onClick={() => void save(form)}
          disabled={busy || form.handle.trim() === "" || !changed}
          data-testid="person-save"
        >
          {saving.busy ? "Saving…" : person ? "Save" : "Add"}
        </Button>
        {person &&
          (confirming ? (
            <>
              {met ? (
                <span data-testid="person-remove-says">
                  They will not be added again.
                </span>
              ) : (
                <span>Delete {person.handle} for good?</span>
              )}
              <Button
                onClick={() => void remove()}
                disabled={busy}
                data-testid="person-delete-yes"
              >
                {removing.busy
                  ? met
                    ? "Removing…"
                    : "Deleting…"
                  : met
                    ? "Yes, remove"
                    : "Yes, delete"}
              </Button>
              <Button variant="quiet" onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button
              onClick={() => setConfirming(true)}
              disabled={busy}
              data-testid="person-delete"
            >
              {met ? "Remove from the list" : "Delete"}
            </Button>
          ))}
      </div>
      <ErrorNote error={saving.error ?? removing.error} />
    </div>
  );
}

/**
 * A person, in a panel over the right side of the list: who they are, what the application read of them, and the owner's notes. It is not a dialog:
 * the list behind it stays in use. `person` is null for a new person, whose panel is the empty form.
 */
export function PersonPanel({
  productId,
  person,
  start,
  interactions,
  interactionsTotal,
  historyBusy,
  error = null,
  knownPlatforms,
  now,
  locale,
  onMoreHistory,
  onClose,
  onSaved,
  onGone,
}: {
  productId: string;
  person: Person | null;
  start: Partial<PersonFields> | null;
  interactions: readonly PersonInteraction[];
  interactionsTotal: number;
  historyBusy: boolean;
  /** Why the person or more of the history could not be read. */
  error?: string | null;
  knownPlatforms: KnownPlatforms;
  now: Date;
  locale: Locale;
  onMoreHistory: () => void;
  onClose: () => void;
  onSaved: (id: string) => void;
  onGone: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  const id = person?.id ?? null;
  // The focus goes into the panel when a person opens (a new person's first field takes it by itself).
  useEffect(() => {
    if (id !== null)
      panel.current?.querySelector<HTMLElement>("[data-panel-close]")?.focus();
  }, [id]);
  return (
    <aside
      className="people-panel"
      aria-label="Person"
      ref={panel}
      data-testid="person-panel"
    >
      <header className="people-panel-head">
        <div className="people-panel-title">
          <h2>
            {person ? (
              <span data-no-i18n>{person.handle}</span>
            ) : (
              "A new person"
            )}
          </h2>
          {person && (
            <p className="muted people-panel-meta" data-testid="person-meta">
              {person.platform !== "" && (
                <span
                  data-no-i18n={
                    knownPlatforms.some((p) => p.platform === person.platform)
                      ? undefined
                      : true
                  }
                >
                  {platformText(person.platform, knownPlatforms)}
                </span>
              )}
              <span>{seenLine(person, now, locale)}</span>
              {person.profileUrl !== "" && (
                <AddressLink url={person.profileUrl} testId="person-profile">
                  Open profile
                </AddressLink>
              )}
            </p>
          )}
        </div>
        <IconButton
          icon="xmark"
          label="Close"
          onClick={onClose}
          data-panel-close
          data-testid="person-close"
        />
      </header>
      <div className="people-panel-body">
        <ErrorNote error={error} />
        {/* A person typed by hand and never met has no history to show. */}
        {person &&
          (person.origin === "app" ||
            person.times > 0 ||
            interactions.length > 0) && (
            <PersonHistory
              interactions={interactions}
              total={interactionsTotal}
              busy={historyBusy}
              now={now}
              locale={locale}
              onMore={onMoreHistory}
            />
          )}
        <PersonForm
          key={id ?? "new"}
          productId={productId}
          person={person}
          start={start}
          onSaved={onSaved}
          onGone={onGone}
        />
      </div>
    </aside>
  );
}

/**
 * The panel of a kept person: asks the core for the person and the newest of what they did, follows the changes, and reads further back on
 * "Show more". `seed` is the row the owner pressed: the panel opens with it at once, before the answer comes.
 */
export function PersonPanelOf({
  productId,
  id,
  seed,
  knownPlatforms,
  locale,
  onClose,
  onSaved,
  onGone,
}: {
  productId: string;
  id: string;
  seed: Person | null;
  knownPlatforms: KnownPlatforms;
  locale: Locale;
  onClose: () => void;
  onSaved: (id: string) => void;
  onGone: () => void;
}) {
  const detail = useQuery("people.get", { id }, ["people"]);
  const [seen, setSeen] = useState<PersonInteraction[]>([]);
  const newest = detail.data?.interactions;
  useEffect(() => {
    if (newest) setSeen((current) => mergeInteractions(current, newest));
  }, [newest]);
  const [more, loadingMore] = useAction(async () => {
    const further = await call("people.interactions", {
      id,
      offset: seen.length,
      limit: HISTORY_STEP,
    });
    setSeen((current) => mergeInteractions(current, further.interactions));
  });
  const person = detail.data?.person ?? seed;
  if (!person) {
    return (
      <aside
        className="people-panel"
        aria-label="Person"
        data-testid="person-panel"
      >
        <header className="people-panel-head">
          <div className="people-panel-title">
            {detail.error ? (
              <ErrorNote error={detail.error} />
            ) : (
              <Loading what="Loading the person" />
            )}
          </div>
          <IconButton
            icon="xmark"
            label="Close"
            onClick={onClose}
            data-panel-close
            data-testid="person-close"
          />
        </header>
      </aside>
    );
  }
  return (
    <PersonPanel
      productId={productId}
      person={person}
      start={null}
      interactions={seen}
      interactionsTotal={detail.data?.interactionsTotal ?? seen.length}
      historyBusy={loadingMore.busy}
      error={detail.error ?? loadingMore.error}
      knownPlatforms={knownPlatforms}
      now={new Date()}
      locale={locale}
      onMoreHistory={() => void more()}
      onClose={onClose}
      onSaved={onSaved}
      onGone={onGone}
    />
  );
}
