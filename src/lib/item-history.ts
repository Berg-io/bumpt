import { prisma } from "@/lib/prisma";

/**
 * Records a change of the installed version in the item's history (the "History" tab).
 * Called wherever the installed version changes: hand edit, agent report, "Mark as updated".
 */
export async function recordInstalledVersionChange(
  itemId: string,
  oldVersion: string | null | undefined,
  newVersion: string | null | undefined
): Promise<void> {
  const next = (newVersion ?? "").trim();
  const prev = (oldVersion ?? "").trim() || null;
  if (!next || next === prev) return;
  await prisma.versionLog
    .create({ data: { itemId, oldVersion: prev, newVersion: next } })
    .catch((error) => console.warn(`[History] ${itemId}: could not record ${prev} -> ${next}:`, error));
}
