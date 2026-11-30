"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ArrowUp, ChevronRight, ShieldCheck, ShieldOff } from "lucide-react";
import { Tag } from "@/components/ui/tag";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import {
  CveDetail,
  DeadlineCell,
  ExploitCell,
  HostDots,
  PriorityBadge,
  fill,
  type HostViewDto,
  type VulnViewDto,
} from "@/components/dashboard/vuln-ui";

interface CveGroupDto extends Omit<VulnViewDto, "affectedHosts"> {
  items: Array<{
    id: string;
    name: string;
    type: string;
    currentVersion: string | null;
    latestVersion: string | null;
    riskAccepted: boolean;
    hosts: HostViewDto[];
  }>;
  affectedHostCount: number;
  hostCount: number;
}

/**
 * Dashboard view "by vulnerability": one row per open CVE, the deadline-missed
 * ones first, unfolding into the CVE detail and a machine × version grid.
 */
export function VulnerabilitiesTable({ search, onOpenItem }: { search: string; onOpenItem?: (id: string) => void }) {
  const t = useTranslation();
  const d = t.vulnDetail;
  const dateSettings = useDateSettings();
  const [groups, setGroups] = useState<CveGroupDto[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/vulnerabilities")
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((body: { data: CveGroupDto[] }) => {
        if (cancelled) return;
        setGroups(body.data);
        if (body.data[0]) setOpen(new Set([body.data[0].cveId]));
      })
      .catch(() => !cancelled && setGroups([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!groups) return [];
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.cveId.toLowerCase().includes(q) ||
        (g.summary ?? "").toLowerCase().includes(q) ||
        g.items.some((i) => i.name.toLowerCase().includes(q) || i.hosts.some((h) => h.hostname.toLowerCase().includes(q)))
    );
  }, [groups, search]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (groups === null) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (filtered.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <ShieldCheck className="mb-3 h-12 w-12 opacity-50" />
        <p>{d.noOpenCves}</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[56rem]">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th className="pb-3 pl-6 pr-4 font-medium">CVE</th>
            <th className="pb-3 pr-4 font-medium">{d.colPriority}</th>
            <th className="pb-3 pr-4 font-medium">{d.colExploitation}</th>
            <th className="pb-3 pr-4 font-medium">{d.colSoftware}</th>
            <th className="pb-3 pr-4 font-medium">{d.colHosts}</th>
            <th className="pb-3 pr-4 font-medium">{d.colFixedIn}</th>
            <th className="pb-3 pr-4 font-medium">{d.colDeadline}</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((g) => {
            const isOpen = open.has(g.cveId);
            const allAccepted = g.items.every((i) => i.riskAccepted);
            const allHosts = g.items.flatMap((i) => i.hosts);
            const affected = g.items.flatMap((i) => i.hosts.filter((h) => h.affected).map((h) => h.hostname));
            return (
              <Fragment key={g.cveId}>
                <tr
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggle(g.cveId)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(g.cveId);
                    }
                  }}
                  className={cn(
                    "cursor-pointer border-b transition-colors last:border-0 hover:bg-muted/50",
                    isOpen && "bg-primary/5 hover:bg-primary/10 [&>td:first-child]:shadow-[inset_3px_0_0_hsl(var(--primary))]"
                  )}
                >
                  <td className="py-3 pl-3 pr-4 align-top">
                    <span className="inline-flex items-center gap-1.5">
                      <ChevronRight
                        className={cn("h-4 w-4 text-muted-foreground transition-transform", isOpen && "rotate-90 text-primary")}
                        aria-hidden="true"
                      />
                      <code className="whitespace-nowrap text-sm font-semibold">{g.cveId}</code>
                    </span>
                    {g.summary && <p className="ml-[22px] max-w-[22rem] truncate text-[11px] text-muted-foreground">{g.summary}</p>}
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <PriorityBadge priority={g.priority} />
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <ExploitCell v={g} />
                  </td>
                  <td className="py-3 pr-4 align-top text-sm">{g.items.map((i) => i.name).join(", ")}</td>
                  <td className="whitespace-nowrap py-3 pr-4 align-top text-sm">
                    {g.hostCount > 0 ? (
                      <>
                        <b className="text-st-bad">{g.affectedHostCount}</b>
                        <span className="text-muted-foreground"> / {g.hostCount}</span>
                        <HostDots hosts={allHosts.map((h) => h.hostname)} affected={affected} />
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <code className="text-xs">{g.fixedVersion || "—"}</code>
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <DeadlineCell v={g} accepted={allAccepted} />
                  </td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-muted/30 hover:bg-muted/30">
                    <td colSpan={7} className="border-l-[3px] border-l-primary px-4 py-4 pl-10">
                      <div className="space-y-3">
                        <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
                          <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{d.recommendedAction}</p>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            {g.items.map((i) => (
                              <span key={i.id} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                                <ArrowUp className="size-4" aria-hidden="true" />
                                {i.latestVersion
                                  ? fill(d.updateItemTo, { name: i.name, version: i.latestVersion })
                                  : g.fixedVersion
                                    ? fill(d.updateItemTo, { name: i.name, version: g.fixedVersion })
                                    : i.name}
                                {i.riskAccepted && (
                                  <Tag tone="accepted">
                                    <ShieldOff aria-hidden="true" />
                                    {t.rowActions.riskAccepted}
                                  </Tag>
                                )}
                                {onOpenItem && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenItem(i.id)}
                                    className="text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                  >
                                    {d.openSoftware}
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                          {affected.length > 0 && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {fill(affected.length === 1 ? d.onHostsOne : d.onHosts, { count: affected.length, list: affected.join(", ") })}
                            </p>
                          )}
                        </div>
                        <div className="rounded-lg border bg-card p-3">
                          <CveDetail v={g} />
                        </div>
                        {allHosts.length > 0 && (
                          <div className="overflow-x-auto rounded-lg border bg-card">
                            <table className="w-full text-sm">
                              <thead>
                                <tr className="border-b text-left text-[11.5px] text-muted-foreground">
                                  <th className="py-2 pl-3 pr-3 font-medium">{d.colHost}</th>
                                  <th className="py-2 pr-3 font-medium">{d.colSystem}</th>
                                  {g.items.map((i) => (
                                    <th key={i.id} className="py-2 pr-3 font-medium">
                                      {i.name}
                                    </th>
                                  ))}
                                  <th className="py-2 pr-3 font-medium">{d.colLastReport}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {[...new Map(allHosts.map((h) => [h.hostname, h])).values()]
                                  .sort((a, b) => Number(b.affected) - Number(a.affected) || a.hostname.localeCompare(b.hostname))
                                  .map((h) => (
                                    <tr key={h.hostname} className="border-b last:border-0">
                                      <td className="py-2 pl-3 pr-3">
                                        <code className="text-[12.5px] font-medium">{h.hostname}</code>
                                      </td>
                                      <td className="py-2 pr-3 text-xs text-muted-foreground">{h.osName || "—"}</td>
                                      {g.items.map((i) => {
                                        const hv = i.hosts.find((x) => x.hostname === h.hostname);
                                        return (
                                          <td key={i.id} className="py-2 pr-3">
                                            {hv ? (
                                              <Tag tone={hv.affected ? "danger" : "success"} mono>
                                                {hv.version}
                                              </Tag>
                                            ) : (
                                              <span className="text-xs text-muted-foreground">—</span>
                                            )}
                                          </td>
                                        );
                                      })}
                                      <td className="py-2 pr-3 text-xs text-muted-foreground">{formatAppDate(h.lastReportAt, dateSettings)}</td>
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
