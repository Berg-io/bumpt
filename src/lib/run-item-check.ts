import type { MonitoredItem } from "../../generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { checkItemVersion } from "@/lib/version-checkers";
import { logAudit } from "@/lib/audit";
import { publishCheckEvent } from "@/lib/check-events";
import { getDisplayStatus } from "@/lib/item-classification";

export interface CheckActor {
  id?: string;
  email: string;
}

/**
 * Audit details of a version check: installed version, latest before/after, and the status the
 * dashboard shows (vulnerable, end of life...) rather than the bare version status.
 */
export function checkAuditDetails(
  item: Pick<MonitoredItem, "currentVersion" | "latestVersion">,
  updatedItem: (Parameters<typeof getDisplayStatus>[0] & { currentVersion?: string | null }) | null,
  result: { latestVersion?: string | null; status: string; changed?: boolean },
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    installed: updatedItem?.currentVersion ?? item.currentVersion,
    previousLatest: item.latestVersion,
    newLatest: result.latestVersion,
    status: updatedItem ? getDisplayStatus(updatedItem) : result.status,
    changed: result.changed,
    ...extra,
  };
}

/**
 * Runs one version check with its audit entry and live events. Shared by "Check now"
 * and by the automatic check that follows a creation or a change of version.
 * Throws when the check fails (after logging it).
 */
export async function runItemCheck(item: MonitoredItem, actor: CheckActor) {
  publishCheckEvent({ type: "check_started", itemId: item.id, itemName: item.name });
  try {
    const result = await checkItemVersion(item);
    const updatedItem = await prisma.monitoredItem.findUnique({
      where: { id: item.id },
      include: { source: { select: { id: true, name: true, type: true } } },
    });

    await logAudit({
      action: "item.version_checked",
      entityType: "item",
      entityId: item.id,
      entityName: item.name,
      details: checkAuditDetails(item, updatedItem, result),
      userId: actor.id,
      userEmail: actor.email,
    });

    publishCheckEvent({
      type: "check_progress",
      itemId: item.id,
      itemName: item.name,
      status: result.status,
      item: updatedItem ?? undefined,
    });
    publishCheckEvent({ type: "check_done", itemId: item.id, itemName: item.name });
    return result;
  } catch (err) {
    publishCheckEvent({ type: "check_error", itemId: item.id, itemName: item.name, error: String(err) });
    await logAudit({
      action: "item.check_failed",
      entityType: "item",
      entityId: item.id,
      entityName: item.name,
      details: { error: String(err), checkMethod: item.checkMethod, sourceId: item.sourceId },
      userId: actor.id,
      userEmail: actor.email,
    });
    throw err;
  }
}

/** Fire-and-forget check, so a new or edited item is never left on stale data. */
export function checkItemSoon(itemId: string, actor: CheckActor): void {
  void (async () => {
    const item = await prisma.monitoredItem.findUnique({ where: { id: itemId } });
    if (!item?.sourceId) return;
    await runItemCheck(item, actor);
  })().catch(() => {
    // runItemCheck already recorded the failure on the item and in the audit log.
  });
}
