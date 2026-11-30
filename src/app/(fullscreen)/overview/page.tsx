"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  ArrowUpCircle,
  LogOut,
  Maximize,
  Minimize,
  CheckCircle,
  AlertTriangle,
  AlertOctagon,
  LayoutGrid,
  XCircle,
} from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { IconButton } from "@/components/ui/icon-button";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import {
  getDisplayStatus,
  getDisplayStatusOrder,
  isItemAtRisk,
  type DisplayStatus,
} from "@/lib/item-classification";

interface MonitoredItem {
  id: string;
  name: string;
  type: string;
  currentVersion: string | null;
  latestVersion: string | null;
  checkMethod: string;
  status: string;
  securityState?: string | null;
  cves?: string | null;
  lastCheckError?: string | null;
  internalSeverity?: string | null;
  externalSeverity?: string | null;
  lastChecked: string | null;
}

const REFRESH_INTERVAL = 60;

function useClock() {
  const [time, setTime] = useState("");
  const dateSettings = useDateSettings();

  useEffect(() => {
    const update = () => {
      setTime(formatAppDate(new Date(), dateSettings, "time"));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [dateSettings]);

  return time;
}

function useCountdown(interval: number, onZero: () => void) {
  const [seconds, setSeconds] = useState(interval);

  useEffect(() => {
    const id = setInterval(() => {
      setSeconds((prev) => {
        if (prev <= 1) {
          onZero();
          return interval;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [interval, onZero]);

  return seconds;
}

/** Card and chip styles per display status, from the st-* status palette (same as StatusBadge). */
const chipClass: Record<Exclude<DisplayStatus, "up_to_date">, string> = {
  critical: "border-st-bad-border bg-st-bad-bg text-st-bad",
  end_of_life: "border-st-bad-dot/70 bg-transparent text-st-bad",
  check_failed: "border-st-neutral-border bg-st-neutral-bg text-st-neutral",
  outdated: "border-st-warn-border bg-st-warn-bg text-st-warn",
};

const headerLinkClass =
  "inline-grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-[background-color,color] duration-100 hover:bg-control-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export default function FullscreenOverviewPage() {
  const [items, setItems] = useState<MonitoredItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const t = useTranslation();
  const dateSettings = useDateSettings();
  const clock = useClock();

  const fetchItems = useCallback(async () => {
    try {
      const res = await fetch("/api/items?monitoringEnabled=true&pageSize=all");
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setItems(Array.isArray(data.data) ? data.data : []);
      setLastRefresh(new Date());
      setRefreshFailed(false);
    } catch {
      // Keep the last data on screen, but say it is stale.
      setRefreshFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const countdown = useCountdown(REFRESH_INTERVAL, fetchItems);

  useEffect(() => {
    const handler = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // fullscreen not supported
    }
  };

  // One status per item (same rule as the dashboard), so the counters add up to the total.
  const sortedItems = [...items].sort(
    (a, b) => getDisplayStatusOrder(a) - getDisplayStatusOrder(b)
  );
  const groups: Record<DisplayStatus, MonitoredItem[]> = {
    end_of_life: [],
    critical: [],
    check_failed: [],
    outdated: [],
    up_to_date: [],
  };
  for (const item of sortedItems) groups[getDisplayStatus(item)].push(item);
  const atRisk = [...groups.end_of_life, ...groups.critical];

  const severity = items.reduce(
    (acc, item) => {
      const s = item.internalSeverity ?? item.externalSeverity;
      if (s === "critical" || s === "high" || s === "medium" || s === "low") acc[s] += 1;
      else if (isItemAtRisk(item)) acc.critical += 1;
      return acc;
    },
    { critical: 0, high: 0, medium: 0, low: 0 }
  );
  const severityTotal = severity.critical + severity.high + severity.medium + severity.low;

  // Original NOC card look (tinted gradient + matching border), on the st-* status tokens so it reads in light mode too.
  const tintClass = {
    bad: "from-st-bad-dot/20 to-st-bad-dot/5 border-st-bad-dot/30",
    warn: "from-st-warn-dot/20 to-st-warn-dot/5 border-st-warn-dot/30",
    ok: "from-st-ok-dot/20 to-st-ok-dot/5 border-st-ok-dot/30",
    neutral: "from-slate-500/20 to-slate-500/5 border-slate-500/30",
  } as const;

  const tiles: {
    key: string;
    icon: typeof CheckCircle;
    tone: keyof typeof tintClass;
    iconClass: string;
    numberClass: string;
    value: number;
    label: string;
  }[] = [
    ...(groups.check_failed.length > 0
      ? [{ key: "check_failed", icon: XCircle, tone: "neutral" as const, iconClass: "text-st-neutral", numberClass: "text-foreground", value: groups.check_failed.length, label: t.dashboard.checkFailed }]
      : []),
    { key: "outdated", icon: AlertTriangle, tone: "warn", iconClass: "text-st-warn-dot", numberClass: "text-st-warn", value: groups.outdated.length, label: t.dashboard.outdated },
    { key: "up_to_date", icon: CheckCircle, tone: "ok", iconClass: "text-st-ok-dot", numberClass: "text-st-ok", value: groups.up_to_date.length, label: t.dashboard.upToDate },
    { key: "total", icon: LayoutGrid, tone: "neutral", iconClass: "text-muted-foreground", numberClass: "text-foreground", value: items.length, label: t.dashboard.total },
  ];

  const lastRefreshText = lastRefresh ? formatAppDate(lastRefresh, dateSettings, "time") : "—";
  const exitLabel = t.dashboard.title;

  const renderChip = (item: MonitoredItem) => {
    const status = getDisplayStatus(item) as Exclude<DisplayStatus, "up_to_date">;
    const reason =
      status === "end_of_life"
        ? t.itemDetail.eolReached
        : status === "critical"
          ? t.items.statuses.critical
          : status === "check_failed"
            ? t.dashboard.checkFailed
            : null;
    const version =
      status === "outdated" && item.currentVersion && item.latestVersion
        ? `${item.currentVersion} → ${item.latestVersion}`
        : status !== "check_failed"
          ? item.currentVersion
          : null;
    return (
      <div
        key={item.id}
        className={cn("flex min-w-0 items-center gap-2.5 rounded-lg border px-3 py-2", chipClass[status])}
      >
        {status === "check_failed" ? (
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              status === "end_of_life" && "bg-transparent ring-2 ring-inset ring-st-bad-dot",
              status === "critical" && "bg-st-bad-dot",
              status === "outdated" && "bg-st-warn-dot"
            )}
          />
        )}
        <span className="truncate text-sm font-semibold text-foreground lg:text-base">{item.name}</span>
        {reason && <span className="shrink-0 text-[11px] font-semibold">{reason}</span>}
        {version && (
          <span className="ml-auto shrink-0 pl-2 font-mono text-xs tabular-nums opacity-85">{version}</span>
        )}
      </div>
    );
  };

  const groupHeader = (label: string, count: number) => (
    <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground after:h-px after:flex-1 after:bg-border">
      {label}
      <span className="tabular-nums text-foreground">{count}</span>
    </div>
  );

  const chipGroups: { key: string; label: string; list: MonitoredItem[] }[] = [
    { key: "at_risk", label: t.dashboard.atRisk, list: atRisk },
    { key: "check_failed", label: t.dashboard.checkFailed, list: groups.check_failed },
    { key: "outdated", label: t.dashboard.outdated, list: groups.outdated },
  ];

  return (
    <div
      ref={containerRef}
      className="noc-mode flex h-screen flex-col overflow-hidden bg-background"
    >
      {/* NOC Header */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border/60 bg-card/60 px-4 backdrop-blur-sm lg:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10">
            <ArrowUpCircle className="h-4 w-4 text-primary" />
          </div>
          <span className="hidden text-sm font-semibold tracking-wide sm:inline">bum.pt</span>
          <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-primary">
            {t.dashboard.nocMode}
          </span>
        </div>

        <div className="flex items-center gap-3 lg:gap-5">
          {refreshFailed ? (
            <div className="flex items-center gap-2 text-st-warn" role="status">
              <span className="h-2 w-2 rounded-full bg-st-warn-dot" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">
                {t.dashboard.offline}
                {lastRefresh && (
                  <span className="hidden normal-case tracking-normal sm:inline"> · {lastRefreshText}</span>
                )}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="noc-live-dot relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-st-ok-dot opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-st-ok-dot" />
              </span>
              <span className="hidden text-[11px] font-semibold uppercase tracking-wider text-st-ok sm:inline">
                {t.dashboard.live}
              </span>
            </div>
          )}

          <div className="font-mono text-base font-semibold tabular-nums tracking-tight lg:text-lg">{clock}</div>

          <div className="flex items-center gap-1">
            <ThemeToggle />
            <IconButton
              icon={isFullscreen ? Minimize : Maximize}
              label={isFullscreen ? t.dashboard.exitFullscreen : t.dashboard.enterFullscreen}
              onClick={toggleFullscreen}
            />
            <Link href="/dashboard" className={headerLinkClass} title={exitLabel} aria-label={exitLabel}>
              <LogOut className="size-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>

      {/* Main content */}
      <div className="flex flex-1 flex-col gap-4 overflow-auto p-3 lg:p-5">
        {/* Counters: original tinted cards, one status per item (same rule as the dashboard) */}
        <div
          className={cn(
            "grid shrink-0 grid-cols-2 gap-2 lg:gap-3",
            tiles.length > 3 ? "md:grid-cols-[2fr_repeat(4,1fr)]" : "md:grid-cols-[2fr_repeat(3,1fr)]"
          )}
        >
          <div
            className={cn(
              "col-span-2 flex min-w-0 items-center gap-2 rounded-lg border bg-gradient-to-br px-3 py-2 md:col-span-1 lg:gap-3 lg:px-4 lg:py-2.5",
              tintClass.bad,
              atRisk.length > 0 && "noc-critical-card"
            )}
            title={t.dashboard.atRiskHint}
          >
            <AlertOctagon className="size-4 shrink-0 text-st-bad-dot lg:size-5" aria-hidden="true" />
            <p className="text-xl font-bold leading-none tabular-nums text-st-bad lg:text-2xl">{atRisk.length}</p>
            <p className="truncate text-[11px] font-medium text-muted-foreground lg:text-xs">{t.dashboard.critical}</p>
            {severityTotal > 0 && (
              <div className="ml-auto flex shrink-0 gap-x-2.5 pl-2 text-[11px] text-muted-foreground" title={t.itemDetail.bptTooltip}>
                {(
                  [
                    ["critical", "bg-st-bad-dot", t.itemDetail.bptCritical],
                    ["high", "bg-st-high", t.itemDetail.bptHigh],
                    ["medium", "bg-st-info", t.itemDetail.bptMedium],
                    ["low", "bg-st-ok-dot", t.itemDetail.bptLow],
                  ] as const
                )
                  .filter(([key]) => severity[key] > 0)
                  .map(([key, dot, label]) => (
                    <span key={key} className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span className={cn("h-1.5 w-1.5 rounded-full", dot)} />
                      {severity[key]} {label.toLowerCase()}
                    </span>
                  ))}
              </div>
            )}
          </div>

          {tiles.map((tile) => (
            <div
              key={tile.key}
              className={cn(
                "flex min-w-0 items-center gap-2 rounded-lg border bg-gradient-to-br px-3 py-2 lg:gap-3 lg:px-4 lg:py-2.5",
                tintClass[tile.tone]
              )}
            >
              <tile.icon className={cn("size-4 shrink-0 lg:size-5", tile.iconClass)} aria-hidden="true" />
              <p className={cn("text-xl font-bold leading-none tabular-nums lg:text-2xl", tile.numberClass)}>{tile.value}</p>
              <p className="truncate text-[11px] font-medium text-muted-foreground lg:text-xs">{tile.label}</p>
            </div>
          ))}
        </div>

        {/* Items wall, grouped by status */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
          </div>
        ) : sortedItems.length === 0 ? (
          <div className="flex flex-1 items-center justify-center text-muted-foreground">{t.common.noData}</div>
        ) : (
          <div className="flex flex-col gap-4">
            {chipGroups.map(
              (group) =>
                group.list.length > 0 && (
                  <section key={group.key} className="flex flex-col gap-2">
                    {groupHeader(group.label, group.list.length)}
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-2">
                      {group.list.map(renderChip)}
                    </div>
                  </section>
                )
            )}
            {groups.up_to_date.length > 0 && (
              <section className="flex flex-col gap-2">
                {groupHeader(t.dashboard.upToDate, groups.up_to_date.length)}
                <div className="flex flex-wrap gap-x-4 gap-y-2">
                  {groups.up_to_date.map((item) => (
                    <span key={item.id} className="inline-flex items-center gap-2 text-sm text-foreground/85 lg:text-base">
                      <span className="size-2 shrink-0 rounded-full bg-st-ok-dot" aria-hidden="true" />
                      <span className="whitespace-nowrap">{item.name}</span>
                    </span>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* NOC Footer */}
      <footer className="flex h-8 shrink-0 items-center justify-between border-t border-border/60 bg-card/60 px-4 backdrop-blur-sm lg:px-6">
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{t.dashboard.lastUpdate}:</span>
          <span className="font-mono font-medium tabular-nums text-foreground/80">{lastRefreshText}</span>
          {refreshFailed && <span className="text-st-warn">· {t.dashboard.refreshFailed}</span>}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span>{t.dashboard.nextRefreshIn}</span>
          <span className="font-mono font-medium tabular-nums text-foreground/80">
            {countdown}
            {t.dashboard.seconds}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <span className="font-mono font-medium tabular-nums text-foreground/80">{items.length}</span>
          <span>{t.dashboard.itemsMonitored}</span>
        </div>
      </footer>
    </div>
  );
}
