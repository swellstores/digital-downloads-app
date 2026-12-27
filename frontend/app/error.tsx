"use client";

import { startTransition, useLayoutEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { moveFocus } from "@/lib/focus";

// Shown in place of a page whose data couldn't be read (the store was busy, or the connection dropped), with a way to
// try again without reloading the dashboard
export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  const again = useRef<HTMLButtonElement>(null);
  console.error(error);
  // The button keeps the focus until it goes, and passes it to the page's title. If the page fails again, the new card
  // takes it back from there.
  useLayoutEffect(() => {
    const button = again.current;
    const title = document.querySelector("h1");
    if (document.activeElement === title) moveFocus(button);
    return () => {
      if (document.activeElement === button) moveFocus(title);
    };
  }, []);
  return (
    <div className="card empty" role="alert">
      <h3>This page couldn&apos;t load</h3>
      <p>Your store didn&apos;t answer. Nothing was changed; try again in a moment.</p>
      <button
        ref={again}
        type="button"
        className="btn"
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        Try again
      </button>
    </div>
  );
}
