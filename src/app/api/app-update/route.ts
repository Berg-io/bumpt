import { NextResponse } from "next/server";
import { withAuth } from "@/lib/middleware-auth";
import { hasRole } from "@/lib/auth";
import { checkForAppUpdate, getAppUpdateStatus } from "@/lib/app-update";
import { setMultipleSettings, SETTING_KEYS } from "@/lib/settings";
import { logAudit } from "@/lib/audit";

/**
 * Whether a newer Bumpt version is published. Admins only: viewers cannot
 * upgrade, so they get a plain "nothing to show".
 */
export const GET = withAuth(async (_request, { user }) => {
  if (!hasRole(user.role, ["ADMIN"])) {
    return NextResponse.json({ updateAvailable: false });
  }
  return NextResponse.json(await getAppUpdateStatus());
});

/** Check now (button in Settings > General). */
export const POST = withAuth(
  async () => NextResponse.json(await checkForAppUpdate()),
  { roles: ["SUPER_ADMIN"] }
);

/** Settings > General: turn the daily check and the security banner on or off. */
export const PUT = withAuth(
  async (request, { user }) => {
    let body: { checkEnabled?: unknown; bannerEnabled?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid input data" }, { status: 400 });
    }
    const entries: Record<string, string> = {};
    if (typeof body.checkEnabled === "boolean") {
      entries[SETTING_KEYS.APP_UPDATE_CHECK_ENABLED] = String(body.checkEnabled);
    }
    if (typeof body.bannerEnabled === "boolean") {
      entries[SETTING_KEYS.APP_UPDATE_BANNER_ENABLED] = String(body.bannerEnabled);
    }
    if (Object.keys(entries).length === 0) {
      return NextResponse.json({ error: "No valid settings" }, { status: 400 });
    }

    const before = await getAppUpdateStatus();
    await setMultipleSettings(entries);
    await logAudit({
      action: "settings.updated",
      entityType: "settings",
      entityName: "App Settings",
      details: { keys: Object.keys(entries) },
      userId: user.id,
      userEmail: user.email,
    });

    // Turned on: check right away instead of waiting for the next daily run.
    const status =
      body.checkEnabled === true && !before.checkEnabled ? await checkForAppUpdate() : await getAppUpdateStatus();
    return NextResponse.json(status);
  },
  { roles: ["SUPER_ADMIN"] }
);
