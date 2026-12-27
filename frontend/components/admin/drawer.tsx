"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { moveFocus, swap } from "@/lib/focus";
import { K } from "./kit";

// A panel over the page, at the right: one record, or one task, without leaving the list. Escape and a press outside
// close it. The page behind can't be reached while it is open; the focus starts on its close button and goes back to
// what opened it: a button, or a list's row. If that row has gone, to the one now in its place, else the one before it.
// The focus shows there only when the panel was closed with the keyboard.
export function Drawer({
  title,
  sub,
  label,
  onClose,
  foot,
  wide,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  label: string;
  onClose: () => void;
  foot?: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement;
    const list = before?.closest("tbody");
    const rows = () => [...(list?.querySelectorAll(".rowlink") ?? [])];
    const at = rows().indexOf(before!);
    const page = document.querySelector<HTMLElement>("main")!;
    page.inert = true;
    closeRef.current?.focus();
    let keyboard = false;
    const onPress = () => {
      keyboard = false;
    };
    const onKey = (event: KeyboardEvent) => {
      keyboard = true;
      // A list open inside the panel takes Escape for itself
      if (event.key === "Escape" && !event.defaultPrevented) close.current();
    };
    window.addEventListener("pointerdown", onPress);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("keydown", onKey);
      page.inert = false;
      moveFocus(before?.isConnected ? before : rows().slice(0, at + 1).pop(), keyboard);
    };
  }, []);

  return createPortal(
    <>
      <div className="scrim" onClick={onClose} />
      <aside className={`drawer${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="drawer-head">
          <div className="grow">
            <h2>{title}</h2>
            {sub && <div className="muted">{sub}</div>}
          </div>
          <CloseButton ref={closeRef} label="Close" onClick={onClose} />
        </div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </>,
    document.body,
  );
}

export function CloseButton({ label, onClick, ref }: { label: string; onClick: () => void; ref?: React.Ref<HTMLButtonElement> }) {
  return (
    <button ref={ref} type="button" className="x" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <path d="m4 4 8 8M12 4l-8 8" />
      </svg>
    </button>
  );
}

// A panel's last row: what can't be done lightly at the left, asked about in place before it happens, and the panel's
// own buttons at the right.
export function Foot({ risky, children }: { risky?: { label: string; ask: string; busy: boolean; onConfirm: () => Promise<unknown> }; children: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const open = risky && asking;
  // The buttons change places with the question, which starts on Cancel
  const ask = (next: boolean) => swap(() => setAsking(next), () => row.current?.querySelector("swell-button"));

  return (
    <div key={open ? "question" : "buttons"} className="row spread" ref={row}>
      {open ? (
        <>
          <span role="status">{risky.ask}</span>
          <span className="row">
            <K as="swell-button" variant="secondary" onClick={() => ask(false)}>
              Cancel
            </K>
            <K as="swell-button" variant="destructive" loading={risky.busy || undefined} onClick={() => risky.onConfirm().then(() => ask(false))}>
              {risky.label}
            </K>
          </span>
        </>
      ) : (
        <>
          <span>
            {risky && (
              <K as="swell-button" variant="destructive" appearance="plain" onClick={() => ask(true)}>
                {risky.label}…
              </K>
            )}
          </span>
          <span className="row">{children}</span>
        </>
      )}
    </div>
  );
}

// A label over something that isn't a field of its own (a chosen file, a list)
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="label">{label}</div>
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
