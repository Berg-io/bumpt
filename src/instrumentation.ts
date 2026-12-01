/**
 * Next.js calls register() once when the server starts.
 * The built-in scheduler only runs in the Node.js runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScheduler } = await import("@/lib/scheduler");
    startScheduler();
    // The CVE lookup queue is kept in the database: this process works through
    // it whatever queued the lookups (scheduler, manual checks, MCP server).
    import("@/lib/cve-enrichment")
      .then(({ startCveCollection }) => startCveCollection())
      .catch((err) => console.error("[CVE Enrichment] Could not start the lookup queue:", err));
    if (process.env.SCHEDULER_ENABLED !== "false") {
      // After an update of CVE matching, look up again the items checked with
      // the older matching, and the items left unknown, without waiting for
      // the next scheduled check.
      setTimeout(() => {
        import("@/lib/cve-enrichment")
          .then(async ({ refreshOutdatedCveLookups, requeueIncompleteCveLookups }) => {
            await refreshOutdatedCveLookups();
            await requeueIncompleteCveLookups();
          })
          .catch((err) => console.error("[CVE Enrichment] Startup refresh failed:", err));
      }, 60_000);
    }
  }
}
