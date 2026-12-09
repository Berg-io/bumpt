import { checkAuditDetails } from "@/lib/run-item-check";
import { prisma } from "@/lib/prisma";
import { checkItemVersion } from "@/lib/version-checkers";
import { logAudit } from "@/lib/audit";
import { recordNotification } from "@/lib/notifications";
import { getRunState, recordCheckRun, type CheckRunTrigger } from "@/lib/check-schedule";

export interface AllChecksResult {
  checked: number;
  results: Array<{ id: string; name: string; error?: string } & Record<string, unknown>>;
  timestamp: string;
}

/**
 * Checks every automatically checked item once: the scheduled run, and the
 * "Run now" button of Settings > General. Only one run at a time: returns
 * null when one is already going on.
 */
export async function runAllChecks(trigger: CheckRunTrigger): Promise<AllChecksResult | null> {
  const state = getRunState();
  if (state.running) return null;
  const startedAt = new Date();
  state.running = true;
  state.startedAt = startedAt.toISOString();

  // The cron endpoint keeps its audit wording; a run from the settings is a manual one.
  const auditTrigger = trigger === "cron" ? "cron" : "manual_bulk";
  const results: AllChecksResult["results"] = [];
  let runError: string | null = null;

  try {
    const items = await prisma.monitoredItem.findMany({
      where: {
        OR: [
          { checkMethod: { not: "manual" } },
          { sourceId: { not: null } },
        ],
      },
    });

    for (const item of items) {
      try {
        const result = await checkItemVersion(item);
        results.push({ id: item.id, name: item.name, ...result });
        const updatedItem = await prisma.monitoredItem.findUnique({ where: { id: item.id } });

        await logAudit({
          action: "item.version_checked",
          entityType: "item",
          entityId: item.id,
          entityName: item.name,
          details: checkAuditDetails(item, updatedItem, result, { trigger: auditTrigger }),
        });
      } catch (err) {
        results.push({ id: item.id, name: item.name, error: String(err) });

        await logAudit({
          action: "item.check_failed",
          entityType: "item",
          entityId: item.id,
          entityName: item.name,
          details: { error: String(err), trigger: auditTrigger },
        });
      }
    }

    // One notification per run that had failures, not one per item.
    const failed = results.filter((result): result is { id: string; name: string; error: string } => "error" in result);
    if (failed.length > 0) {
      await recordNotification({
        type: "check_failed",
        severity: "warning",
        data: {
          count: failed.length,
          total: results.length,
          items: failed.slice(0, 5).map((result) => ({ id: result.id, name: result.name })),
        },
      });
    }

    return { checked: results.length, results, timestamp: new Date().toISOString() };
  } catch (err) {
    runError = err instanceof Error ? err.message : String(err);
    throw err;
  } finally {
    state.running = false;
    state.startedAt = null;
    await recordCheckRun({
      startedAt,
      durationSeconds: Math.round((Date.now() - startedAt.getTime()) / 1000),
      checked: runError ? null : results.length,
      failed: runError ? null : results.filter((r) => "error" in r).length,
      error: runError,
      trigger,
    }).catch((err) => console.error("[Checks] Could not record the run:", err));
  }
}
