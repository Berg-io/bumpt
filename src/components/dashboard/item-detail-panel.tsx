"use client";

import { EDITION } from "@/pro/edition";
import { Fragment, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowUp,
  Bot,
  CalendarClock,
  Check,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import type { CveScanState } from "@/lib/vulnerabilities";
import { Tag } from "@/components/ui/tag";
import { RenderedContent } from "@/components/ui/rendered-content";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import { compareNormalizedVersions } from "@/lib/version-utils";
import { useToast } from "@/components/ui/toast";
import { isRiskAccepted, hasRemediation, isRemediationOverdue, type DecisionFields } from "@/components/dashboard/row-actions";
import {
  CvssCell,
  CveDetail,
  DeadlineCell,
  ExploitCell,
  HostDots,
  KevBadge,
  PriorityBadge,
  VectorCell,
  fill,
  type HostViewDto,
  type VulnViewDto,
} from "@/components/dashboard/vuln-ui";

interface VersionLog {
  id: string;
  oldVersion: string | null;
  newVersion: string;
  changedAt: string;
}

interface ItemDetail extends DecisionFields {
  id: string;
  name: string;
  type: string;
  currentVersion: string | null;
  latestVersion: string | null;
  status: string;
  securityState?: string | null;
  lastChecked: string | null;
  lastCheckError?: string | null;
  releaseNotes: string | null;
  releaseDate: string | null;
  releaseUrl: string | null;
  description: string | null;
  downloadUrl: string | null;
  aiSummary: string | null;
  internalScore?: number | null;
  internalSeverity?: string | null;
  externalScore?: number | null;
  externalSeverity?: string | null;
  externalVector?: string | null;
  scoreConfidence?: number | null;
  checkMethod?: string | null;
  eolDate?: string | null;
  isLts?: boolean | null;
  tags?: string[];
  source?: { id: string; name: string; type: string } | null;
  logs?: VersionLog[];
  vulnerabilities: VulnViewDto[];
  hosts: HostViewDto[];
  cveScan?: CveScanState;
}

const SOURCE_LABELS: Record<string, string> = {
  nvd: "NVD",
  osv: "OSV",
  github_advisory: "GitHub Advisory",
  vulndb: "VulnDB",
  circl: "CIRCL",
  euvd: "EUVD",
  osv_distro: "OSV (distribution)",
};

/** While a CVE lookup runs, the band asks again this often, at most POLL_MAX times. */
const POLL_MS = 6000;
const POLL_MAX = 40;

const AGENTS_IN_EDITION = (EDITION as string) === "pro";

type TabKey = "vulns" | "hosts" | "notes" | "history" | "fields";

export interface ItemDetailPanelProps {
  itemId: string;
  /** Row data: decisions are read from it so a change made from the menu shows at once. */
  row: DecisionFields & {
    latestVersion: string | null;
    currentVersion: string | null;
    cves?: string | null;
    securityState?: string | null;
    externalScore?: number | null;
  };
  readOnly?: boolean;
  onAcknowledge?: () => void;
  onAcceptRisk?: () => void;
  onRevokeRisk?: () => void;
  onRemediation?: () => void;
  onCloseRemediation?: () => void;
}

/** The band unfolded under a dashboard row: what to do first, then the details in tabs. */
export function ItemDetailPanel({
  itemId,
  row,
  readOnly,
  onAcknowledge,
  onAcceptRisk,
  onRevokeRisk,
  onRemediation,
  onCloseRemediation,
}: ItemDetailPanelProps) {
  const t = useTranslation();
  const d = t.vulnDetail;
  const sevLabel = (severity: string) =>
    severity === "critical"
      ? t.itemDetail.bptCritical
      : severity === "high"
        ? t.itemDetail.bptHigh
        : severity === "medium"
          ? t.itemDetail.bptMedium
          : severity === "low"
            ? t.itemDetail.bptLow
            : severity;
  const dateSettings = useDateSettings();
  const { toast } = useToast();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey | null>(null);
  const [openCve, setOpenCve] = useState<string | null>(null);
  const [polls, setPolls] = useState(0);

  // Loaded again when a CVE lookup ends (the row's CVEs or scores change).
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/items/${itemId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ItemDetail | null) => {
        if (cancelled) return;
        setItem(data);
        setOpenCve((prev) =>
          prev && data?.vulnerabilities?.some((v) => v.cveId === prev) ? prev : (data?.vulnerabilities?.[0]?.cveId ?? null)
        );
      })
      .catch(() => !cancelled && setItem(null))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [itemId, row.currentVersion, row.latestVersion, row.cves, row.securityState, row.externalScore, polls]);

  const scanPending = Boolean(item?.cveScan?.pending);
  useEffect(() => {
    if (!scanPending || polls >= POLL_MAX) return;
    const timer = setTimeout(() => setPolls((n) => n + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [scanPending, polls]);

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }
  if (!item) return <p className="py-6 text-center text-sm text-muted-foreground">{t.common.noData}</p>;

  const vulns = item.vulnerabilities ?? [];
  const hosts = item.hosts ?? [];
  const hostNames = hosts.map((h) => h.hostname);
  const hostVersions = Object.fromEntries(hosts.map((h) => [h.hostname, h.version]));
  const scanNotice = Boolean(
    item.cveScan?.pending || item.cveScan?.placeholderVersion || item.cveScan?.incomplete
  );
  const activeTab: TabKey = tab ?? (vulns.length > 0 || scanNotice ? "vulns" : hosts.length > 0 ? "hosts" : "notes");
  const accepted = isRiskAccepted(row);
  const latest = row.latestVersion ?? item.latestVersion;
  const outdatedHosts = latest ? hosts.filter((h) => h.version !== latest && compareNormalizedVersions(h.version, latest) < 0) : [];
  const needsUpdate = latest
    ? hosts.length > 0
      ? outdatedHosts.length > 0
      : !!item.currentVersion && compareNormalizedVersions(item.currentVersion, latest) < 0
    : false;
  // Machines ahead of the source (the source lags behind, or tracks an older channel):
  // "every machine runs {latest}" would then be false.
  const aheadOfLatest = latest
    ? hosts.length > 0
      ? hosts.some((h) => compareNormalizedVersions(h.version, latest) > 0)
      : !!item.currentVersion && compareNormalizedVersions(item.currentVersion, latest) > 0
    : false;
  // Open CVEs with no newer version to install: not "nothing to do".
  const openWithoutUpdate = !needsUpdate && !accepted && vulns.length > 0;
  const top = vulns[0];
  const advisory = top?.references.find((r) => r.type === "advisory") ?? null;
  const affectedHosts = hosts.filter((h) => h.affected);
  const overdue = accepted ? 0 : vulns.filter((v) => v.daysLeft < 0).length;
  const nextDue = vulns.filter((v) => v.daysLeft >= 0).sort((a, b) => a.daysLeft - b.daysLeft)[0];
  const scan = item.cveScan;
  const scanning = Boolean(scan?.pending) && vulns.length === 0;
  // Nothing found but a source did not answer: the state is unknown, not "no vulnerability".
  const scanIncomplete = Boolean(scan && !scan.pending && scan.incomplete) && vulns.length === 0;
  const sourceList = (ids: string[]) => ids.map((src) => SOURCE_LABELS[src] ?? src).join(", ");
  const relayedSources = scan ? scan.failedSources.filter((src) => !scan.staleSources.includes(src)) : [];
  const scanLine = scan && !scan.pending && !scan.disabled && scan.scannedAt
    ? [
        fill(d.scanDone, { date: formatAppDate(scan.scannedAt, dateSettings) }),
        scan.versionQueried ? fill(d.scanVersion, { version: scan.versionQueried }) : null,
        scan.products.length > 0
          ? fill(d.scanProducts, { list: scan.products.join(", ") })
          : scan.failedSources.includes("nvd")
            ? null
            : d.scanNoProduct,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const tile = "min-w-0 rounded-lg border bg-card p-3";
  const tileLabel = "mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground";
  const smallBtn =
    "inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted transition-colors";

  const tabs: { key: TabKey; label: string; count?: number; danger?: boolean }[] = [
    { key: "vulns", label: d.tabVulns, count: vulns.length, danger: vulns.length > 0 },
    // Machines come from collection agents: the Community edition has none, so no empty tab there.
    ...(AGENTS_IN_EDITION || hosts.length > 0 ? [{ key: "hosts" as const, label: d.tabHosts, count: hosts.length }] : []),
    { key: "notes", label: d.tabNotes },
    { key: "history", label: d.tabHistory, count: item.logs?.length ?? 0 },
    { key: "fields", label: d.tabFields },
  ];

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/dashboard?item=${item.id}`);
      toast(d.linkCopied, "success");
    } catch {
      toast(t.common.error, "error");
    }
  };

  return (
    <div className="space-y-3">
      {item.lastCheckError && (
        <div className="flex items-start gap-2 rounded-lg border border-st-warn-border bg-st-warn-bg p-2.5 text-xs">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-st-warn-dot" aria-hidden="true" />
          <p className="min-w-0 break-words">
            <span className="font-medium text-st-warn">{t.dashboard.checkFailed}</span> · {item.lastCheckError}
          </p>
        </div>
      )}

      {/* Four tiles, most important first: what to do, how urgent, how exposed, what was decided. */}
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[1.5fr_1fr_1fr_1.15fr]">
        {needsUpdate && latest ? (
          <div className={cn(tile, "border-primary/40 bg-primary/5")}>
            <p className={tileLabel}>{d.recommendedAction}</p>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
              <ArrowUp className="size-4 shrink-0" aria-hidden="true" />
              <span className="break-all">{fill(d.updateTo, { version: latest })}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {[
                vulns.length > 0 ? fill(d.fixesCves, { count: vulns.length }) : null,
                outdatedHosts.length > 0
                  ? fill(outdatedHosts.length === 1 ? d.onHostsOne : d.onHosts, {
                      count: outdatedHosts.length,
                      list: outdatedHosts.map((h) => h.hostname).join(", "),
                    })
                  : null,
              ]
                .filter(Boolean)
                .join(" ")}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {(item.downloadUrl || item.releaseUrl) && (
                <a
                  href={item.downloadUrl || item.releaseUrl || "#"}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(smallBtn, "border-primary bg-primary text-primary-foreground hover:bg-primary/90")}
                >
                  {item.downloadUrl ? <Download className="size-3.5" aria-hidden="true" /> : <ExternalLink className="size-3.5" aria-hidden="true" />}
                  {item.downloadUrl ? d.download : t.itemDetail.viewRelease}
                </a>
              )}
              {advisory && (
                <a href={advisory.url} target="_blank" rel="noopener noreferrer" className={smallBtn}>
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                  {d.vendorAdvisory}
                </a>
              )}
              {!readOnly && onAcknowledge && (
                <button type="button" onClick={onAcknowledge} className={smallBtn}>
                  <Check className="size-3.5" aria-hidden="true" />
                  {d.markUpdated}
                </button>
              )}
            </div>
          </div>
        ) : openWithoutUpdate ? (
          <div className={cn(tile, "border-st-warn-border bg-st-warn-bg")}>
            <p className={tileLabel}>{d.recommendedAction}</p>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-st-warn">
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
              {d.noUpdateAvailable}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">{fill(d.openCvesNoUpdate, { count: vulns.length })}</p>
            {latest && aheadOfLatest && (
              <p className="mt-1 text-xs text-muted-foreground">{fill(d.aheadOfLatest, { version: latest })}</p>
            )}
          </div>
        ) : (
          <div className={tile}>
            <p className={tileLabel}>{d.recommendedAction}</p>
            <p className="flex items-center gap-1.5 text-sm font-semibold text-st-ok">
              <Check className="size-4" aria-hidden="true" />
              {d.nothingToDo}
            </p>
            {latest && (
              <p className="mt-1 text-xs text-muted-foreground">
                {fill(aheadOfLatest ? d.aheadOfLatest : d.allUpToDate, { version: latest })}
              </p>
            )}
          </div>
        )}

        <div className={tile}>
          {/* Per-CVE priority (exploitation-weighted), shown apart from the item's BPT so the two
              scales are not read as one: the row's label is the BPT, this tile is the worst CVE. */}
          <p className={tileLabel}>{top ? d.worstCvePriority : d.priority}</p>
          {top ? (
            <>
              <PriorityBadge priority={top.priority} />
              <p className="mt-1 text-xs text-muted-foreground">{fill(d.worstCve, { id: top.cveId })}</p>
            </>
          ) : (
            <p className="text-sm font-semibold">—</p>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            BPT {typeof item.internalScore === "number" ? Math.round(item.internalScore) : "—"}
            {item.internalSeverity ? ` (${sevLabel(item.internalSeverity)})` : ""} · EXT{" "}
            {typeof item.externalScore === "number" ? item.externalScore : "—"}
            {item.externalSeverity ? ` (${sevLabel(item.externalSeverity)})` : ""}
          </p>
        </div>

        <div className={tile}>
          <p className={tileLabel}>{d.exposure}</p>
          {hosts.length > 0 ? (
            <>
              <p className="text-sm font-semibold">{fill(d.hostsAffected, { affected: affectedHosts.length, total: hosts.length })}</p>
              <div className="mt-1.5 flex gap-0.5">
                {hosts.slice(0, 40).map((h) => (
                  <span key={h.hostname} title={h.hostname} className={cn("h-1.5 flex-1 rounded-sm", h.affected ? "bg-st-bad-dot" : "bg-muted-foreground/20")} />
                ))}
              </div>
            </>
          ) : (
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              {scanning && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
              {scanIncomplete && <AlertTriangle className="size-3.5 text-st-warn-dot" aria-hidden="true" />}
              {vulns.length > 0
                ? fill(d.openCves, { count: vulns.length })
                : scanning
                  ? d.scanRunning
                  : scan?.disabled
                    ? d.scanDisabled
                    : scanIncomplete
                      ? d.scanIncomplete
                      : d.noOpenCves}
            </p>
          )}
          <p className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {accepted ? (
              d.accepted
            ) : overdue > 0 ? (
              <span className="font-semibold text-st-bad">{fill(d.overdueCount, { count: overdue })}</span>
            ) : nextDue ? (
              fill(d.nextDeadline, { days: nextDue.daysLeft })
            ) : (
              d.noDeadline
            )}
            {vulns.some((v) => v.isKev) && <KevBadge />}
          </p>
        </div>

        <div className={tile}>
          <p className={tileLabel}>{t.rowActions.decision}</p>
          {accepted ? (
            <>
              <Tag tone="accepted">
                <ShieldCheck aria-hidden="true" />
                {t.rowActions.riskAccepted}
              </Tag>
              <p className="mt-1 text-xs text-muted-foreground break-words">
                {fill(d.acceptedUntil, { date: formatAppDate(row.riskAcceptedUntil, dateSettings, "date") })}
                {row.riskAcceptedReason ? ` · « ${row.riskAcceptedReason} »` : ""}
              </p>
              {!readOnly && onRevokeRisk && (
                <div className="mt-2">
                  <button type="button" className={smallBtn} onClick={onRevokeRisk}>
                    {t.rowActions.revokeRisk}
                  </button>
                </div>
              )}
            </>
          ) : hasRemediation(row) ? (
            <>
              <Tag tone={isRemediationOverdue(row) ? "danger" : "info"}>
                <CalendarClock aria-hidden="true" />
                {isRemediationOverdue(row)
                  ? t.rowActions.remediationOverdue
                  : fill(t.rowActions.remediationPill, {
                      date: formatAppDate(`${row.remediationDueDate}T12:00:00`, dateSettings, "date"),
                    })}
              </Tag>
              <p className="mt-1 text-xs text-muted-foreground break-words">
                {row.remediationOwner}
                {row.remediationNote ? ` · « ${row.remediationNote} »` : ""}
              </p>
              {!readOnly && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {onRemediation && (
                    <button type="button" className={smallBtn} onClick={onRemediation}>
                      {t.common.edit}
                    </button>
                  )}
                  {onCloseRemediation && (
                    <button type="button" className={smallBtn} onClick={onCloseRemediation}>
                      <Check className="size-3.5" aria-hidden="true" />
                      {t.rowActions.closeRemediation}
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">{d.noDecision}</p>
              {!readOnly && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {onAcceptRisk && (
                    <button type="button" className={smallBtn} onClick={onAcceptRisk}>
                      <ShieldCheck className="size-3.5" aria-hidden="true" />
                      {t.rowActions.acceptRisk}
                    </button>
                  )}
                  {onRemediation && (
                    <button type="button" className={smallBtn} onClick={onRemediation}>
                      <CalendarClock className="size-3.5" aria-hidden="true" />
                      {t.rowActions.planRemediation}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div>
        <div role="tablist" className="flex gap-0.5 overflow-x-auto border-b">
          {tabs.map((tb) => (
            <button
              key={tb.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tb.key}
              onClick={() => setTab(tb.key)}
              className={cn(
                "-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
                activeTab === tb.key ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {tb.label}
              {tb.count !== undefined && (
                <span
                  className={cn(
                    "rounded-full px-1.5 text-[11px]",
                    tb.danger ? "bg-st-bad-bg text-st-bad" : "bg-muted text-muted-foreground"
                  )}
                >
                  {tb.count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="max-h-[32rem] overflow-auto rounded-b-lg border border-t-0 bg-card">
          {activeTab === "vulns" &&
            (vulns.length === 0 ? (
              <div className="space-y-1.5 p-4 text-sm text-muted-foreground">
                {scanning ? (
                  <p className="flex items-center gap-2">
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                    {d.scanRunningLong}
                  </p>
                ) : (
                  <p>{scan?.disabled ? d.scanDisabled : scanIncomplete ? d.noVulnsIncomplete : d.noVulns}</p>
                )}
                {scanLine && <p className="text-xs">{scanLine}</p>}
                {scan && !scan.pending && scan.incomplete && scan.failedSources.length > 0 && (
                  <p className="flex items-start gap-1.5 text-xs text-st-warn">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {fill(d.scanFailed, { list: sourceList(scan.failedSources) })}
                  </p>
                )}
                {scan && !scan.pending && !scan.incomplete && relayedSources.length > 0 && (
                  <p className="text-xs">{fill(d.scanRelayed, { list: sourceList(relayedSources) })}</p>
                )}
                {scan && !scan.pending && !scan.incomplete && scan.staleSources.length > 0 && (
                  <p className="text-xs">{fill(d.scanStale, { list: sourceList(scan.staleSources) })}</p>
                )}
                {scan?.placeholderVersion && (
                  <p className="flex items-start gap-1.5 text-xs text-st-warn">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    {fill(d.scanPlaceholder, { version: item.currentVersion ?? "" })}
                  </p>
                )}
              </div>
            ) : (
              <>
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-[1] bg-card">
                  <tr className="border-b text-left text-[11.5px] text-muted-foreground">
                    <th className="py-2 pl-3 pr-3 font-medium">CVE</th>
                    <th className="py-2 pr-3 font-medium">{d.colPriority}</th>
                    <th className="py-2 pr-3 font-medium">{d.colExploitation}</th>
                    <th className="hidden py-2 pr-3 font-medium lg:table-cell">{d.colVector}</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">CVSS</th>
                    <th className="py-2 pr-3 font-medium">{d.colFixedIn}</th>
                    {hosts.length > 0 && <th className="py-2 pr-3 font-medium">{d.colHosts}</th>}
                    <th className="py-2 pr-3 font-medium">{d.colDeadline}</th>
                  </tr>
                </thead>
                <tbody>
                  {vulns.map((v) => {
                    const open = openCve === v.cveId;
                    return (
                      <Fragment key={v.cveId}>
                        <tr
                          className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                          onClick={() => setOpenCve(open ? null : v.cveId)}
                          aria-expanded={open}
                        >
                          <td className="py-2 pl-3 pr-3 align-top">
                            <span className="inline-flex items-center gap-1">
                              <ChevronRight
                                className={cn("size-3.5 text-muted-foreground transition-transform", open && "rotate-90 text-primary")}
                                aria-hidden="true"
                              />
                              <code className="whitespace-nowrap text-[12.5px] font-semibold">{v.cveId}</code>
                            </span>
                            {v.cwe[0] && <p className="ml-[18px] text-[11px] text-muted-foreground">{v.cwe[0]}</p>}
                          </td>
                          <td className="py-2 pr-3 align-top">
                            <PriorityBadge priority={v.priority} />
                          </td>
                          <td className="py-2 pr-3 align-top">
                            <ExploitCell v={v} />
                          </td>
                          <td className="hidden py-2 pr-3 align-top lg:table-cell">
                            <VectorCell v={v} />
                          </td>
                          <td className="hidden py-2 pr-3 align-top md:table-cell">
                            <CvssCell v={v} />
                          </td>
                          <td className="py-2 pr-3 align-top">
                            <code className="text-xs">{v.fixedVersion || "—"}</code>
                          </td>
                          {hosts.length > 0 && (
                            <td className="whitespace-nowrap py-2 pr-3 align-top text-xs">
                              <b className={(v.affectedHosts?.length ?? 0) > 0 ? "text-st-bad" : "text-st-ok"}>
                                {v.affectedHosts?.length ?? 0} / {hosts.length}
                              </b>
                              <HostDots hosts={hostNames} affected={v.affectedHosts ?? []} />
                            </td>
                          )}
                          <td className="py-2 pr-3 align-top">
                            <DeadlineCell v={v} accepted={accepted} />
                          </td>
                        </tr>
                        {open && (
                          <tr className="border-b bg-muted/40 last:border-0">
                            <td colSpan={hosts.length > 0 ? 8 : 7} className="py-3 pl-8 pr-3">
                              <CveDetail v={v} hostVersions={hostVersions} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
              {scan && !scan.pending && !scan.incomplete && (relayedSources.length > 0 || scan.staleSources.length > 0) && (
                <div className="space-y-0.5 border-t px-4 py-2 text-xs text-muted-foreground">
                  {relayedSources.length > 0 && <p>{fill(d.scanRelayed, { list: sourceList(relayedSources) })}</p>}
                  {scan.staleSources.length > 0 && <p>{fill(d.scanStale, { list: sourceList(scan.staleSources) })}</p>}
                </div>
              )}
              </>
            ))}

          {activeTab === "hosts" &&
            (hosts.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{d.noHosts}</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card">
                  <tr className="border-b text-left text-[11.5px] text-muted-foreground">
                    <th className="py-2 pl-3 pr-3 font-medium">{d.colHost}</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">{d.colSystem}</th>
                    <th className="py-2 pr-3 font-medium">{d.colInstalled}</th>
                    <th className="py-2 pr-3 font-medium">{d.colState}</th>
                    <th className="py-2 pr-3 font-medium">{d.colOpenCves}</th>
                    <th className="hidden py-2 pr-3 font-medium md:table-cell">{d.colLastReport}</th>
                  </tr>
                </thead>
                <tbody>
                  {hosts.map((h) => {
                    const upToDate = latest ? compareNormalizedVersions(h.version, latest) >= 0 : false;
                    return (
                      <tr key={h.agentId + h.hostname} className="border-b last:border-0">
                        <td className="py-2 pl-3 pr-3">
                          <code className="text-[12.5px] font-medium">{h.hostname}</code>
                          {h.domain && <p className="text-[11px] text-muted-foreground">{h.domain}</p>}
                        </td>
                        <td className="hidden py-2 pr-3 text-xs text-muted-foreground md:table-cell">{h.osName || "—"}</td>
                        <td className="py-2 pr-3">
                          <code className="text-xs">{h.version}</code>
                        </td>
                        <td className="py-2 pr-3">
                          {h.affected ? (
                            <Tag tone="danger">{d.vulnerable}</Tag>
                          ) : upToDate ? (
                            <Tag tone="success">{d.upToDate}</Tag>
                          ) : latest ? (
                            <Tag tone="warning">{d.behind}</Tag>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-xs">
                          {h.openCves > 0 ? <b className="text-st-bad">{h.openCves}</b> : <span className="text-muted-foreground">0</span>}
                        </td>
                        <td className="hidden py-2 pr-3 text-xs text-muted-foreground md:table-cell">
                          {formatAppDate(h.lastReportAt, dateSettings)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ))}

          {activeTab === "notes" && (
            <div className="space-y-4 p-4 text-sm">
              {!item.releaseNotes && !item.aiSummary && !item.description && (
                <p className="text-muted-foreground">{t.common.noData}</p>
              )}
              {item.releaseNotes && (
                <div className="overflow-x-hidden">
                  <RenderedContent content={item.releaseNotes} sourceUrl={item.releaseUrl} />
                </div>
              )}
              {item.aiSummary && (
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium">
                    <Bot className="size-3.5 text-st-accepted" aria-hidden="true" />
                    {t.itemDetail.aiAnalysis}
                  </p>
                  <div className="rounded-md border border-st-accepted-border bg-st-accepted-bg/50 p-3">
                    <RenderedContent content={item.aiSummary} />
                  </div>
                </div>
              )}
              {item.description && (
                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">{t.itemDetail.description}</p>
                  <RenderedContent content={item.description} sourceUrl={item.releaseUrl} />
                </div>
              )}
            </div>
          )}

          {activeTab === "history" &&
            (!item.logs || item.logs.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">{d.noHistory}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {item.logs.map((log) => (
                    <tr key={log.id} className="border-b last:border-0">
                      <td className="py-2 pl-3 pr-3">
                        <code className="text-xs text-muted-foreground">{log.oldVersion || "—"}</code>
                        <span className="text-muted-foreground"> → </span>
                        <code className="text-xs">{log.newVersion}</code>
                      </td>
                      <td className="py-2 pr-3 text-right text-xs text-muted-foreground">{formatAppDate(log.changedAt, dateSettings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {activeTab === "fields" && <FieldsTable item={item} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <button type="button" onClick={copyLink} className="inline-flex items-center gap-1.5 text-primary hover:underline">
          <Copy className="size-3.5" aria-hidden="true" />
          {d.copyLink}
        </button>
        <span className="ml-auto hidden md:inline">{d.keyboardHint}</span>
      </div>
    </div>
  );
}

/** Raw values, Kibana style: everything that does not change the decision lives here. */
function FieldsTable({ item }: { item: ItemDetail }) {
  const { toast } = useToast();
  const t = useTranslation();
  const fields: [string, unknown][] = [
    ["id", item.id],
    ["name", item.name],
    ["type", item.type],
    ["current_version", item.currentVersion],
    ["latest_version", item.latestVersion],
    ["installed_versions", [...new Set(item.hosts.map((h) => h.version))].join(", ") || null],
    ["hosts", item.hosts.map((h) => h.hostname).join(", ") || null],
    ["status", item.status],
    ["security_state", item.securityState],
    ["internal_score", item.internalScore],
    ["internal_severity", item.internalSeverity],
    ["external_score", item.externalScore],
    ["external_severity", item.externalSeverity],
    ["external_vector", item.externalVector],
    ["score_confidence", item.scoreConfidence],
    ["source", item.source ? `${item.source.name} (${item.source.type})` : null],
    ["check_method", item.checkMethod],
    ["last_checked", item.lastChecked],
    ["release_date", item.releaseDate],
    ["release_url", item.releaseUrl],
    ["download_url", item.downloadUrl],
    ["eol_date", item.eolDate],
    ["is_lts", item.isLts],
    ["tags", item.tags?.join(", ")],
    ["open_cves", item.vulnerabilities.map((v) => v.cveId).join(", ") || null],
    ["cvss_vectors", item.vulnerabilities.map((v) => v.cvssVector && `${v.cveId}: ${v.cvssVector}`).filter(Boolean).join("\n") || null],
  ];
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(t.vulnDetail.copied, "success");
    } catch {
      // clipboard refused: nothing to do
    }
  };
  return (
    <table className="w-full text-xs">
      <tbody>
        {fields
          .filter(([, v]) => v !== null && v !== undefined && v !== "")
          .map(([key, value]) => (
            <tr key={key} className="group border-b last:border-0">
              <td className="w-56 py-1.5 pl-3 pr-3 align-top font-mono text-muted-foreground">{key}</td>
              <td className="py-1.5 pr-3">
                <code className="whitespace-pre-wrap break-all">{String(value)}</code>
              </td>
              <td className="w-8 py-1.5 pr-2 text-right">
                <button
                  type="button"
                  onClick={() => copy(String(value))}
                  className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus:opacity-100 group-hover:opacity-100"
                  aria-label={t.vulnDetail.copy}
                >
                  <Copy className="size-3" aria-hidden="true" />
                </button>
              </td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}
