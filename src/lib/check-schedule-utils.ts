import { Cron } from "croner";

/**
 * Schedule of the automatic version and CVE checks, as edited in
 * Settings > General. Pure helpers shared by the server and the settings page.
 *
 * Patterns use croner's 6-field format (seconds first), the format already
 * documented for CRON_SCHEDULE. A 5-field pattern is read with "0" seconds.
 */

export const DEFAULT_CHECK_SCHEDULE = "0 0 */6 * * *";

/** Divisors of 24, so the runs stay evenly spaced across midnight. */
export const INTERVAL_HOURS = [1, 2, 3, 4, 6, 8, 12] as const;

export type CheckSchedulePreset =
  | { kind: "interval"; hours: number }
  | { kind: "daily"; time: string }
  | { kind: "weekly"; days: number[]; time: string }
  | { kind: "custom"; pattern: string };

/** Adds the seconds field to a 5-field pattern and collapses whitespace. */
export function normalizePattern(pattern: string): string {
  const fields = pattern.trim().split(/\s+/).filter(Boolean);
  if (fields.length === 5) fields.unshift("0");
  return fields.join(" ");
}

function parseTime(time: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

function formatTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Turns what the settings form shows into a cron pattern. */
export function presetToPattern(preset: CheckSchedulePreset): string {
  switch (preset.kind) {
    case "interval":
      return preset.hours === 1 ? "0 0 * * * *" : `0 0 */${preset.hours} * * *`;
    case "daily": {
      const time = parseTime(preset.time) ?? { hour: 0, minute: 0 };
      return `0 ${time.minute} ${time.hour} * * *`;
    }
    case "weekly": {
      const time = parseTime(preset.time) ?? { hour: 0, minute: 0 };
      const days = [...new Set(preset.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
      return `0 ${time.minute} ${time.hour} * * ${days.length ? days.join(",") : "1"}`;
    }
    case "custom":
      return normalizePattern(preset.pattern);
  }
}

/** Reads a stored pattern back into the simplest form that shows it. */
export function patternToPreset(pattern: string): CheckSchedulePreset {
  const p = normalizePattern(pattern);
  if (p === "0 0 * * * *") return { kind: "interval", hours: 1 };

  const interval = /^0 0 \*\/(\d+) \* \* \*$/.exec(p);
  if (interval && (INTERVAL_HOURS as readonly number[]).includes(Number(interval[1]))) {
    return { kind: "interval", hours: Number(interval[1]) };
  }

  const daily = /^0 (\d{1,2}) (\d{1,2}) \* \* \*$/.exec(p);
  if (daily && Number(daily[1]) <= 59 && Number(daily[2]) <= 23) {
    return { kind: "daily", time: formatTime(Number(daily[2]), Number(daily[1])) };
  }

  const weekly = /^0 (\d{1,2}) (\d{1,2}) \* \* ([0-6](?:,[0-6])*)$/.exec(p);
  if (weekly && Number(weekly[1]) <= 59 && Number(weekly[2]) <= 23) {
    const days = [...new Set(weekly[3].split(",").map(Number))].sort((a, b) => a - b);
    return { kind: "weekly", days, time: formatTime(Number(weekly[2]), Number(weekly[1])) };
  }

  return { kind: "custom", pattern: p };
}

/** A valid timezone name, or undefined to use the server's own clock. */
export function safeTimezone(timezone: string | null | undefined): string | undefined {
  if (!timezone) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return timezone;
  } catch {
    return undefined;
  }
}

/**
 * The next runs of a pattern, or null when the pattern is invalid.
 * Rejects patterns that run more than once a minute or never run again,
 * so a typo cannot hammer the version sources.
 */
export function nextRuns(pattern: string, timezone?: string | null, count = 3, from?: Date): Date[] | null {
  const p = normalizePattern(pattern);
  if (p.split(" ").length !== 6) return null;
  try {
    const job = new Cron(p, { paused: true, timezone: safeTimezone(timezone) });
    const runs = job.nextRuns(Math.max(count, 2), from ?? new Date());
    job.stop();
    if (runs.length === 0) return null;
    if (runs.length >= 2 && runs[1].getTime() - runs[0].getTime() < 60_000) return null;
    return runs.slice(0, count);
  } catch {
    return null;
  }
}

export function isValidPattern(pattern: string, timezone?: string | null): boolean {
  return nextRuns(pattern, timezone, 2) !== null;
}
