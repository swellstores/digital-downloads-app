"use client";

import { createContext, useContext } from "react";
import { dateText } from "@/lib/dates";

// The store's time zone, once the dashboard has told the page (components/admin/shell). Until then dates are in UTC,
// as the server wrote them, so its HTML and the browser's agree.
export const ZoneContext = createContext("");

export function DateText({ iso, time }: { iso?: string | null; time?: boolean }) {
  const zone = useContext(ZoneContext);
  const text = dateText(iso, zone, time);
  return text ? <time dateTime={iso!}>{text}</time> : <span className="muted">–</span>;
}
