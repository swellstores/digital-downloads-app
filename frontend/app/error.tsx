"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";
import { moveFocus } from "@/lib/focus";

// Shown in place of a page whose data couldn't be read (the store was busy, or the connection dropped), with a way to
// try again without reloading the dashboard
export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  console.error(error);
  return (
    <div className="card empty" role="alert">
      <h3>This page couldn&apos;t load</h3>
      <p>Your store didn&apos;t answer. Nothing was changed; try again in a moment.</p>
      <button
        type="button"
        className="btn"
        onClick={() => {
          // The button goes once the page has loaded: to the page's own tab
          moveFocus(document.querySelector("nav [aria-current]"));
          startTransition(() => {
            router.refresh();
            reset();
          });
        }}
      >
        Try again
      </button>
    </div>
  );
}
