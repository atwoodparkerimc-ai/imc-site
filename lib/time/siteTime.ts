// lib/time/siteTime.ts
// Central Multi-Timezone Engine for Facility-Anchored Dates, Cutoffs & Audit Timestamps

export const DEFAULT_SITE_TIMEZONE = "America/Denver";

export const KNOWN_SITE_TIMEZONES: Record<string, string> = {
  "nestle springville": "America/Denver",
  "springville": "America/Denver",
  "springville shop": "America/Denver",
  "utah": "America/Denver",
  "nestle gaffney": "America/New_York",
  "gaffney": "America/New_York",
  "south carolina": "America/New_York",
};

/**
 * Resolves a facility name, state/city hint, or explicit IANA timezone string
 * into a valid IANA timezone (defaults to America/Denver when ALL/unassigned).
 */
export function resolveSiteTimezone(siteOrTz?: string | null): string {
  const raw = (siteOrTz || "").trim();
  if (!raw || raw.toUpperCase() === "ALL") {
    return DEFAULT_SITE_TIMEZONE;
  }

  // If caller already passed an IANA timezone like "America/New_York"
  if (raw.includes("/")) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: raw }).format(new Date());
      return raw;
    } catch {
      return DEFAULT_SITE_TIMEZONE;
    }
  }

  const lower = raw.toLowerCase();
  if (KNOWN_SITE_TIMEZONES[lower]) {
    return KNOWN_SITE_TIMEZONES[lower];
  }

  for (const [key, tz] of Object.entries(KNOWN_SITE_TIMEZONES)) {
    if (lower.includes(key)) {
      return tz;
    }
  }

  // Regional / state code fallbacks for nationwide expansion
  if (/\b(sc|nc|ga|fl|va|ny|nj|pa|oh|mi|in|ma|ct|md|me|nh|vt|ri|de|wv)\b/i.test(lower)) {
    return "America/New_York";
  }
  if (/\b(tx|il|mn|wi|ia|mo|ar|la|ok|ks|ne|sd|nd|tn|al|ms)\b/i.test(lower)) {
    return "America/Chicago";
  }
  if (/\b(ca|wa|or|nv)\b/i.test(lower)) {
    return "America/Los_Angeles";
  }
  if (/\b(az)\b/i.test(lower)) {
    return "America/Phoenix";
  }

  return DEFAULT_SITE_TIMEZONE;
}

/**
 * Returns YYYY-MM-DD in the target facility's local timezone.
 */
export function getSiteDateStr(
  siteOrTz?: string | null,
  dateInput: Date | string | number = new Date()
): string {
  const tz = resolveSiteTimezone(siteOrTz);
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(d.getTime())) {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/**
 * Returns YYYY-MM-DD offset by N calendar days in the target facility's local timezone.
 * Example: getSiteOffsetDateStr(-1, "Nestle Gaffney") -> yesterday in Gaffney.
 */
export function getSiteOffsetDateStr(
  daysOffset: number,
  siteOrTz?: string | null,
  baseDate: Date = new Date()
): string {
  const todayStr = getSiteDateStr(siteOrTz, baseDate);
  const [y, m, d] = todayStr.split("-").map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + daysOffset, 12, 0, 0));
  return shifted.toISOString().slice(0, 10);
}

/**
 * Returns YYYY-MM-01 for the current month in the target facility's local timezone.
 */
export function getSiteMonthStartStr(
  siteOrTz?: string | null,
  dateInput: Date = new Date()
): string {
  const todayStr = getSiteDateStr(siteOrTz, dateInput);
  return `${todayStr.slice(0, 7)}-01`;
}

/**
 * Returns previous month's [firstDayStr, lastDayStr] in the target facility's local timezone.
 */
export function getSitePreviousMonthRange(
  siteOrTz?: string | null,
  dateInput: Date = new Date()
): { startDate: string; endDate: string } {
  const todayStr = getSiteDateStr(siteOrTz, dateInput);
  const [y, m] = todayStr.split("-").map(Number);
  const firstPrev = new Date(Date.UTC(y, m - 2, 1, 12, 0, 0));
  const lastPrev = new Date(Date.UTC(y, m - 1, 0, 12, 0, 0));
  return {
    startDate: firstPrev.toISOString().slice(0, 10),
    endDate: lastPrev.toISOString().slice(0, 10),
  };
}

/**
 * Returns current minutes elapsed since 12:00 AM in the target facility's local timezone.
 */
export function getSiteMinutesOfDay(
  siteOrTz?: string | null,
  dateInput: Date = new Date()
): number {
  const tz = resolveSiteTimezone(siteOrTz);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(dateInput);

  const hourPart = parts.find((p) => p.type === "hour")?.value || "0";
  const minPart = parts.find((p) => p.type === "minute")?.value || "0";
  const h = Number(hourPart) % 24;
  const m = Number(minPart);
  return h * 60 + m;
}

/**
 * Formats an ISO timestamp in the facility's local timezone with short timezone code (e.g., MST, EST).
 */
export function formatSiteDateTime(
  isoOrDate: string | Date | null | undefined,
  siteOrTz?: string | null
): string {
  if (!isoOrDate) return "";
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return String(isoOrDate);
  const tz = resolveSiteTimezone(siteOrTz);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(d);
}

/**
 * Formats a YYYY-MM-DD or ISO timestamp as a clean local date string in the facility's timezone.
 */
export function formatSiteDate(
  isoOrDate: string | Date | null | undefined,
  siteOrTz?: string | null,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }
): string {
  if (!isoOrDate) return "";
  const tz = resolveSiteTimezone(siteOrTz);
  // If YYYY-MM-DD pure date string, anchor at noon UTC so it never shifts across timezones
  if (typeof isoOrDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoOrDate.trim())) {
    const [y, m, d] = isoOrDate.trim().split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      ...options,
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
  }
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(d.getTime())) return String(isoOrDate);
  return new Intl.DateTimeFormat("en-US", {
    ...options,
    timeZone: tz,
  }).format(d);
}
