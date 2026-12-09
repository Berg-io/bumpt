import { randomBytes } from "crypto";
import { Cron } from "croner";
import { DEFAULT_CHECK_SCHEDULE } from "@/lib/check-schedule-utils";
import { getCheckScheduleConfig, schedulerDisabledByEnv, type CheckScheduleConfig } from "@/lib/check-schedule";

/**
 * Built-in scheduler, started once per server process from instrumentation.ts.
 *
 * It replaces the Ofelia container, which needed the Docker socket (root
 * access to the host) only to run `wget` inside the app container. Jobs call
 * the existing cron endpoints over loopback with CRON_SECRET, so the routes,
 * their audit logs and their webhooks stay exactly the same.
 *
 * Patterns use the 6-field format already documented for CRON_SCHEDULE
 * (seconds first): "0 0 *\/6 * * *" = every 6 hours.
 *
 * The version checks follow the schedule saved in Settings > General
 * (see check-schedule.ts) and are rescheduled live when it changes.
 */

const DEFAULT_REPORTS_SCHEDULE = "0 0 * * * *";
const DEFAULT_APP_UPDATE_SCHEDULE = "0 17 7 * * *";
/** First check for a new Bumpt version shortly after startup, once the server answers. */
const APP_UPDATE_STARTUP_DELAY_MS = 2 * 60 * 1000;

const INSECURE_CRON_SECRETS = new Set([
  "",
  "change-this-to-a-secure-random-string-in-production",
  "please-change-this-cron-secret",
]);

const STATE_KEY = Symbol.for("bumpt.scheduler.state");
interface SchedulerState {
  started: boolean;
  checkJob: Cron | null;
}
type GlobalWithScheduler = typeof globalThis & { [STATE_KEY]?: SchedulerState };

// Kept on globalThis: the settings API routes reschedule the checks, and
// Next.js may load them as a module instance separate from instrumentation's.
function state(): SchedulerState {
  const g = globalThis as GlobalWithScheduler;
  if (!g[STATE_KEY]) g[STATE_KEY] = { started: false, checkJob: null };
  return g[STATE_KEY];
}

function ensureCronSecret(): string {
  const current = process.env.CRON_SECRET ?? "";
  if (INSECURE_CRON_SECRETS.has(current)) {
    // Only this process calls the cron endpoints now: a random per-process
    // secret is enough and the published default can no longer be used.
    process.env.CRON_SECRET = randomBytes(32).toString("hex");
  }
  return process.env.CRON_SECRET as string;
}

async function callCronEndpoint(path: string, label: string): Promise<void> {
  const port = process.env.PORT || "3000";
  const startedAt = Date.now();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
      signal: AbortSignal.timeout(60 * 60 * 1000),
    });
    if (res.status === 404) return; // endpoint not shipped in this edition
    const seconds = Math.round((Date.now() - startedAt) / 1000);
    if (res.status === 409) {
      console.log(`[Scheduler] ${label} skipped: a run is already going on`);
      return;
    }
    if (!res.ok) {
      console.error(`[Scheduler] ${label} failed: HTTP ${res.status} after ${seconds}s`);
      return;
    }
    console.log(`[Scheduler] ${label} done in ${seconds}s`);
  } catch (err) {
    console.error(`[Scheduler] ${label} failed:`, err instanceof Error ? err.message : err);
  }
}

/**
 * (Re)creates the version check job from the saved schedule. Called at
 * startup and whenever the schedule or the app timezone changes.
 */
export async function applyCheckSchedule(): Promise<void> {
  const s = state();
  if (!s.started || schedulerDisabledByEnv()) return;

  let config: CheckScheduleConfig;
  try {
    config = await getCheckScheduleConfig();
  } catch (err) {
    // Database not reachable yet: keep the environment schedule.
    console.error("[Scheduler] Could not read the check schedule:", err instanceof Error ? err.message : err);
    config = {
      enabled: true,
      pattern: process.env.CRON_SCHEDULE || DEFAULT_CHECK_SCHEDULE,
      source: process.env.CRON_SCHEDULE ? "env" : "default",
      timezone: null,
      disabledByEnv: false,
    };
  }

  s.checkJob?.stop();
  s.checkJob = null;
  if (!config.enabled) {
    console.log("[Scheduler] Version checks: turned off in the settings");
    return;
  }
  s.checkJob = schedule(config.pattern, "Version checks", "/api/cron/check", config.timezone);
}

function schedule(pattern: string, label: string, path: string, timezone?: string | null): Cron | null {
  try {
    const job = new Cron(pattern, { protect: true, timezone: timezone ?? undefined }, () => callCronEndpoint(path, label));
    const next = job.nextRun();
    console.log(
      `[Scheduler] ${label}: "${pattern}"${timezone ? ` (${timezone})` : ""}${next ? `, next run ${next.toISOString()}` : ""}`
    );
    return job;
  } catch (err) {
    console.error(`[Scheduler] Invalid schedule for ${label} ("${pattern}"):`, err instanceof Error ? err.message : err);
    return null;
  }
}

export function startScheduler(): void {
  const s = state();
  if (s.started) return;
  s.started = true;

  if (schedulerDisabledByEnv()) {
    console.log("[Scheduler] Disabled (SCHEDULER_ENABLED=false)");
    return;
  }

  ensureCronSecret();
  void applyCheckSchedule();
  schedule(process.env.REPORTS_SCHEDULE || DEFAULT_REPORTS_SCHEDULE, "Scheduled reports", "/api/cron/reports");

  if (process.env.APP_UPDATE_CHECK === "false") {
    console.log("[Scheduler] New version check disabled (APP_UPDATE_CHECK=false)");
    return;
  }
  schedule(process.env.APP_UPDATE_SCHEDULE || DEFAULT_APP_UPDATE_SCHEDULE, "New version check", "/api/cron/app-update");
  setTimeout(() => void callCronEndpoint("/api/cron/app-update", "New version check (startup)"), APP_UPDATE_STARTUP_DELAY_MS).unref?.();
}
