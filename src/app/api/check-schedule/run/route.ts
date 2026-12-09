import { NextResponse } from "next/server";
import { withAuth } from "@/lib/middleware-auth";
import { getCheckScheduleStatus, getRunState } from "@/lib/check-schedule";
import { runAllChecks } from "@/lib/run-all-checks";

/**
 * "Run now" in Settings > General: starts a full run in the background and
 * answers at once. The page polls GET /api/check-schedule until it ends.
 */
export const POST = withAuth(
  async () => {
    if (getRunState().running) {
      return NextResponse.json({ error: "A check run is already in progress", ...(await getCheckScheduleStatus()) }, { status: 409 });
    }
    void runAllChecks("settings").catch((err) => console.error("[Checks] Run from the settings failed:", err));
    return NextResponse.json(await getCheckScheduleStatus(), { status: 202 });
  },
  { roles: ["SUPER_ADMIN"] }
);
