"use client";

import { useEffect, useRef, type ReactNode } from "react";

// A panel over the page, at the right: one record, or one task, without leaving the list. Escape and a press outside
// close it; the focus starts on its close button and goes back to where it was.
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
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className={`drawer${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={label}>
        <div className="drawer-head">
          <div className="grow">
            <h2>{title}</h2>
            {sub && <div className="muted">{sub}</div>}
          </div>
          <button ref={closeRef} type="button" className="x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {foot && <div className="drawer-foot">{foot}</div>}
      </aside>
    </>
  );
}

// A label over a control, for the few fields that aren't kit elements (file inputs, read-only values)
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="field">
      <div className="section-label">{label}</div>
      {children}
      {hint && <div className="muted small" style={{ marginTop: 6 }}>{hint}</div>}
    </div>
  );
}
