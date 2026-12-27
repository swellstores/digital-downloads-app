import { flushSync } from "react-dom";

/**
 * Moves the keyboard focus without scrolling, and never out of the dashboard around the app. `ring` says whether it
 * shows; without it, the browser decides.
 */
export function moveFocus(to?: Element | null, ring?: boolean) {
  if (document.hasFocus()) (to as HTMLElement | null | undefined)?.focus({ preventScroll: true, focusVisible: ring });
}

/**
 * Makes a change that takes the pressed button away or turns it off. If the button still had the focus, `next` gets it,
 * found once the change is drawn: a place where a second press does no harm. Without one, the panel's close button.
 */
export function swap(change: () => void, next?: () => Element | null | undefined) {
  const at = document.activeElement;
  flushSync(change);
  if (at && at !== document.body && (!at.checkVisibility() || at.matches("[disabled]"))) moveFocus(next?.() ?? document.querySelector(".drawer .x"));
}
