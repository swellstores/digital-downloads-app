import { describe, expect, it } from "vitest";
import { dateText } from "../../frontend/lib/dates";

const NOW = new Date("2026-06-15T12:00:00Z");
const text = (iso: string | null, zone = "", time = false) => dateText(iso, zone, time, NOW).replace(/\u202f/g, " ");

describe("dateText", () => {
  it("names the year only outside the current one", () => {
    expect(text("2026-03-14T10:00:00Z")).toBe("Mar 14");
    expect(text("2025-12-03T10:00:00Z")).toBe("Dec 3, 2025");
  });

  it("reads a date in the store's time zone, its year too", () => {
    expect(text("2026-03-14T02:00:00Z", "America/New_York")).toBe("Mar 13");
    expect(text("2026-01-01T02:00:00Z", "America/New_York")).toBe("Dec 31, 2025");
    expect(text("2026-03-14T20:51:00Z", "America/New_York", true)).toBe("Mar 14, 4:51 PM");
  });

  it("says UTC on a time when the dashboard sends no time zone", () => {
    expect(text("2026-03-14T20:51:00Z", "", true)).toBe("Mar 14, 8:51 PM UTC");
  });

  it("is empty without a date", () => {
    expect(text(null)).toBe("");
    expect(text("soon")).toBe("");
  });
});
