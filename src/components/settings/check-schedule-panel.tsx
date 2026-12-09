"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Play, Save } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { useDateSettings, useLocale, useTranslation } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import {
  INTERVAL_HOURS,
  nextRuns,
  patternToPreset,
  presetToPattern,
  type CheckSchedulePreset,
} from "@/lib/check-schedule-utils";
import type { CheckScheduleStatus } from "@/lib/check-schedule";

type Kind = CheckSchedulePreset["kind"];

/** Monday first, the way most of the supported locales show a week. */
const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0];

const fieldClass =
  "h-9 rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-50";

interface Draft {
  kind: Kind;
  hours: number;
  time: string;
  days: number[];
  pattern: string;
}

function draftFrom(pattern: string): Draft {
  const preset = patternToPreset(pattern);
  return {
    kind: preset.kind,
    hours: preset.kind === "interval" ? preset.hours : 6,
    time: preset.kind === "daily" || preset.kind === "weekly" ? preset.time : "06:00",
    days: preset.kind === "weekly" ? preset.days : [1],
    pattern: preset.kind === "custom" ? preset.pattern : pattern,
  };
}

function draftToPattern(draft: Draft): string {
  switch (draft.kind) {
    case "interval":
      return presetToPattern({ kind: "interval", hours: draft.hours });
    case "daily":
      return presetToPattern({ kind: "daily", time: draft.time });
    case "weekly":
      return presetToPattern({ kind: "weekly", days: draft.days, time: draft.time });
    case "custom":
      return presetToPattern({ kind: "custom", pattern: draft.pattern });
  }
}

function formatDuration(seconds: number, locale: string): string {
  const units: Array<[Intl.NumberFormatOptions["unit"], number]> = [
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  for (const [unit, size] of units) {
    if (seconds >= size || unit === "second") {
      const value = Math.max(0, Math.round(seconds / size));
      try {
        return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "short" }).format(value);
      } catch {
        return `${value}`;
      }
    }
  }
  return `${seconds}`;
}

function formatRelative(date: Date, locale: string): string {
  const diff = (date.getTime() - Date.now()) / 1000;
  const abs = Math.abs(diff);
  try {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
    return rtf.format(Math.round(diff / 86400), "day");
  } catch {
    return "";
  }
}

/** Settings > General: when Bumpt checks the versions and CVEs of every item on its own. */
export function CheckSchedulePanel() {
  const t = useTranslation();
  const tc = t.checkSchedule;
  const { locale } = useLocale();
  const dateSettings = useDateSettings();
  const { toast } = useToast();
  const [status, setStatus] = useState<CheckScheduleStatus | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState<"enabled" | "pattern" | null>(null);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/check-schedule", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as CheckScheduleStatus;
    setStatus(body);
    return body;
  }, []);

  useEffect(() => {
    void load()
      .then((body) => body && setDraft(draftFrom(body.pattern)))
      .catch(() => undefined);
  }, [load]);

  // While a run is going on, follow it until it ends.
  useEffect(() => {
    if (!status?.running) return;
    const timer = setInterval(() => void load().catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [status?.running, load]);

  const pattern = draft ? draftToPattern(draft) : "";
  const preview = useMemo(
    () => (pattern ? nextRuns(pattern, status?.timezone, 3) : null),
    [pattern, status?.timezone]
  );
  const dirty = !!status && !!draft && pattern !== status.pattern;
  const invalid = !!draft && preview === null;

  if (!status || !draft) return null;

  const active = status.enabled && !status.disabledByEnv;
  const locked = status.disabledByEnv || saving !== null;
  const fmt = (iso: string | Date) => formatAppDate(iso, dateSettings);
  const weekday = (day: number) => {
    // 2023-01-01 was a Sunday: day 0.
    const date = new Date(Date.UTC(2023, 0, 1 + day, 12));
    try {
      return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(date);
    } catch {
      return String(day);
    }
  };

  const save = async (field: "enabled" | "pattern", payload: { enabled?: boolean; pattern?: string }) => {
    setSaving(field);
    try {
      const res = await fetch("/api/check-schedule", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as CheckScheduleStatus;
      setStatus(body);
      if (field === "pattern") setDraft(draftFrom(body.pattern));
      toast(t.settings.saved, "success");
    } catch {
      toast(t.settings.saveError, "error");
    } finally {
      setSaving(null);
    }
  };

  const runNow = async () => {
    setStarting(true);
    try {
      const res = await fetch("/api/check-schedule/run", { method: "POST" });
      const body = (await res.json().catch(() => null)) as CheckScheduleStatus | null;
      if (body?.pattern) setStatus(body);
      if (res.status === 409) toast(tc.alreadyRunning, "info");
      else if (!res.ok) throw new Error();
      else toast(tc.runStarted, "success");
    } catch {
      toast(t.common.networkError, "error");
    } finally {
      setStarting(false);
    }
  };

  const update = (patch: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...patch } : current));
  const toggleDay = (day: number) => {
    const days = draft.days.includes(day) ? draft.days.filter((d) => d !== day) : [...draft.days, day];
    if (days.length > 0) update({ days });
  };

  const next = status.nextRuns[0] ? new Date(status.nextRuns[0]) : null;
  const last = status.lastRun;

  return (
    <Card className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{tc.title}</h2>
          <p className="text-sm text-muted-foreground">{tc.hint}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void runNow()}
          loading={starting || status.running}
          disabled={status.running}
        >
          <Play />
          {status.running ? tc.runningShort : tc.runNow}
        </Button>
      </div>

      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-sm",
          status.running ? "border-st-info-border bg-st-info-bg" : "bg-muted/40"
        )}
        aria-live="polite"
      >
        <CalendarClock
          className={cn("size-4 shrink-0", status.running ? "text-st-info" : "text-muted-foreground")}
          aria-hidden="true"
        />
        <span className="flex-1">
          {status.running && status.runningSince
            ? tc.running.replace("{date}", fmt(status.runningSince))
            : !active
              ? status.disabledByEnv
                ? tc.disabledByEnv
                : tc.paused
              : next
                ? tc.nextRun.replace("{date}", fmt(next)).replace("{relative}", formatRelative(next, locale))
                : tc.notScheduled}
        </span>
      </div>

      <div className="divide-y rounded-lg border">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-medium">{tc.enabled}</p>
            <p className="text-xs text-muted-foreground">{status.disabledByEnv ? tc.disabledByEnv : tc.enabledHint}</p>
          </div>
          <Switch
            checked={active}
            onCheckedChange={(value) => void save("enabled", { enabled: value })}
            disabled={locked}
            loading={saving === "enabled"}
            aria-label={tc.enabled}
          />
        </div>

        <div className={cn("space-y-4 p-4", !active && "opacity-60")}>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="check-frequency" className="mb-1 block text-sm font-medium">
                {tc.frequency}
              </label>
              <select
                id="check-frequency"
                value={draft.kind}
                onChange={(e) => update({ kind: e.target.value as Kind, pattern: e.target.value === "custom" ? status.pattern : draft.pattern })}
                disabled={locked}
                className={cn(fieldClass, "w-56")}
              >
                <option value="interval">{tc.kinds.interval}</option>
                <option value="daily">{tc.kinds.daily}</option>
                <option value="weekly">{tc.kinds.weekly}</option>
                <option value="custom">{tc.kinds.custom}</option>
              </select>
            </div>

            {draft.kind === "interval" && (
              <div>
                <label htmlFor="check-hours" className="mb-1 block text-sm font-medium">
                  {tc.every}
                </label>
                <select
                  id="check-hours"
                  value={draft.hours}
                  onChange={(e) => update({ hours: Number(e.target.value) })}
                  disabled={locked}
                  className={cn(fieldClass, "w-44")}
                >
                  {INTERVAL_HOURS.map((h) => (
                    <option key={h} value={h}>
                      {h === 1 ? tc.everyHour : tc.everyHours.replace("{hours}", String(h))}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(draft.kind === "daily" || draft.kind === "weekly") && (
              <div>
                <label htmlFor="check-time" className="mb-1 block text-sm font-medium">
                  {tc.time}
                </label>
                <input
                  id="check-time"
                  type="time"
                  value={draft.time}
                  onChange={(e) => e.target.value && update({ time: e.target.value })}
                  disabled={locked}
                  className={cn(fieldClass, "w-32")}
                  dir="ltr"
                />
              </div>
            )}
          </div>

          {draft.kind === "weekly" && (
            <div>
              <p className="mb-1 text-sm font-medium">{tc.days}</p>
              <div className="inline-flex flex-wrap gap-1 rounded-lg border bg-muted/50 p-1" role="group" aria-label={tc.days}>
                {WEEK_DAYS.map((day) => {
                  const on = draft.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleDay(day)}
                      disabled={locked}
                      className={cn(
                        "min-w-11 cursor-pointer rounded-md px-2.5 py-1 text-sm font-medium capitalize transition-all disabled:cursor-not-allowed",
                        on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      {weekday(day)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {draft.kind === "custom" && (
            <div>
              <label htmlFor="check-pattern" className="mb-1 block text-sm font-medium">
                {tc.pattern}
              </label>
              <input
                id="check-pattern"
                value={draft.pattern}
                onChange={(e) => update({ pattern: e.target.value })}
                disabled={locked}
                spellCheck={false}
                dir="ltr"
                aria-invalid={invalid}
                className={cn(fieldClass, "w-full max-w-sm font-mono", invalid && "border-destructive")}
              />
              <p className={cn("mt-1 text-xs", invalid ? "text-destructive" : "text-muted-foreground")}>
                {invalid ? tc.invalid : tc.patternHint}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="text-xs text-muted-foreground">
              {preview && preview.length > 0 && (
                <>
                  <p className="mb-1 font-medium text-foreground">{tc.preview}</p>
                  <ul className="space-y-0.5">
                    {preview.map((d) => (
                      <li key={d.toISOString()}>{fmt(d)}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="mt-2">{tc.timezoneNote.replace("{timezone}", status.timezone ?? "UTC")}</p>
              {status.source === "env" && !dirty && <p className="mt-1">{tc.sourceEnv}</p>}
            </div>
            <Button
              size="sm"
              onClick={() => void save("pattern", { pattern })}
              disabled={!dirty || invalid || locked}
              loading={saving === "pattern"}
            >
              <Save />
              {t.common.save}
            </Button>
          </div>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {last ? (
          <>
            {tc.lastRun.replace("{date}", fmt(last.at))}
            {last.trigger === "settings" && ` (${tc.manual})`}
            {last.checked !== null && ` · ${tc.checked.replace("{count}", String(last.checked))}`}
            {!!last.failed && <span className="text-st-bad"> · {tc.failed.replace("{count}", String(last.failed))}</span>}
            {last.durationSeconds !== null && ` · ${formatDuration(last.durationSeconds, locale)}`}
            {last.error && <span className="mt-1 block text-st-bad">{tc.lastError.replace("{error}", last.error)}</span>}
          </>
        ) : (
          tc.neverRun
        )}
      </p>
    </Card>
  );
}
