// "Dec 3", or "Dec 3, 2025" outside the current year, as the dashboard writes dates; with `time`, "Dec 3, 4:51 PM".
// In the store's time zone; without one (`zone` is empty) in UTC, and a time then says so. "" when there is no date.
export function dateText(iso: string | null | undefined, zone: string, time = false, now = new Date()) {
  const date = new Date(iso ?? "");
  if (Number.isNaN(date.getTime())) return "";
  const format = (options: Intl.DateTimeFormatOptions, of = date) => new Intl.DateTimeFormat("en-US", { timeZone: zone || "UTC", ...options }).format(of);
  const year = format({ year: "numeric" }) !== format({ year: "numeric" }, now);
  const text = format({ month: "short", day: "numeric", ...(year && { year: "numeric" }), ...(time && { hour: "numeric", minute: "2-digit" }) });
  return time && !zone ? `${text} UTC` : text;
}
