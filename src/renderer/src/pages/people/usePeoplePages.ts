import { useCallback, useEffect, useRef, useState } from "react";
import { PEOPLE_PAGE_MAX, type PeoplePage } from "../../../../shared/people";
import { call, useEvents } from "../../hooks";
import {
  EMPTY_LIST,
  PEOPLE_STEP,
  mergePage,
  pageQuery,
  type PeopleFilters,
  type PeopleList,
} from "./people-view";

/** How long a run of changes (a reading that adds people one after another) is let to settle before the shown rows are asked for again. */
const REFRESH_DELAY_MS = 400;

export interface PeoplePages {
  list: PeopleList;
  /** No answer came yet: there is nothing to show. */
  first: boolean;
  /** A question is on its way; the rows of the last answer stay on the screen meanwhile. */
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  more: () => void;
}

/**
 * The list of people a page at a time. A change of the filters asks for the first page again; "more" adds the next one; a change in the core asks
 * again for as many rows as are shown, so the owner is not thrown back to the top. The whole list is never asked for.
 */
export function usePeoplePages(
  productId: string,
  filters: PeopleFilters,
): PeoplePages {
  const [list, setList] = useState<PeopleList>(EMPTY_LIST);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newest = useRef(0);
  const shown = useRef(0);
  shown.current = list.people.length;
  const asked = useRef({ productId, filters });
  asked.current = { productId, filters };
  // What the question depends on: the same filters typed again ask nothing new.
  const key = JSON.stringify(pageQuery(productId, filters, 0, PEOPLE_STEP));

  /** Asks for the first `count` rows (in as many requests as the core's page size needs) and replaces the list with them. */
  const load = useCallback(async (count: number): Promise<void> => {
    const ticket = ++newest.current;
    const { productId: product, filters: chosen } = asked.current;
    setLoading(true);
    try {
      const people: PeoplePage["people"] = [];
      let last: PeoplePage | null = null;
      while (people.length < count) {
        const page = await call(
          "people.page",
          pageQuery(
            product,
            chosen,
            people.length,
            Math.min(count - people.length, PEOPLE_PAGE_MAX),
          ),
        );
        if (ticket !== newest.current) return;
        last = page;
        people.push(...page.people);
        if (page.people.length === 0 || people.length >= page.total) break;
      }
      if (!last) return;
      const whole: PeoplePage = { ...last, people };
      setList((current) =>
        mergePage(current, { ticket, offset: 0, page: whole }, newest.current),
      );
      setError(null);
    } catch (e) {
      if (ticket === newest.current)
        setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (ticket === newest.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    void load(PEOPLE_STEP);
  }, [load, key]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEvents((event) => {
    if (event.type !== "changed" || event.scope !== "people") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () => void load(Math.max(PEOPLE_STEP, shown.current)),
      REFRESH_DELAY_MS,
    );
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const more = useCallback(() => {
    const ticket = newest.current;
    const offset = shown.current;
    const { productId: product, filters: chosen } = asked.current;
    setLoadingMore(true);
    call("people.page", pageQuery(product, chosen, offset, PEOPLE_STEP))
      .then((page) => {
        setList((current) =>
          mergePage(current, { ticket, offset, page }, newest.current),
        );
        if (ticket === newest.current) setError(null);
      })
      .catch((e: unknown) => {
        if (ticket === newest.current)
          setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (ticket === newest.current) setLoadingMore(false);
      });
  }, []);

  return { list, first: list.ticket === 0, loading, loadingMore, error, more };
}
