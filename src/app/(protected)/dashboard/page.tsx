"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Bug, Monitor, Package, RefreshCw, Search } from "lucide-react";
import { Header } from "@/components/layout/header";
import { StatusOverview } from "@/components/dashboard/status-overview";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { ItemsTable } from "@/components/dashboard/items-table";
import { VulnerabilitiesTable } from "@/components/dashboard/vulnerabilities-table";
import { MachinesTable } from "@/components/dashboard/machines-table";
import { cn } from "@/utils/cn";
import type { DecisionFields } from "@/components/dashboard/row-actions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { useTranslation } from "@/i18n/config";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import { useLicense } from "@/hooks/use-license";
import { exportToCsv } from "@/utils/csv";
import { isItemAtRisk, parseCveCount, getDisplayStatus, isAwaitingFirstCheck } from "@/lib/item-classification";

interface MonitoredItem extends DecisionFields {
  id: string;
  name: string;
  userNote?: string | null;
  type: string;
  currentVersion: string | null;
  latestVersion: string | null;
  checkMethod: string;
  status: string;
  lastChecked: string | null;
  sourceId?: string | null;
  lastCheckError?: string | null;
  releaseNotes?: string | null;
  cves?: string | null;
  eolDate?: string | null;
  isLts?: boolean | null;
  tags?: string | string[] | null;
  externalScore?: number | null;
  externalSeverity?: string | null;
  internalScore?: number | null;
  internalSeverity?: string | null;
  securityState?: string | null;
  source?: { id: string; name: string; type: string } | null;
}

type DashboardView = "software" | "vulns" | "machines";

export default function DashboardPage() {
  const [items, setItems] = useState<MonitoredItem[]>([]);
  // All monitored items, unfiltered: the counters always describe the whole fleet.
  const [allItems, setAllItems] = useState<MonitoredItem[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState<number | "all">(25);
  const [selectedPageSize, setSelectedPageSize] = useState<number | "all" | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterType, setFilterType] = useState("");
  const [filterOrigin, setFilterOrigin] = useState("");
  const { license } = useLicense();
  const agentsAvailable = !!license?.valid && license.edition === "professional";
  const [filterStatus, setFilterStatus] = useState("");
  const [search, setSearch] = useState("");
  // "software": one row per item; "vulns": one row per open CVE.
  const [view, setView] = useState<DashboardView>("software");
  const [expandItemId, setExpandItemId] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("view");
    if (requested === "vulns" || requested === "machines") setView(requested);
    const item = params.get("item");
    if (item) setExpandItemId(item);
  }, []);
  const switchView = (next: DashboardView) => {
    setView(next);
    const url = new URL(window.location.href);
    if (next !== "software") url.searchParams.set("view", next);
    else url.searchParams.delete("view");
    url.searchParams.delete("item");
    window.history.replaceState(null, "", url);
  };
  /** From the CVE or machine view: back to the software list with that item unfolded. */
  const openItem = (id: string) => {
    const target = allItems.find((i) => i.id === id);
    setSearch(target?.name ?? "");
    setPage(1);
    setExpandItemId(id);
    switchView("software");
  };
  const [checkingAll, setCheckingAll] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const t = useTranslation();
  const { user } = useAuth();
  const readOnly = user?.role === "VIEWER";
  const { toast } = useToast();

  const itemsRef = useRef<MonitoredItem[]>([]);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => () => {
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
  }, []);

  const patchItemInState = useCallback((patched: Partial<MonitoredItem> & { id: string }) => {
    const apply = (prev: MonitoredItem[]) =>
      prev.map((item) => (item.id === patched.id ? { ...item, ...patched } : item));
    setItems(apply);
    // The counters at the top are computed from allItems: patch it too, or they stay stale
    // after a check until the page is reloaded (the CVE lookups finish after "check done").
    setAllItems(apply);
  }, []);

  /** silent: refresh in place, without the spinner that would fold the open bands. */
  const fetchItems = useCallback(async (options?: { silent?: boolean }) => {
    if (!options?.silent) setLoading(true);
    const params = new URLSearchParams();
    if (filterType) params.set("type", filterType);
    if (filterOrigin) params.set("origin", filterOrigin);
    if (filterStatus === "at_risk") {
      params.set("riskState", "at_risk");
    } else if (filterStatus) {
      params.set("displayStatus", filterStatus);
    }
    if (search) params.set("search", search);
    params.set("monitoringEnabled", "true");
    params.set("page", String(page));
    if (selectedPageSize !== null) params.set("pageSize", String(selectedPageSize));

    try {
      const [res, allRes] = await Promise.all([
        fetch(`/api/items?${params}`),
        fetch("/api/items?monitoringEnabled=true&pageSize=all"),
      ]);
      if (allRes.ok) {
        const allData = await allRes.json();
        setAllItems(Array.isArray(allData.data) ? allData.data : []);
      }
      if (res.ok) {
        const data = await res.json();
        setItems(data.data);
        setTotal(typeof data.total === "number" ? data.total : 0);
        setPage(typeof data.page === "number" ? data.page : 1);
        const resolvedPageSize = data.pageSize === "all" ? "all" : Number(data.pageSize || 25);
        setPageSize(resolvedPageSize);
        if (selectedPageSize === null) setSelectedPageSize(resolvedPageSize);
      }
    } catch {
      // silently fail
    } finally {
      setLoading(false);
    }
  }, [filterType, filterOrigin, filterStatus, search, page, selectedPageSize]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  useEffect(() => {
    setPage(1);
  }, [filterType, filterOrigin, filterStatus, search]);

  useEffect(() => {
    const interval = setInterval(() => fetchItems({ silent: true }), 60000);
    return () => clearInterval(interval);
  }, [fetchItems]);

  useEffect(() => {
    const eventSource = new EventSource("/api/items/check-stream");

    const onCheckStarted = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { total?: number };
        if (typeof payload.total === "number") {
          setCheckingAll(true);
        }
      } catch {
        // Ignore malformed stream payloads.
      }
    };

    const onCheckProgress = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { item?: MonitoredItem };
        if (payload.item?.id) {
          const patched = payload.item;
          const before = itemsRef.current.find((item) => item.id === patched.id);
          patchItemInState(patched);
          // The event carries the item without its CVE summary: when a CVE
          // lookup changed the CVE set, the list is loaded again (debounced).
          if (before && "cves" in patched && (before.cves ?? null) !== (patched.cves ?? null)) {
            if (refreshTimer.current) clearTimeout(refreshTimer.current);
            refreshTimer.current = setTimeout(() => fetchItems({ silent: true }), 1500);
          }
        }
      } catch {
        // Ignore malformed stream payloads.
      }
    };

    const onCheckDone = (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data) as { total?: number };
        if (typeof payload.total === "number") {
          setCheckingAll(false);
        }
      } catch {
        // Keep UI resilient if event payload is malformed.
      } finally {
        // Debounced like the progress refresh: several "done" events in a row load the list once.
        if (refreshTimer.current) clearTimeout(refreshTimer.current);
        refreshTimer.current = setTimeout(() => fetchItems({ silent: true }), 800);
      }
    };

    eventSource.addEventListener("check_started", onCheckStarted);
    eventSource.addEventListener("check_progress", onCheckProgress);
    eventSource.addEventListener("check_done", onCheckDone);

    return () => {
      eventSource.removeEventListener("check_started", onCheckStarted);
      eventSource.removeEventListener("check_progress", onCheckProgress);
      eventSource.removeEventListener("check_done", onCheckDone);
      eventSource.close();
    };
  }, [fetchItems, patchItemInState]);

  const displayCounts = allItems.reduce(
    (acc, item) => {
      // Not checked yet: no status to count (it would otherwise show as "up to date").
      if (!isAwaitingFirstCheck(item)) acc[getDisplayStatus(item)] += 1;
      return acc;
    },
    { up_to_date: 0, outdated: 0, critical: 0, end_of_life: 0, check_failed: 0 }
  );

  const counts = {
    up_to_date: displayCounts.up_to_date,
    outdated: displayCounts.outdated,
    at_risk: displayCounts.critical + displayCounts.end_of_life,
    check_failed: displayCounts.check_failed,
    total: allItems.length,
    totalVulnerabilities: allItems.reduce((sum, item) => sum + parseCveCount(item.cves), 0),
    severityBreakdown: allItems.reduce(
      (acc, item) => {
        const severity = item.internalSeverity ?? item.externalSeverity;
        if (severity === "critical" || severity === "high" || severity === "medium" || severity === "low") {
          acc[severity] += 1;
        } else if (isItemAtRisk(item)) {
          acc.critical += 1;
        }
        return acc;
      },
      { critical: 0, high: 0, medium: 0, low: 0 }
    ),
  };

  const handleStatusFilter = (status: string | null) => {
    setFilterStatus(status || "");
    setPage(1);
  };

  const handlePageSizeChange = (value: string) => {
    const next = value === "all" ? "all" : Number(value);
    setSelectedPageSize(next);
    setPage(1);
  };

  const handlePrint = () => {
    document.body.classList.add("printing-table");
    window.print();
    document.body.classList.remove("printing-table");
  };

  const handleExportCsv = () => {
    const columns = [
      { key: "name", label: t.items.name },
      { key: "currentVersion", label: t.items.currentVersion },
      { key: "latestVersion", label: t.items.latestVersion },
      { key: "status", label: t.items.status },
      { key: "internalScore", label: "BPT" },
      { key: "externalScore", label: "External" },
      { key: "lastChecked", label: t.items.lastChecked },
    ];
    const date = new Date().toISOString().slice(0, 10);
    exportToCsv(items, columns, `dashboard-export-${date}.csv`);
  };

  const handleCheckAll = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setCheckingAll(true);
    try {
      const res = await fetch("/api/items/check-all", {
        method: "POST",
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        toast(t.dashboard.checkAllDone.replace("{count}", String(data.checked)), "success");
        fetchItems();
      } else {
        toast(t.common.error, "error");
      }
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        toast(t.dashboard.checkAllCancelled ?? "Cancelled", "info");
        fetchItems();
      } else {
        toast(t.common.error, "error");
      }
    } finally {
      abortRef.current = null;
      setCheckingAll(false);
    }
  };

  const handleCancelCheckAll = () => {
    abortRef.current?.abort();
  };

  return (
    <>
      <Header
        title={t.dashboard.title}
        actions={
          <div className="flex items-center gap-2">
            {checkingAll ? (
              <Button
                onClick={handleCancelCheckAll}
                size="sm"
                variant="secondary"
                aria-busy="true"
              >
                <RefreshCw className="animate-spin" />
                {t.dashboard.cancelCheckAll ?? "Cancel"}
              </Button>
            ) : readOnly ? null : (
              <Button
                onClick={handleCheckAll}
                size="sm"
                variant="secondary"
                disabled={items.length === 0}
              >
                <RefreshCw />
                {t.dashboard.checkAll}
              </Button>
            )}
            <Link
              href="/overview"
              className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-control-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              title={t.dashboard.fullscreen}
            >
              <Monitor className="h-4 w-4" />
            </Link>
          </div>
        }
      />
      <div className="flex-1 space-y-6 p-4 lg:p-8">
        <StatusOverview
          counts={counts}
          onFilterStatus={handleStatusFilter}
          activeStatus={filterStatus || null}
        />

        <Card>
          <CardContent className="p-0">
            <div className="flex flex-wrap items-center gap-3 px-4 pt-4 lg:px-6 lg:pt-6">
              <div role="tablist" aria-label={t.vulnDetail.viewLabel} className="inline-flex rounded-lg border bg-background p-0.5">
                {([
                  ["software", Package, t.vulnDetail.viewSoftware],
                  ["vulns", Bug, t.vulnDetail.viewVulns],
                  // Machines come from collection agents (Professional edition).
                  ...(agentsAvailable ? ([["machines", Monitor, t.vulnDetail.viewMachines]] as const) : []),
                ] as const).map(([key, Icon, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={view === key}
                    onClick={() => switchView(key)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors",
                      view === key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>
              {view !== "software" && (
                <div className="relative w-full sm:ml-auto sm:w-72">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={t.vulnDetail.cveSearch}
                    className="h-9 w-full rounded-md border bg-background pl-8 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              )}
            </div>
            {view !== "software" ? (
              <div className="pb-3 pt-4">
                {view === "vulns" ? (
                  <VulnerabilitiesTable search={search} onOpenItem={openItem} />
                ) : (
                  <MachinesTable search={search} onOpenItem={openItem} />
                )}
              </div>
            ) : (
            <>
            <div className="p-4 lg:p-6">
              <FilterBar
                type={filterType}
                status={filterStatus}
                search={search}
                onTypeChange={(value) => {
                  setFilterType(value);
                  setPage(1);
                }}
                onStatusChange={(value) => handleStatusFilter(value || null)}
                onSearchChange={(value) => {
                  setSearch(value);
                  setPage(1);
                }}
                onExportCsv={handleExportCsv}
                onPrint={handlePrint}
                origin={filterOrigin}
                onOriginChange={agentsAvailable ? (value) => { setFilterOrigin(value); setPage(1); } : undefined}
              />
            </div>
            {loading ? (
              <div className="flex justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              </div>
            ) : (
              <div className="space-y-3">
                <div id="printable-table" className="w-full">
                  <ItemsTable
                    items={items}
                    onRefresh={fetchItems}
                    onItemPatched={patchItemInState}
                    readOnly={readOnly}
                    initialExpandedId={expandItemId}
                  />
                </div>
                <PaginationControls
                  page={page}
                  pageSize={pageSize}
                  totalItems={total}
                  onPageChange={setPage}
                  onPageSizeChange={(next) => {
                    handlePageSizeChange(String(next));
                  }}
                />
              </div>
            )}
            </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
