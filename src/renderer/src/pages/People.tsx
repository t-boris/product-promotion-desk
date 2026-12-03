import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import type { AudienceReadStarted, PeopleSort } from "../../../shared/people";
import type { Product } from "../../../shared/types";
import { call, useAction, useQuery } from "../hooks";
import { getLocaleTag, useLanguage } from "../i18n";
import { peoplePrefillOf } from "../route";
import { Button, ErrorNote } from "../ui";
import { ProductScreen } from "./ProductScreen";
import { AudienceStrip } from "./people/AudienceStrip";
import { PeopleControls } from "./people/PeopleControls";
import { PeopleList } from "./people/PeopleTable";
import { PersonPanel, PersonPanelOf } from "./people/PersonPanel";
import {
  NO_FILTERS,
  SEARCH_DELAY_MS,
  clearedFilters,
  isNarrowed,
  isReading,
  peopleCountLine,
  type PeopleFilters,
} from "./people/people-view";
import { usePeoplePages } from "./people/usePeoplePages";
import "./people.css";

/**
 * The people of the current product: everybody who commented, answered the owner, named the owner, follows or liked (the application adds them by
 * itself), and those the owner typed in. The list is long, so it is a table the core searches, narrows and sorts, a page at a time; a person opens in
 * a panel over its right side, with what they did and the owner's own notes. The notes are kept on this computer, never given to the AI, never posted.
 */
export function PeoplePage() {
  return (
    <ProductScreen
      title="People"
      subtitle="Who you met, what was said, what you owe"
      fill
      nextStage={false}
    >
      {(product) => <PeopleBody product={product} />}
    </ProductScreen>
  );
}

/** A value that follows another a moment late: the search box asks the core once the typing pauses. */
function useLate<T>(value: T, delay: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return late;
}

function PeopleBody({ product }: { product: Product }) {
  useLanguage();
  const locale = getLocaleTag();
  const [search, setSearch] = useState("");
  const [chosen, setChosen] =
    useState<Omit<PeopleFilters, "search">>(NO_FILTERS);
  const lateSearch = useLate(search, SEARCH_DELAY_MS);
  const filters: PeopleFilters = { ...chosen, search: lateSearch };
  const pages = usePeoplePages(product.id, filters);
  const { list } = pages;
  const channels = useQuery("channels.list", { productId: product.id }, [
    "channels",
    "products",
  ]);
  const platforms = useQuery("platforms.list", undefined, []);
  const knownPlatforms = platforms.data ?? [];

  // The person whose panel is open: an id, 'new' for the empty form, null for none.
  const [prefill] = useState(() => peoplePrefillOf(window.location.hash));
  const [open, setOpen] = useState<string | null>(prefill ? "new" : null);
  const close = useCallback(() => {
    setOpen((was) => {
      // The focus returns to where the panel was opened from: the person's row, or the button that adds one.
      const back =
        was === null || was === "new"
          ? '[data-testid="people-add"]'
          : `[data-person-row="${CSS.escape(was)}"]`;
      requestAnimationFrame(() =>
        (
          document.querySelector<HTMLElement>(back) ??
          document.querySelector<HTMLElement>('[data-testid="people-add"]')
        )?.focus(),
      );
      return null;
    });
  }, []);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape" && open !== null) {
      event.stopPropagation();
      close();
    }
  };

  const audience = useQuery("people.audienceState", { productId: product.id }, [
    "people",
    "channels",
  ]);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [started, setStarted] = useState<AudienceReadStarted | null>(null);
  const [read, reading] = useAction(async () => {
    setStarted(await call("people.readAudience", { productId: product.id }));
    audience.reload();
  });
  const states = audience.data ?? [];
  // While a reading runs, "how long ago" would stand still: the strip is asked again from time to time until the reading ends.
  const running = isReading(states);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(audience.reload, 5000);
    return () => clearInterval(timer);
  }, [running, audience.reload]);

  const setSort = (sort: PeopleSort): void =>
    setChosen((current) => ({ ...current, sort }));
  const clear = (): void => {
    setSearch("");
    setChosen((current) => clearedFilters({ ...current, search: "" }));
  };
  const now = new Date();
  const narrowed = isNarrowed(filters) || search.trim() !== "";
  return (
    <div
      className={`people${open !== null ? " with-panel" : ""}`}
      onKeyDown={onKeyDown}
      data-testid="people"
    >
      <div className="people-top">
        <span
          className="muted people-count"
          aria-live="polite"
          data-testid="people-count"
        >
          {pages.first ? "" : peopleCountLine(list.total, locale)}
        </span>
        <Button
          variant="primary"
          onClick={() => setOpen("new")}
          data-testid="people-add"
        >
          Add a person
        </Button>
      </div>
      <PeopleControls
        filters={filters}
        search={search}
        counts={list.counts}
        platforms={list.platforms}
        knownPlatforms={knownPlatforms}
        channels={channels.data ?? []}
        onSearch={setSearch}
        onChange={({ search: _typed, ...next }) => setChosen(next)}
      />
      <AudienceStrip
        states={states}
        open={audienceOpen}
        busy={reading.busy}
        error={reading.error}
        started={started}
        now={now}
        locale={locale}
        onToggle={() => setAudienceOpen((was) => !was)}
        onRead={() => void read()}
      />
      <ErrorNote error={pages.error} />
      {/* The list and, over its right side, the open person: the controls above stay in reach while a panel is open. */}
      <div className="people-main">
        <PeopleList
          first={pages.first}
          failed={pages.error !== null}
          people={list.people}
          total={list.total}
          narrowed={narrowed}
          sort={filters.sort}
          selectedId={open}
          knownPlatforms={knownPlatforms}
          busy={pages.loading}
          loadingMore={pages.loadingMore}
          now={now}
          locale={locale}
          onSort={setSort}
          onOpen={setOpen}
          onMore={pages.more}
          onClear={clear}
        />
        {open === "new" ? (
          <PersonPanel
            productId={product.id}
            person={null}
            start={prefill}
            interactions={[]}
            interactionsTotal={0}
            historyBusy={false}
            knownPlatforms={knownPlatforms}
            now={now}
            locale={locale}
            onMoreHistory={() => {}}
            onClose={close}
            onSaved={setOpen}
            onGone={close}
          />
        ) : (
          open !== null && (
            <PersonPanelOf
              key={open}
              productId={product.id}
              id={open}
              seed={list.people.find((p) => p.id === open) ?? null}
              knownPlatforms={knownPlatforms}
              locale={locale}
              onClose={close}
              onSaved={setOpen}
              onGone={close}
            />
          )
        )}
      </div>
    </div>
  );
}
