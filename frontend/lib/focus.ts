// What can take the keyboard focus: a control that works, or a line focused by code only (tabindex -1). Not the tabs
// between the app's pages. A field the kit hasn't drawn yet counts: it gets the focus once its input is there.
const TAKES =
  "a[href]:not(nav a), button:enabled, input:enabled, textarea:enabled, summary, [tabindex], swell-input:not(:has(input)), swell-textarea:not(:has(textarea))";

const first = (places: Element[]) =>
  places.flatMap((el) => [el, ...el.querySelectorAll("*")]).find((el) => el.matches(TAKES) && el.checkVisibility() && !el.closest("[inert]")) as HTMLElement | undefined;

/**
 * Keeps the keyboard focus where the work is. When what had it is removed or turned off (a deleted row, the button of a
 * saved form), the browser drops it to the start of the page. What took its place gets it instead, or what is next to
 * that; else the first control of the panel, which closes it, or of the page. A page still loading has none: the focus
 * goes there once it has.
 */
export function keepFocus(root: HTMLElement) {
  // What had the focus last and everything around it, each with its place among its siblings. Not a link between the
  // app's pages: the page it opens starts at its top.
  let path: { el: Element; at: number }[] = [];
  const note = ({ target }: FocusEvent) => {
    path = [];
    if ((target as Element).matches("a:not([target])")) return;
    for (let el = target as Element | null; el && root.contains(el); el = el.parentElement) path.push({ el, at: [...(el.parentElement?.children ?? [])].indexOf(el) });
  };
  // Outside the root the focus is not ours to move, as in the fields around the app's own on a product's page
  const leave = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget && !root.contains(relatedTarget as Node)) path = [];
  };
  const move = () => {
    if (!path.length || (path[0].el.isConnected && !path[0].el.matches(":disabled, [disabled]"))) return;
    const kept = path.findIndex(({ el }, i) => i > 0 && el.isConnected);
    const { el } = path[kept];
    const { at } = path[kept - 1];
    const near = [...el.children];
    (first([...near.slice(at), ...near.slice(0, at).reverse()]) ?? first([el.closest(".drawer") ?? root]))?.focus();
  };
  const observer = new MutationObserver(move);
  observer.observe(root, { subtree: true, childList: true, attributeFilter: ["disabled", "inert"] });
  root.addEventListener("focusin", note);
  root.addEventListener("focusout", leave);
  return () => {
    observer.disconnect();
    root.removeEventListener("focusin", note);
    root.removeEventListener("focusout", leave);
  };
}
