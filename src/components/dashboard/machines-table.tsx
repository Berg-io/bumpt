"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ChevronRight, Monitor, ShieldCheck } from "lucide-react";
import { Tag } from "@/components/ui/tag";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import type { PriorityLevel } from "@/lib/vulnerabilities";
import { CveCountChip, DeadlineCell, KevBadge, PriorityBadge, fill, type VulnViewDto } from "@/components/dashboard/vuln-ui";

interface MachineDto {
  agentId: string;
  hostname: string;
  domain: string | null;
  osName: string | null;
  lastReportAt: string | null;
  software: Array<{
    itemId: string;
    name: string;
    type: string;
    version: string;
    latestVersion: string | null;
    outdated: boolean;
    riskAccepted: boolean;
    vulnerabilities: VulnViewDto[];
  }>;
  softwareCount: number;
  outdatedCount: number;
  openCves: number;
  topPriority: { score: number; level: PriorityLevel } | null;
  kev: boolean;
  overdue: number;
}

/** Dashboard view "by machine": what each computer runs and what is still open on it. */
export function MachinesTable({ search, onOpenItem }: { search: string; onOpenItem?: (id: string) => void }) {
  const t = useTranslation();
  const d = t.vulnDetail;
  const dateSettings = useDateSettings();
  const [machines, setMachines] = useState<MachineDto[] | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetch("/api/machines")
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((body: { data: MachineDto[] }) => {
        if (cancelled) return;
        setMachines(body.data);
        if (body.data[0]) setOpen(new Set([body.data[0].agentId]));
      })
      .catch(() => !cancelled && setMachines([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!machines) return [];
    const q = search.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.hostname.toLowerCase().includes(q) ||
        (m.osName ?? "").toLowerCase().includes(q) ||
        m.software.some((s) => s.name.toLowerCase().includes(q) || s.vulnerabilities.some((v) => v.cveId.toLowerCase().includes(q)))
    );
  }, [machines, search]);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (machines === null) {
    return (
      <div className="flex justify-center py-12">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }
  if (filtered.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <Monitor className="mb-3 h-12 w-12 opacity-50" />
        <p>{d.noMachines}</p>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[52rem]">
        <thead>
          <tr className="border-b text-left text-sm text-muted-foreground">
            <th className="pb-3 pl-6 pr-4 font-medium">{d.colHost}</th>
            <th className="pb-3 pr-4 font-medium">{d.colSystem}</th>
            <th className="pb-3 pr-4 font-medium">{d.colSoftwareCount}</th>
            <th className="pb-3 pr-4 font-medium">{d.tabVulns}</th>
            <th className="pb-3 pr-4 font-medium">{d.colPriority}</th>
            <th className="pb-3 pr-4 font-medium">{d.colLastReport}</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((m) => {
            const isOpen = open.has(m.agentId);
            return (
              <Fragment key={m.agentId}>
                <tr
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggle(m.agentId)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(m.agentId);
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
                      <code className="text-sm font-semibold">{m.hostname}</code>
                    </span>
                    {m.domain && <p className="ml-[22px] text-[11px] text-muted-foreground">{m.domain}</p>}
                  </td>
                  <td className="py-3 pr-4 align-top text-sm text-muted-foreground">{m.osName || "—"}</td>
                  <td className="py-3 pr-4 align-top text-sm">
                    {fill(m.softwareCount === 1 ? d.softwareOne : d.softwareMany, { count: m.softwareCount })}
                    {m.outdatedCount > 0 && (
                      <span className="text-st-warn"> · {fill(d.softwareOutdated, { count: m.outdatedCount })}</span>
                    )}
                  </td>
                  <td className="py-3 pr-4 align-top">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {m.openCves > 0 ? (
                        <CveCountChip count={m.openCves} level={m.topPriority?.level ?? null} />
                      ) : (
                        <span className="text-xs text-st-ok">{d.noOpenCves}</span>
                      )}
                      {m.kev && <KevBadge />}
                      {m.overdue > 0 && <span className="text-xs font-semibold text-st-bad">{fill(d.overdueCount, { count: m.overdue })}</span>}
                    </div>
                  </td>
                  <td className="py-3 pr-4 align-top">{m.topPriority ? <PriorityBadge priority={m.topPriority} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="py-3 pr-4 align-top text-sm text-muted-foreground">{formatAppDate(m.lastReportAt, dateSettings)}</td>
                </tr>
                {isOpen && (
                  <tr className="border-b bg-muted/30 hover:bg-muted/30">
                    <td colSpan={6} className="border-l-[3px] border-l-primary px-4 py-4 pl-10">
                      <div className="overflow-x-auto rounded-lg border bg-card">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b text-left text-[11.5px] text-muted-foreground">
                              <th className="py-2 pl-3 pr-3 font-medium">{d.colSoftware}</th>
                              <th className="py-2 pr-3 font-medium">{d.colInstalled}</th>
                              <th className="py-2 pr-3 font-medium">{d.colLatest}</th>
                              <th className="py-2 pr-3 font-medium">{d.tabVulns}</th>
                              <th className="py-2 pr-3 font-medium">{d.colPriority}</th>
                              <th className="py-2 pr-3 font-medium">{d.colDeadline}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {m.software.map((s) => {
                              const worst = s.vulnerabilities[0];
                              const earliest = [...s.vulnerabilities].sort((a, b) => a.daysLeft - b.daysLeft)[0];
                              return (
                                <tr key={s.itemId} className="border-b last:border-0">
                                  <td className="py-2 pl-3 pr-3">
                                    {onOpenItem ? (
                                      <button
                                        type="button"
                                        onClick={() => onOpenItem(s.itemId)}
                                        className="text-left font-medium hover:text-primary hover:underline"
                                        title={d.openSoftware}
                                      >
                                        {s.name}
                                      </button>
                                    ) : (
                                      <span className="font-medium">{s.name}</span>
                                    )}
                                  </td>
                                  <td className="py-2 pr-3">
                                    <Tag tone={s.vulnerabilities.length > 0 ? "danger" : s.outdated ? "warning" : "success"} mono>
                                      {s.version}
                                    </Tag>
                                  </td>
                                  <td className="py-2 pr-3">
                                    <code className="text-xs text-muted-foreground">{s.latestVersion || "—"}</code>
                                  </td>
                                  <td className="py-2 pr-3">
                                    {s.vulnerabilities.length > 0 ? (
                                      <span className="inline-flex flex-wrap items-center gap-1.5">
                                        <CveCountChip count={s.vulnerabilities.length} level={worst?.priority.level ?? null} />
                                        {s.vulnerabilities.some((v) => v.isKev) && <KevBadge />}
                                        {worst && <code className="text-[11px] text-muted-foreground">{worst.cveId}</code>}
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 text-xs text-st-ok">
                                        <ShieldCheck className="size-3.5" aria-hidden="true" />
                                        {d.none}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 pr-3">{worst ? <PriorityBadge priority={worst.priority} /> : <span className="text-muted-foreground">—</span>}</td>
                                  <td className="py-2 pr-3">{earliest ? <DeadlineCell v={earliest} accepted={s.riskAccepted} /> : <span className="text-muted-foreground">—</span>}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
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
