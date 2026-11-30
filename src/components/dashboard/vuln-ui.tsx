"use client";

import { ExternalLink, Wrench, Bug, FileText, Link2 } from "lucide-react";
import { Tag } from "@/components/ui/tag";
import { useTranslation, useDateSettings } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import { DEFAULT_SLA_DAYS, type PriorityLevel, type VulnReference } from "@/lib/vulnerabilities";

/** Client copy of the VulnView sent by the API (dates as strings). */
export interface VulnViewDto {
  cveId: string;
  summary: string | null;
  severity: string | null;
  cvssScore: number | null;
  cvssVector: string | null;
  attackVector: string | null;
  privileges: string | null;
  userInteraction: boolean | null;
  epss: number | null;
  isKev: boolean;
  kevAddedAt: string | null;
  kevDueDate: string | null;
  knownRansomware: boolean;
  exploitPublic: boolean;
  cwe: string[];
  references: VulnReference[];
  fixedVersion: string | null;
  publishedAt: string | null;
  firstDetectedAt: string;
  sources: string[];
  priority: { score: number; level: PriorityLevel };
  dueDate: string;
  daysLeft: number;
  affectedHosts?: string[];
}

export interface HostViewDto {
  agentId: string;
  hostname: string;
  domain: string | null;
  osName: string | null;
  version: string;
  lastReportAt: string | null;
  affected: boolean;
  openCves: number;
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => (values[k] !== undefined ? String(values[k]) : ""));
}

/** Tenable-style colours: dark red, red, orange, yellow. */
export const PRIORITY_COLORS: Record<PriorityLevel, string> = {
  critical: "#91243e",
  high: "#dd4b50",
  medium: "#f18c43",
  low: "#f8c851",
};

export function usePriorityLabel() {
  const t = useTranslation();
  return (level: PriorityLevel) => t.vulnDetail.levels[level];
}

export function PrioritySquare({ level, className }: { level: PriorityLevel; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block size-2.5 shrink-0 rounded-[2px]", className)}
      style={{ backgroundColor: PRIORITY_COLORS[level] }}
    />
  );
}

export function PriorityBadge({ priority }: { priority: { score: number; level: PriorityLevel } }) {
  const t = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold" title={t.vulnDetail.priorityHint}>
      <PrioritySquare level={priority.level} />
      {t.vulnDetail.levels[priority.level]}
      <span className="font-mono font-medium text-muted-foreground tabular-nums">{priority.score.toFixed(1)}</span>
    </span>
  );
}

/** "3 CVE" chip coloured by the worst priority, for the item rows. */
export function CveCountChip({ count, level }: { count: number; level: PriorityLevel | null }) {
  const t = useTranslation();
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-border bg-card px-1.5 text-[11px] font-semibold leading-none"
      title={level ? `${t.vulnDetail.priority}: ${t.vulnDetail.levels[level]}` : undefined}
    >
      {level && <PrioritySquare level={level} className="size-2" />}
      {count} CVE
    </span>
  );
}

export function KevBadge() {
  const t = useTranslation();
  return (
    <span
      className="inline-flex h-5 shrink-0 items-center rounded bg-[hsl(270_45%_42%)] px-1.5 text-[10.5px] font-bold tracking-wide text-white dark:bg-[hsl(270_45%_55%)]"
      title={t.vulnDetail.kevHint}
    >
      KEV
    </span>
  );
}

export function ExploitCell({ v }: { v: VulnViewDto }) {
  const t = useTranslation();
  const d = t.vulnDetail;
  return (
    <div className="space-y-0.5">
      <div className="flex flex-wrap items-center gap-1">
        {v.isKev && <KevBadge />}
        {!v.isKev && v.exploitPublic && <Tag tone="warning">{d.exploitPublic}</Tag>}
        {v.knownRansomware && <Tag tone="danger">{d.ransomware}</Tag>}
        {!v.isKev && !v.exploitPublic && <span className="text-xs text-muted-foreground">{d.noKnownExploit}</span>}
      </div>
      {typeof v.epss === "number" && (
        <p className="text-[11px] text-muted-foreground">{fill(d.epss, { value: (v.epss * 100).toFixed(1) })}</p>
      )}
    </div>
  );
}

export function useVectorLabels() {
  const t = useTranslation();
  const d = t.vulnDetail;
  return (v: Pick<VulnViewDto, "attackVector" | "privileges" | "userInteraction">) => {
    const vector =
      v.attackVector === "network"
        ? d.vectorNetwork
        : v.attackVector === "adjacent"
          ? d.vectorAdjacent
          : v.attackVector === "local"
            ? d.vectorLocal
            : v.attackVector === "physical"
              ? d.vectorPhysical
              : null;
    const details = [
      v.privileges === "none" ? d.noAuth : v.privileges ? d.authRequired : null,
      v.userInteraction === false ? d.noInteraction : v.userInteraction ? d.userInteraction : null,
    ].filter(Boolean) as string[];
    return { vector, details };
  };
}

export function VectorCell({ v }: { v: VulnViewDto }) {
  const labels = useVectorLabels()(v);
  if (!labels.vector) return <span className="text-xs text-muted-foreground">—</span>;
  return (
    <div className="text-xs">
      <p>{labels.vector}</p>
      {labels.details.length > 0 && <p className="text-[11px] text-muted-foreground">{labels.details.join(" · ")}</p>}
    </div>
  );
}

export function CvssCell({ v }: { v: VulnViewDto }) {
  if (typeof v.cvssScore !== "number") return <span className="text-xs text-muted-foreground">—</span>;
  const level: PriorityLevel = v.cvssScore >= 9 ? "critical" : v.cvssScore >= 7 ? "high" : v.cvssScore >= 4 ? "medium" : "low";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums">
      {v.cvssScore.toFixed(1)}
      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-border">
        <span className="block h-full" style={{ width: `${v.cvssScore * 10}%`, backgroundColor: PRIORITY_COLORS[level] }} />
      </span>
    </span>
  );
}

export function DeadlineCell({ v, accepted }: { v: Pick<VulnViewDto, "daysLeft" | "priority" | "isKev" | "kevDueDate" | "dueDate">; accepted?: boolean }) {
  const t = useTranslation();
  const d = t.vulnDetail;
  if (accepted) {
    return <Tag tone="accepted">{d.accepted}</Tag>;
  }
  const label =
    v.daysLeft < 0 ? fill(d.overdueBy, { days: -v.daysLeft }) : v.daysLeft === 0 ? d.dueToday : fill(d.dueIn, { days: v.daysLeft });
  const kevFirst = v.isKev && v.kevDueDate && new Date(v.kevDueDate).getTime() <= new Date(v.dueDate).getTime();
  return (
    <div className="text-xs">
      <p className={cn("font-medium whitespace-nowrap", v.daysLeft < 0 && "font-semibold text-st-bad")}>{label}</p>
      <p className="text-[11px] text-muted-foreground whitespace-nowrap">
        {kevFirst ? d.kevDeadline : fill(d.slaLabel, { level: d.levels[v.priority.level], days: DEFAULT_SLA_DAYS[v.priority.level] })}
      </p>
    </div>
  );
}

/** Small squares, one per machine: red when affected. */
export function HostDots({ hosts, affected }: { hosts: string[]; affected: string[] }) {
  if (hosts.length === 0 || hosts.length > 24) return null;
  return (
    <span className="ml-1.5 inline-flex gap-0.5 align-middle">
      {hosts.map((h) => (
        <span
          key={h}
          title={h}
          className={cn("size-2 rounded-[2px]", affected.includes(h) ? "bg-st-bad-dot" : "bg-st-ok-dot")}
        />
      ))}
    </span>
  );
}

function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Links to fix or understand a CVE: advisories and patches first, then NVD and CISA. */
export function CveLinks({ v }: { v: VulnViewDto }) {
  const t = useTranslation();
  const d = t.vulnDetail;
  const icons = { advisory: FileText, patch: Wrench, exploit: Bug, other: Link2 } as const;
  const labels = { advisory: d.linkAdvisory, patch: d.linkPatch, exploit: d.linkExploit, other: d.linkOther } as const;
  const linkClass = "inline-flex items-center gap-1 text-primary hover:underline";
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
      {v.references
        .filter((r) => r.type !== "other")
        .map((ref) => {
          const Icon = icons[ref.type];
          return (
            <a key={ref.url} href={ref.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
              <Icon className="size-3.5" aria-hidden="true" />
              {labels[ref.type]} · {hostLabel(ref.url)}
            </a>
          );
        })}
      <a href={`https://nvd.nist.gov/vuln/detail/${v.cveId}`} target="_blank" rel="noopener noreferrer" className={linkClass}>
        <ExternalLink className="size-3.5" aria-hidden="true" />
        NVD
      </a>
      {v.isKev && (
        <a
          href={`https://www.cisa.gov/known-exploited-vulnerabilities-catalog?search_api_fulltext=${v.cveId}`}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          CISA KEV
        </a>
      )}
    </div>
  );
}

/** The three blocks shown when a CVE is unfolded: what it is, exploitation, fix. */
export function CveDetail({ v, hostVersions }: { v: VulnViewDto; hostVersions?: Record<string, string> }) {
  const t = useTranslation();
  const dateSettings = useDateSettings();
  const d = t.vulnDetail;
  const labels = useVectorLabels()(v);
  const label = "mb-1 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground";
  return (
    <div className="space-y-3">
      <div className="grid gap-4 text-xs md:grid-cols-[1.3fr_1fr_1fr]">
        <div>
          <p className={label}>{d.whatItIs}</p>
          <p className="break-words">{v.summary || "—"}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {[
              v.cwe.join(", "),
              v.publishedAt ? fill(d.publishedOn, { date: formatAppDate(v.publishedAt, dateSettings, "date") }) : null,
              labels.vector ? [labels.vector, ...labels.details].join(", ") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div>
          <p className={label}>{d.exploitation}</p>
          {v.isKev ? (
            <p className="flex flex-wrap items-center gap-1">
              <KevBadge />
              {fill(d.kevAdded, {
                date: formatAppDate(v.kevAddedAt, dateSettings, "date"),
                due: formatAppDate(v.kevDueDate, dateSettings, "date"),
              })}
            </p>
          ) : v.exploitPublic ? (
            <p>{d.exploitAvailable}</p>
          ) : (
            <p className="text-muted-foreground">{d.noExploit}</p>
          )}
          {v.knownRansomware && <p className="mt-1 font-medium text-st-bad">{d.ransomwareLong}</p>}
          {typeof v.epss === "number" && (
            <p className="mt-1 text-[11px] text-muted-foreground">{fill(d.epssLong, { value: (v.epss * 100).toFixed(1) })}</p>
          )}
        </div>
        <div>
          <p className={label}>{d.fix}</p>
          <p>{v.fixedVersion ? fill(d.fixedInVersion, { version: v.fixedVersion }) : d.noFixKnown}</p>
          {v.sources.length > 0 && <p className="mt-1 text-[11px] text-muted-foreground">{fill(d.sources, { list: v.sources.join(", ") })}</p>}
        </div>
      </div>
      <CveLinks v={v} />
      {v.affectedHosts && hostVersions && Object.keys(hostVersions).length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">{d.affectedHostsLabel}</span>
          {v.affectedHosts.length === 0 ? (
            <span className="text-st-ok">{d.none}</span>
          ) : (
            v.affectedHosts.map((h) => (
              <Tag key={h} mono>
                {h} <span className="opacity-70">{hostVersions[h]}</span>
              </Tag>
            ))
          )}
        </div>
      )}
    </div>
  );
}
