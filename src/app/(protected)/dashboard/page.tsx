"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Monitor, RefreshCw } from "lucide-react";
import { Header } from "@/components/layout/header";
import { StatusOverview } from "@/components/dashboard/status-overview";
import { FilterBar } from "@/components/dashboard/filter-bar";
import { ItemsTable } from "@/components/dashboard/items-table";
import type { DecisionFields } from "@/components/dashboard/row-actions";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PaginationControls } from "@/components/ui/pagination-controls";
import { useTranslation } from "@/i18n/config";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import { useLicense } from "@/hooks/use-license";
import { exportToCsv } from "@/utils/csv";
import { isItemAtRisk, parseCveCount, getDisplayStatus } from "@/lib/item-classification";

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
  const [checkingAll, setCheckingAll] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const t = useTranslation();
  const { user } = useAuth();
  const readOnly = user?.role === "VIEWER";
  const { toast } = useToast();

  const patchItemInState = useCallback((patched: Partial<MonitoredItem> & { id: string }) => {
    setItems((prev) =>
      prev.map((item) => (item.id === patched.id ? { ...item, ...patched } : item))
    );
  }, []);

  const fetchItems = useCallback(async () => {
    setLoading(true);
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
    const interval = setInterval(fetchItems, 60000);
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
          patchItemInState(payload.item);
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
        fetchItems();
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
      acc[getDisplayStatus(item)] += 1;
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
                  <ItemsTable items={items} onRefresh={fetchItems} onItemPatched={patchItemInState} readOnly={readOnly} />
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
          </CardContent>
        </Card>
      </div>
    </>
  );
}
