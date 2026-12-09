import { getAllSettings, setMultipleSettings } from "@/lib/settings";
import { DEFAULT_CHECK_SCHEDULE, isValidPattern, nextRuns, normalizePattern, safeTimezone } from "@/lib/check-schedule-utils";

/**
 * Schedule of the automatic version and CVE checks (Settings > General).
 *
 * Stored in the app settings, so it can change without a restart. Until an
 * admin saves one, CRON_SCHEDULE (or the 6-hour default) applies.
 * SCHEDULER_ENABLED=false still turns the whole scheduler off.
 *
 * These keys are kept out of SETTING_KEYS on purpose: the generic settings
 * endpoint must not change them without rescheduling the job.
 */

export const CHECK_SCHEDULE_KEYS = {
  ENABLED: "check_schedule_enabled",
  PATTERN: "check_schedule",
  LAST_RUN_AT: "check_last_run_at",
  LAST_RUN_DURATION: "check_last_run_duration",
  LAST_RUN_CHECKED: "check_last_run_checked",
  LAST_RUN_FAILED: "check_last_run_failed",
  LAST_RUN_ERROR: "check_last_run_error",
  LAST_RUN_TRIGGER: "check_last_run_trigger",
} as const;

export type CheckRunTrigger = "cron" | "settings";

export interface CheckScheduleConfig {
  enabled: boolean;
  pattern: string;
  /** Where the pattern comes from: saved in the settings, CRON_SCHEDULE, or the built-in default. */
  source: "settings" | "env" | "default";
  timezone: string | null;
  /** SCHEDULER_ENABLED=false: nothing runs on its own, whatever the settings say. */
  disabledByEnv: boolean;
}

export interface CheckScheduleStatus extends CheckScheduleConfig {
  nextRuns: string[];
  running: boolean;
  runningSince: string | null;
  lastRun: {
    at: string;
    durationSeconds: number | null;
    checked: number | null;
    failed: number | null;
    error: string | null;
    trigger: CheckRunTrigger | null;
  } | null;
}

interface RunState {
  running: boolean;
  startedAt: string | null;
}

// Shared by the scheduler (started from instrumentation) and the API routes,
// which Next.js may load as separate module instances in the same process.
const RUN_STATE_KEY = Symbol.for("bumpt.checkSchedule.runState");
type GlobalWithRunState = typeof globalThis & { [RUN_STATE_KEY]?: RunState };

export function getRunState(): RunState {
  const g = globalThis as GlobalWithRunState;
  if (!g[RUN_STATE_KEY]) g[RUN_STATE_KEY] = { running: false, startedAt: null };
  return g[RUN_STATE_KEY];
}

export function schedulerDisabledByEnv(): boolean {
  return process.env.SCHEDULER_ENABLED === "false";
}

function configFrom(settings: Record<string, string>): CheckScheduleConfig {
  // The server clock as a last resort, so the page shows the times the server uses.
  const timezone =
    safeTimezone(settings.app_timezone || process.env.APP_TIMEZONE || process.env.TZ) ??
    safeTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone) ??
    null;
  const saved = settings[CHECK_SCHEDULE_KEYS.PATTERN];
  const env = process.env.CRON_SCHEDULE;
  let pattern = DEFAULT_CHECK_SCHEDULE;
  let source: CheckScheduleConfig["source"] = "default";
  if (saved && isValidPattern(saved, timezone)) {
    pattern = normalizePattern(saved);
    source = "settings";
  } else if (env && isValidPattern(env, timezone)) {
    pattern = normalizePattern(env);
    source = "env";
  }
  return {
    enabled: settings[CHECK_SCHEDULE_KEYS.ENABLED] !== "false",
    pattern,
    source,
    timezone,
    disabledByEnv: schedulerDisabledByEnv(),
  };
}

export async function getCheckScheduleConfig(): Promise<CheckScheduleConfig> {
  return configFrom(await getAllSettings());
}

function toNumber(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function getCheckScheduleStatus(): Promise<CheckScheduleStatus> {
  const settings = await getAllSettings();
  const config = configFrom(settings);
  const active = config.enabled && !config.disabledByEnv;
  const runs = active ? nextRuns(config.pattern, config.timezone, 3) ?? [] : [];
  const state = getRunState();
  const lastRunAt = settings[CHECK_SCHEDULE_KEYS.LAST_RUN_AT];
  const trigger = settings[CHECK_SCHEDULE_KEYS.LAST_RUN_TRIGGER];
  return {
    ...config,
    nextRuns: runs.map((d) => d.toISOString()),
    running: state.running,
    runningSince: state.running ? state.startedAt : null,
    lastRun: lastRunAt
      ? {
          at: lastRunAt,
          durationSeconds: toNumber(settings[CHECK_SCHEDULE_KEYS.LAST_RUN_DURATION]),
          checked: toNumber(settings[CHECK_SCHEDULE_KEYS.LAST_RUN_CHECKED]),
          failed: toNumber(settings[CHECK_SCHEDULE_KEYS.LAST_RUN_FAILED]),
          error: settings[CHECK_SCHEDULE_KEYS.LAST_RUN_ERROR] || null,
          trigger: trigger === "cron" || trigger === "settings" ? trigger : null,
        }
      : null,
  };
}

export async function recordCheckRun(run: {
  startedAt: Date;
  durationSeconds: number;
  checked: number | null;
  failed: number | null;
  error: string | null;
  trigger: CheckRunTrigger;
}): Promise<void> {
  await setMultipleSettings({
    [CHECK_SCHEDULE_KEYS.LAST_RUN_AT]: run.startedAt.toISOString(),
    [CHECK_SCHEDULE_KEYS.LAST_RUN_DURATION]: String(run.durationSeconds),
    [CHECK_SCHEDULE_KEYS.LAST_RUN_CHECKED]: run.checked === null ? "" : String(run.checked),
    [CHECK_SCHEDULE_KEYS.LAST_RUN_FAILED]: run.failed === null ? "" : String(run.failed),
    [CHECK_SCHEDULE_KEYS.LAST_RUN_ERROR]: run.error ?? "",
    [CHECK_SCHEDULE_KEYS.LAST_RUN_TRIGGER]: run.trigger,
  });
}
