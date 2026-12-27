"use client";

import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { moveFocus } from "@/lib/focus";
import { PAGE_SIZE } from "@/lib/types";
import { number, plural } from "./bits";
import { K } from "./kit";

// A list page's filters live in its address, and the server sends the list that matches. Typing in the search field
// reaches the address after a pause.
export function useFilters(path: string) {
  const router = useRouter();
  const params = useSearchParams();
  const [busy, startTransition] = useTransition();
  const [search, setSearch] = useState(params.get("search") || "");
  // The filters asked for last: the address follows once their list has come
  const asked = useRef(params.toString());

  // Changes some of the filters; an empty value takes one off
  const go = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(asked.current);
    if (!("page" in changes)) next.delete("page");
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    asked.current = next.toString();
    startTransition(() => router.replace(`${path}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };

  // Takes every filter off but `keep` (part of an address, such as "view=log")
  const clear = (keep = "") => {
    asked.current = keep;
    setSearch("");
    go({});
  };

  useEffect(() => {
    if (search === (new URLSearchParams(asked.current).get("search") || "")) return;
    const timer = setTimeout(() => go({ search }), 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // The address changed from elsewhere, such as the page's own tab: the search field follows
  useEffect(() => {
    if (busy || params.toString() === asked.current) return;
    asked.current = params.toString();
    setSearch(params.get("search") || "");
  }, [busy, params]);

  // On a phone the statuses may not all fit and scroll sideways: the page opens with the chosen one in sight
  useEffect(() => {
    customElements.whenDefined("swell-radio-option").then(() => {
      const bar = document.querySelector<HTMLInputElement>(".toolbar > swell-radio");
      const chosen = bar?.querySelector(`[value="${bar.value}"]`);
      if (chosen) bar!.scrollLeft = chosen.getBoundingClientRect().right - bar!.getBoundingClientRect().right;
    });
  }, []);

  return { params, busy, search, setSearch, go, clear, refresh: () => startTransition(() => router.refresh()) };
}

// A list's row that opens its record in a panel, wherever it is pressed. Its own button (.rowlink) is for the keyboard,
// and takes the focus, for the panel to give back.
export function Row({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const ref = useRef<HTMLTableRowElement>(null);
  const focus = (row?: Element | null) => moveFocus(row?.querySelector(".rowlink"));
  // A row that leaves the list with the focus (a removed file, once the list follows) passes it to the one in its place
  useLayoutEffect(() => {
    const row = ref.current!;
    return () => {
      if (row.contains(document.activeElement)) focus(row.nextElementSibling ?? row.previousElementSibling);
    };
  }, []);
  return (
    <tr ref={ref} className="clickable" onClick={() => (focus(ref.current), onOpen())}>
      {children}
    </tr>
  );
}

export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <div className="search">
      <K as="swell-input" type="search" placeholder={label} aria-label={label} value={value} on={{ input: (e) => onChange(e.currentTarget.value) }} />
    </div>
  );
}

// Taking a filter off takes its button away too: the focus goes to the list's search field
const focusSearch = (from: Element) => from.closest(".card")?.querySelector<HTMLElement>("swell-input")?.focus();

// The product the list is narrowed to
export function ProductChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <K
      as="swell-chip"
      remove-label={`Show every product, not only ${name}`}
      on={{
        remove: (e) => {
          focusSearch(e.currentTarget);
          onRemove();
        },
      }}
    >
      {name}
    </K>
  );
}

// Nothing to list under the filters: what was looked for, and the ways out. `all` is how many the same search finds
// under every status.
export function NoMatch({ what, search, all = 0, onAll, onClear }: { what: string; search: string; all?: number; onAll?: () => void; onClear?: () => void }) {
  return (
    <div className="empty" role="status">
      <h3>
        No {what}
        {onClear && " match"}
        {search && ` “${search}”`}
      </h3>
      <div className="row">
        {onClear && (
          <K as="swell-button" variant="secondary" onClick={(e: { currentTarget: Element }) => (focusSearch(e.currentTarget), onClear())}>
            Clear filters
          </K>
        )}
        {all > 0 && (
          <K as="swell-button" variant="secondary" onClick={(e: { currentTarget: Element }) => (focusSearch(e.currentTarget), onAll?.())}>
            Show {number(all)} under All
          </K>
        )}
      </div>
    </div>
  );
}

// How many there are, and the way to the next ones
export function ListFoot({ list, one, many, onPage }: { list: { count: number; page: number; pages: number }; one: string; many?: string; onPage: (page: number) => void }) {
  const first = (list.page - 1) * PAGE_SIZE + 1;
  // Another page starts at its top, with the focus on its first row unless it has moved on meanwhile
  const foot = useRef<HTMLDivElement>(null);
  const turned = useRef(false);
  const turn = (page: number) => {
    turned.current = true;
    onPage(page);
  };
  useEffect(() => {
    if (!turned.current) return;
    turned.current = false;
    window.scrollTo(0, 0);
    const at = document.activeElement;
    if (at === document.body || foot.current?.contains(at)) moveFocus(foot.current?.closest(".card")?.querySelector("tbody :is(a, button)"));
  }, [list.page]);
  return (
    <div ref={foot} className="tbl-foot">
      <span role="status">
        {list.pages > 1 ? `${number(first)}–${number(Math.min(first + PAGE_SIZE - 1, list.count))} of ${number(list.count)}` : plural(list.count, one, many)}
      </span>
      {list.pages > 1 && (
        <span className="row">
          <K as="swell-button" size="small" variant="secondary" disabled={list.page <= 1 || undefined} onClick={() => turn(list.page - 1)}>
            Previous
          </K>
          <K as="swell-button" size="small" variant="secondary" disabled={list.page >= list.pages || undefined} onClick={() => turn(list.page + 1)}>
            Next
          </K>
        </span>
      )}
    </div>
  );
}
