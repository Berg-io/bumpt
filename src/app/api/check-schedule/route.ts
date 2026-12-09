import { NextResponse } from "next/server";
import { withAuth } from "@/lib/middleware-auth";
import { setMultipleSettings } from "@/lib/settings";
import { logAudit } from "@/lib/audit";
import { CHECK_SCHEDULE_KEYS, getCheckScheduleStatus } from "@/lib/check-schedule";
import { isValidPattern, normalizePattern } from "@/lib/check-schedule-utils";
import { applyCheckSchedule } from "@/lib/scheduler";

/** Settings > General: schedule of the automatic checks, next runs and last run. */
export const GET = withAuth(async () => NextResponse.json(await getCheckScheduleStatus()), { roles: ["SUPER_ADMIN"] });

/** Turns the automatic checks on or off and changes their schedule, without a restart. */
export const PUT = withAuth(
  async (request, { user }) => {
    let body: { enabled?: unknown; pattern?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid input data" }, { status: 400 });
    }

    const before = await getCheckScheduleStatus();
    const entries: Record<string, string> = {};
    if (typeof body.enabled === "boolean") {
      entries[CHECK_SCHEDULE_KEYS.ENABLED] = String(body.enabled);
    }
    if (typeof body.pattern === "string") {
      const pattern = normalizePattern(body.pattern);
      if (pattern.length > 120 || !isValidPattern(pattern, before.timezone)) {
        return NextResponse.json({ error: "Invalid schedule" }, { status: 400 });
      }
      entries[CHECK_SCHEDULE_KEYS.PATTERN] = pattern;
    }
    if (Object.keys(entries).length === 0) {
      return NextResponse.json({ error: "No valid settings" }, { status: 400 });
    }

    await setMultipleSettings(entries);
    await applyCheckSchedule();
    await logAudit({
      action: "settings.updated",
      entityType: "settings",
      entityName: "Check schedule",
      details: {
        keys: Object.keys(entries),
        ...(entries[CHECK_SCHEDULE_KEYS.PATTERN] && { from: before.pattern, to: entries[CHECK_SCHEDULE_KEYS.PATTERN] }),
        ...(entries[CHECK_SCHEDULE_KEYS.ENABLED] && { enabled: body.enabled }),
      },
      userId: user.id,
      userEmail: user.email,
    });

    return NextResponse.json(await getCheckScheduleStatus());
  },
  { roles: ["SUPER_ADMIN"] }
);
