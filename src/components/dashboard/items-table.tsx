"use client";

import { Fragment, useState, useMemo, useEffect } from "react";
import {
  Package,
  Server,
  Container,
  Globe,
  FileText,
  Shield,
  AlertTriangle,
  Cpu,
  Puzzle,
  BookOpen,
  Database,
  Network,
  Smartphone,
  Monitor,
  AppWindow,
  HardDrive,
  Cog,
  Wifi,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Loader2,
  ChevronRight,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/status-badge";
import { Tag, ScoreChip } from "@/components/ui/tag";
import { ItemDetailPanel } from "@/components/dashboard/item-detail-panel";
import { CveCountChip, KevBadge, fill } from "@/components/dashboard/vuln-ui";
import type { PriorityLevel } from "@/lib/vulnerabilities";
import { useTranslation, useLocale, getHtmlLang, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/utils/cn";
import { hasNewerVersion } from "@/lib/version-utils";
import { getDisplayStatus, getDisplayStatusOrder, isAwaitingFirstCheck, parseCveCount } from "@/lib/item-classification";
import { useAuth } from "@/hooks/use-auth";
import {
  AcceptRiskDialog,
  DecisionPills,
  RemediationDialog,
  RowActionsMenu,
  buildRowMenuGroups,
  type DecisionFields,
} from "@/components/dashboard/row-actions";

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
  internalScore?: number | null;
  internalSeverity?: string | null;
  externalScore?: number | null;
  externalSeverity?: string | null;
  securityState?: string | null;
  vulnSummary?: {
    openCves: number;
    topPriority: PriorityLevel | null;
    kev: boolean;
    overdue: number;
    hostCount: number;
    affectedHosts: number;
  } | null;
}

interface ItemsTableProps {
  items: MonitoredItem[];
  onRefresh: () => void;
  /** Updates one row in place after a decision, without refetching the whole list. */
  onItemPatched?: (item: Partial<MonitoredItem> & { id: string }) => void;
  /** Read-only users (VIEWER) do not get the row actions menu. */
  readOnly?: boolean;
  /** Item to unfold on load (shared link /dashboard?item=…). */
  initialExpandedId?: string | null;
}

const typeIcons: Record<string, React.ReactNode> = {
  software: <Package className="h-4 w-4" />,
  system: <Server className="h-4 w-4" />,
  docker: <Container className="h-4 w-4" />,
  service: <Globe className="h-4 w-4" />,
  firmware: <Cpu className="h-4 w-4" />,
  plugin: <Puzzle className="h-4 w-4" />,
  library: <BookOpen className="h-4 w-4" />,
  database: <Database className="h-4 w-4" />,
  network: <Network className="h-4 w-4" />,
  mobile_app: <Smartphone className="h-4 w-4" />,
  desktop_app: <Monitor className="h-4 w-4" />,
  web_app: <AppWindow className="h-4 w-4" />,
  os: <HardDrive className="h-4 w-4" />,
  driver: <Cog className="h-4 w-4" />,
  iot: <Wifi className="h-4 w-4" />,
};


function parseTags(tags: string | string[] | null | undefined): string[] {
  if (!tags) return [];
  if (Array.isArray(tags)) return tags;
  try { const arr = JSON.parse(tags); return Array.isArray(arr) ? arr : []; } catch { return []; }
}

function isEolPast(eolDate: string | null | undefined): boolean {
  if (!eolDate || eolDate === "false") return false;
  if (eolDate === "true") return true;
  const d = new Date(eolDate);
  return !isNaN(d.getTime()) && d < new Date();
}

type SortKey = "name" | "versions" | "status" | "risk" | "lastChecked";
type SortDir = "asc" | "desc";

function compareItems(a: MonitoredItem, b: MonitoredItem, key: SortKey, dir: SortDir): number {
  let cmp = 0;
  switch (key) {
    case "name":
      cmp = a.name.localeCompare(b.name);
      break;
    case "versions":
      cmp = (a.currentVersion ?? "").localeCompare(b.currentVersion ?? "");
      if (cmp === 0) {
        cmp = (a.latestVersion ?? "").localeCompare(b.latestVersion ?? "");
      }
      break;
    case "status":
      cmp = getDisplayStatusOrder(a) - getDisplayStatusOrder(b);
      if (cmp === 0) {
        const aBpt = typeof a.internalScore === "number" ? a.internalScore : -1;
        const bBpt = typeof b.internalScore === "number" ? b.internalScore : -1;
        cmp = bBpt - aBpt;
      }
      if (cmp === 0) {
        cmp = parseCveCount(b.cves) - parseCveCount(a.cves);
      }
      if (cmp === 0) {
        cmp = a.name.localeCompare(b.name);
      }
      break;
    case "lastChecked": {
      const da = a.lastChecked ? new Date(a.lastChecked).getTime() : 0;
      const db = b.lastChecked ? new Date(b.lastChecked).getTime() : 0;
      cmp = da - db;
      break;
    }
    case "risk": {
      const aRisk = typeof a.internalScore === "number" ? a.internalScore : (a.externalScore ?? -1);
      const bRisk = typeof b.internalScore === "number" ? b.internalScore : (b.externalScore ?? -1);
      cmp = aRisk - bRisk;
      break;
    }
  }
  return dir === "asc" ? cmp : -cmp;
}

export function ItemsTable({ items, onRefresh, onItemPatched, readOnly = false, initialExpandedId = null }: ItemsTableProps) {
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [riskDialogItem, setRiskDialogItem] = useState<MonitoredItem | null>(null);
  const [remediationDialogItem, setRemediationDialogItem] = useState<MonitoredItem | null>(null);
  const { user } = useAuth();
  // The table (xl and up) and the cards (below) are both in the DOM: only the visible one mounts the panel.
  const [isDesktop, setIsDesktop] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  // Rows unfolded under the table line (several can be open to compare).
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initialExpandedId ? [initialExpandedId] : []));
  useEffect(() => {
    if (!initialExpandedId) return;
    setExpanded((prev) => new Set(prev).add(initialExpandedId));
    const el = document.querySelector(`[data-row-id="${CSS.escape(initialExpandedId)}"]`);
    el?.scrollIntoView({ block: "center" });
  }, [initialExpandedId]);
  const toggleRow = (id: string, open?: boolean) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      const shouldOpen = open ?? !next.has(id);
      if (shouldOpen) next.add(id);
      else next.delete(id);
      return next;
    });
  const openDetails = (id: string) => {
    toggleRow(id, true);
    requestAnimationFrame(() => {
      document.querySelector(`[data-row-id="${CSS.escape(id)}"]:not([hidden])`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
  };
  /** Enter/Space unfolds, Escape folds, arrows move between rows. */
  const rowKeyDown = (e: React.KeyboardEvent<HTMLElement>, id: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggleRow(id);
    } else if (e.key === "Escape") {
      toggleRow(id, false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const rows = [...(e.currentTarget.closest("table, ul")?.querySelectorAll<HTMLElement>("[data-row-id]") ?? [])];
      const index = rows.indexOf(e.currentTarget);
      rows[index + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    }
  };
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const t = useTranslation();
  const { locale } = useLocale();
  const dateSettings = useDateSettings();
  const { toast } = useToast();

  const sortedItems = useMemo(() => {
    if (!sortKey) return items;
    return [...items].sort((a, b) => compareItems(a, b, sortKey, sortDir));
  }, [items, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  const handleCheck = async (id: string) => {
    setCheckingId(id);
    const item = items.find((i) => i.id === id);
    const itemName = item?.name ?? id;
    try {
      const res = await fetch(`/api/items/${id}/check`, { method: "POST" });
      if (res.ok) {
        toast(`${itemName}: ${t.dashboard.checkNow} ✓`, "success");
        onRefresh();
      } else {
        const data = await res.json();
        toast(`${itemName}: ${data.error || t.dashboard.checkFailed}`, "error");
      }
    } catch {
      toast(`${itemName}: ${t.common.networkError}`, "error");
    } finally {
      setCheckingId(null);
    }
  };

  const handleAcknowledge = async (id: string) => {
    try {
      const res = await fetch(`/api/items/${id}/acknowledge`, { method: "POST" });
      if (res.ok) {
        toast(t.dashboard.acknowledge, "success");
        onRefresh();
      } else {
        const data = await res.json();
        toast(data.error || t.common.error, "error");
      }
    } catch {
      toast(t.common.networkError, "error");
    }
  };

  /** Calls a decision endpoint, patches the row with the answer and shows a toast. */
  const sendDecision = async (
    id: string,
    path: "risk-acceptance" | "remediation",
    method: "POST" | "DELETE",
    successMessage: string,
    body?: unknown
  ): Promise<boolean> => {
    try {
      const res = await fetch(`/api/items/${id}/${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(data.error || t.common.error, "error");
        return false;
      }
      toast(successMessage, "success");
      if (onItemPatched) onItemPatched({ ...data, id });
      else onRefresh();
      return true;
    } catch {
      toast(t.common.networkError, "error");
      return false;
    }
  };

  const menuFor = (item: MonitoredItem) => (
    <RowActionsMenu
      itemName={item.name}
      groups={buildRowMenuGroups({
        item,
        t,
        onCheck: () => handleCheck(item.id),
        onAcknowledge: () => handleAcknowledge(item.id),
        onAcceptRisk: () => setRiskDialogItem(item),
        onRevokeRisk: () => sendDecision(item.id, "risk-acceptance", "DELETE", t.rowActions.riskRevokedToast),
        onRemediation: () => setRemediationDialogItem(item),
        onCloseRemediation: () => sendDecision(item.id, "remediation", "DELETE", t.rowActions.remediationClosedToast),
        onDetails: () => openDetails(item.id),
      })}
    />
  );

  /** While a manual check runs, the status pill says so (no spinning icon in the actions column). */
  const statusPill = (item: MonitoredItem, displayStatus: ReturnType<typeof getDisplayStatus>, className?: string) =>
    checkingId === item.id || isAwaitingFirstCheck(item) ? (
      <span
        className={cn(
          "inline-flex h-6 items-center gap-1.5 rounded-full border border-st-neutral-border bg-st-neutral-bg px-2 text-xs font-medium text-st-neutral",
          className
        )}
        aria-live="polite"
      >
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        {checkingId === item.id ? t.rowActions.checking : t.dashboard.awaitingFirstCheck}
      </span>
    ) : (
      <StatusBadge
        status={displayStatus}
        label={statusLabel(displayStatus)}
        className={className}
        title={item.lastCheckError ? `${t.dashboard.checkFailed}: ${item.lastCheckError}` : undefined}
      />
    );

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return t.dashboard.neverChecked;
    return formatAppDate(dateStr, dateSettings);
  };

  const statusLabel = (status: string) => {
    if (status === "critical") return t.items.statuses.critical;
    if (status === "end_of_life") return t.itemDetail.eolReached;
    if (status === "check_failed") return t.dashboard.checkFailed;
    return t.items.statuses[status as keyof typeof t.items.statuses] || status;
  };

  const severityLabel = (severity: string | null | undefined) => {
    if (!severity) return t.dashboard.notAvailable;
    if (severity === "critical") return t.itemDetail.bptCritical;
    if (severity === "high") return t.itemDetail.bptHigh;
    if (severity === "medium") return t.itemDetail.bptMedium;
    if (severity === "low") return t.itemDetail.bptLow;
    return severity;
  };

  /** CVE count coloured by priority, KEV badge and machines chip, shared by rows and cards. */
  const vulnChips = (item: MonitoredItem) => {
    const summary = item.vulnSummary;
    const cveCount = summary ? summary.openCves : parseCveCount(item.cves);
    return (
      <>
        {cveCount > 0 &&
          (summary ? (
            <CveCountChip count={cveCount} level={summary.topPriority} />
          ) : (
            <Tag tone="danger">
              <Shield aria-hidden="true" />
              {cveCount} CVE
            </Tag>
          ))}
        {summary?.kev && <KevBadge />}
        {cveCount === 0 && item.securityState === "unknown" && (
          <Tag tone="warning" title={t.vulnDetail.scanIncompleteHint}>
            <Shield aria-hidden="true" />
            CVE ?
          </Tag>
        )}
      </>
    );
  };
  const hostsChip = (item: MonitoredItem) => {
    const summary = item.vulnSummary;
    if (!summary || summary.hostCount === 0) return null;
    return (
      <Tag title={t.vulnDetail.hostsChipHint}>
        <Monitor aria-hidden="true" />
        {fill(summary.hostCount === 1 ? t.vulnDetail.hostsOne : t.vulnDetail.hostsMany, { count: summary.hostCount })}
        {summary.affectedHosts > 0 && (
          <span className="font-semibold text-st-bad">· {fill(t.vulnDetail.hostsVulnerable, { count: summary.affectedHosts })}</span>
        )}
      </Tag>
    );
  };
  const panelFor = (item: MonitoredItem) => (
    <ItemDetailPanel
      itemId={item.id}
      row={item}
      readOnly={readOnly}
      onAcknowledge={hasNewerVersion(item.currentVersion, item.latestVersion) ? () => handleAcknowledge(item.id) : undefined}
      onAcceptRisk={() => setRiskDialogItem(item)}
      onRevokeRisk={() => sendDecision(item.id, "risk-acceptance", "DELETE", t.rowActions.riskRevokedToast)}
      onRemediation={() => setRemediationDialogItem(item)}
      onCloseRemediation={() => sendDecision(item.id, "remediation", "DELETE", t.rowActions.remediationClosedToast)}
    />
  );

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <Package className="h-12 w-12 mb-3 opacity-50" />
        <p>{t.common.noData}</p>
      </div>
    );
  }

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  };

  const ThSortable = ({ col, label, className: cls, title }: { col: SortKey; label: string; className?: string; title?: string }) => (
    <th
      className={cn("pb-3 pr-4 font-medium select-none", cls)}
      aria-sort={sortKey === col ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        onClick={() => toggleSort(col)}
        title={title}
        className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
      >
        {label}
        <SortIcon col={col} />
      </button>
    </th>
  );

  return (
    <div>
      {/* Phones: one card per item instead of a table that needs horizontal scrolling. */}
      <ul className="divide-y xl:hidden print:hidden">
        {sortedItems.map((item) => {
          const displayStatus = getDisplayStatus(item);
          const outdated = hasNewerVersion(item.currentVersion, item.latestVersion);
          return (
            <li key={item.id}>
              <div
                role="button"
                tabIndex={0}
                data-row-id={item.id}
                aria-expanded={expanded.has(item.id)}
                onClick={() => toggleRow(item.id)}
                onKeyDown={(e) => rowKeyDown(e, item.id)}
                className={cn(
                  "flex flex-col gap-2 px-4 py-3 active:bg-muted/50 cursor-pointer",
                  expanded.has(item.id) && "bg-primary/5 shadow-[inset_3px_0_0_hsl(var(--primary))]"
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Names wrap instead of being cut: badges go to the next line when needed. */}
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="shrink-0 text-muted-foreground">
                      {typeIcons[item.type] || <Package className="h-4 w-4" />}
                    </span>
                    <span className="min-w-0 break-words font-medium">{item.name}</span>
                    {typeof item.internalScore === "number" && (
                      <ScoreChip
                        label={t.itemDetail.bpt}
                        value={Math.round(item.internalScore)}
                        severity={item.internalSeverity}
                        title={t.itemDetail.bptTooltip}
                      />
                    )}
                    {vulnChips(item)}
                    {hostsChip(item)}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {statusPill(item, displayStatus, "shrink-0")}
                    {!readOnly && <span onClick={(e) => e.stopPropagation()}>{menuFor(item)}</span>}
                  </div>
                </div>
                {(item.riskAcceptedUntil || item.remediationOwner) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <DecisionPills item={item} />
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-sm">
                    {outdated ? (
                      <>
                        <code>{item.currentVersion}</code>
                        <span className="text-muted-foreground"> → </span>
                        <code>{item.latestVersion}</code>
                      </>
                    ) : (
                      <code>{item.currentVersion || item.latestVersion || "—"}</code>
                    )}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    {item.lastCheckError && <AlertTriangle className="h-3.5 w-3.5 text-st-warn-dot" aria-label={item.lastCheckError} />}
                    {formatDate(item.lastChecked)}
                  </span>
                </div>
              </div>
              {expanded.has(item.id) && !isDesktop && (
                <div className="border-t border-l-[3px] border-l-primary bg-muted/30 px-3 py-3">{panelFor(item)}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto xl:block print:block">
      <table className="w-full">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <ThSortable col="name" label={t.items.name} className="pl-6" />
            <ThSortable col="versions" label={t.dashboard.version} />
            <ThSortable col="status" label={t.items.status} />
            <ThSortable col="risk" label={`${t.dashboard.bptShort}/${t.dashboard.extShort}`} title={t.dashboard.riskColumnHint} className="hidden md:table-cell" />
            <ThSortable col="lastChecked" label={t.items.lastChecked} className="hidden md:table-cell" />
            <th className="pb-3 font-medium w-10 print-hide-action"></th>
          </tr>
        </thead>
        <tbody>
          {sortedItems.map((item) => {
            const displayStatus = getDisplayStatus(item);
            const isOpen = expanded.has(item.id);
            const eolPast = isEolPast(item.eolDate);
            const itemTags = parseTags(item.tags);
            return (
            <Fragment key={item.id}>
            <tr
              data-row-id={item.id}
              tabIndex={0}
              aria-expanded={isOpen}
              className={cn(
                "border-b last:border-0 hover:bg-muted/50 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-primary focus-visible:-outline-offset-2",
                isOpen && "bg-primary/5 hover:bg-primary/10 [&>td:first-child]:shadow-[inset_3px_0_0_hsl(var(--primary))]"
              )}
              onClick={() => toggleRow(item.id)}
              onKeyDown={(e) => rowKeyDown(e, item.id)}
            >
              <td className="py-3 pr-4 pl-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <ChevronRight
                      className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90 text-primary")}
                      aria-hidden="true"
                    />
                    <span
                      className="text-muted-foreground"
                      title={t.items.types[item.type as keyof typeof t.items.types] || item.type}
                    >
                      {typeIcons[item.type] || <Package className="h-4 w-4" />}
                    </span>
                    <span className="font-medium">{item.name}</span>
                    {typeof item.internalScore === "number" && (
                      <ScoreChip
                        label={t.itemDetail.bpt}
                        value={Math.round(item.internalScore)}
                        severity={item.internalSeverity}
                        compactLabel
                        title={t.itemDetail.bptTooltip}
                      />
                    )}
                    {vulnChips(item)}
                    {eolPast && (
                      <Tag tone="warning">
                        <AlertTriangle aria-hidden="true" />
                        EOL
                      </Tag>
                    )}
                    {item.isLts && (
                      <Tag tone="info">LTS</Tag>
                    )}
                    {itemTags.map((tag) => (
                      <Tag key={tag}>{tag}</Tag>
                    ))}
                    {item.releaseNotes && (
                      <span title={t.itemDetail.releaseNotes}>
                        <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                      </span>
                    )}
                  </div>
                  {(Boolean(item.userNote) || (item.vulnSummary?.hostCount ?? 0) > 0) && (
                    <div className="ml-12 flex items-center gap-2">
                      {hostsChip(item)}
                      {item.userNote && <p className="text-[11px] text-muted-foreground truncate max-w-[36rem]">{item.userNote}</p>}
                    </div>
                  )}
                </div>
              </td>
              <td className="py-3 pr-4">
                {hasNewerVersion(item.currentVersion, item.latestVersion) ? (
                  <span className="inline-flex items-center gap-1.5 text-sm">
                    <code>{item.currentVersion}</code>
                    <span className="text-muted-foreground">→</span>
                    <code>{item.latestVersion}</code>
                  </span>
                ) : (
                  <code className="text-sm">{item.currentVersion || item.latestVersion || "—"}</code>
                )}
              </td>
              <td className="py-3 pr-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  {statusPill(item, displayStatus)}
                  <DecisionPills item={item} />
                </div>
              </td>
              <td className="py-3 pr-4 hidden md:table-cell">
                <div className="text-xs leading-tight">
                  <p className="font-medium">
                    BPT {typeof item.internalScore === "number" ? Math.round(item.internalScore) : "—"}
                    <span className="text-muted-foreground"> · {severityLabel(item.internalSeverity)}</span>
                  </p>
                  <p className="text-muted-foreground">
                    EXT {typeof item.externalScore === "number" ? Math.round(item.externalScore) : "—"}
                    <span> · {severityLabel(item.externalSeverity)}</span>
                  </p>
                </div>
              </td>
              <td className="py-3 pr-4 hidden md:table-cell">
                <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  {item.lastCheckError && (
                    <span
                      title={`${t.logs.actions["item.check_failed"]}: ${item.lastCheckError}`}
                      aria-label={`${t.logs.actions["item.check_failed"]}: ${item.lastCheckError}`}
                      className="inline-flex text-st-warn-dot"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                  )}
                  {formatDate(item.lastChecked)}
                </span>
              </td>
              <td className="py-3 print-hide-action">
                <div className="flex items-center justify-end pr-2" onClick={(e) => e.stopPropagation()}>
                  {!readOnly && menuFor(item)}
                </div>
              </td>
            </tr>
            {isOpen && isDesktop && (
              <tr className="border-b bg-muted/30 hover:bg-muted/30">
                <td colSpan={6} className="border-l-[3px] border-l-primary px-4 py-4 pl-10">
                  {panelFor(item)}
                </td>
              </tr>
            )}
            </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      <AcceptRiskDialog
        open={!!riskDialogItem}
        itemName={riskDialogItem?.name ?? ""}
        onClose={() => setRiskDialogItem(null)}
        onConfirm={(reason, until) =>
          riskDialogItem
            ? sendDecision(riskDialogItem.id, "risk-acceptance", "POST", t.rowActions.riskAcceptedToast, { reason, until })
            : Promise.resolve(false)
        }
      />
      <RemediationDialog
        open={!!remediationDialogItem}
        itemName={remediationDialogItem?.name ?? ""}
        initial={remediationDialogItem}
        defaultOwner={user?.email ?? ""}
        onClose={() => setRemediationDialogItem(null)}
        onConfirm={(owner, dueDate, note) =>
          remediationDialogItem
            ? sendDecision(remediationDialogItem.id, "remediation", "POST", t.rowActions.remediationSavedToast, {
                owner,
                dueDate,
                note: note || null,
              })
            : Promise.resolve(false)
        }
      />
    </div>
  );
}
