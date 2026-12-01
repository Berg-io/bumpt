/**
 * Shared, pure helpers for the vulnerability views: CVSS vector reading,
 * per-CVE priority (in the spirit of Tenable's VPR: exploitation matters as
 * much as CVSS), remediation deadlines and per-host exposure.
 */
import { compareNormalizedVersions } from "@/lib/version-utils";

export type PriorityLevel = "critical" | "high" | "medium" | "low";
export type AttackVector = "network" | "adjacent" | "local" | "physical";
export type ReferenceType = "advisory" | "patch" | "exploit" | "other";

export interface VulnReference {
  url: string;
  type: ReferenceType;
}

export interface CvssVectorInfo {
  attackVector: AttackVector | null;
  /** Privileges the attacker needs: none, low or high. */
  privileges: "none" | "low" | "high" | null;
  userInteraction: boolean | null;
}

/** One machine that reports an item through a collection agent (Professional edition). */
export interface ItemHost {
  agentId: string;
  hostname: string;
  domain: string | null;
  osName: string | null;
  version: string;
  lastReportAt: string | null;
}

/** One machine with the monitored items it reports (Professional edition). */
export interface AgentHost {
  agentId: string;
  hostname: string;
  domain: string | null;
  osName: string | null;
  lastReportAt: string | null;
  items: Array<{ itemId: string; version: string }>;
}

/** Reads AV, PR and UI from a CVSS v3.x or v4.0 vector ("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/..."). */
export function parseCvssVector(vector: string | null | undefined): CvssVectorInfo {
  const info: CvssVectorInfo = { attackVector: null, privileges: null, userInteraction: null };
  if (!vector) return info;
  for (const part of vector.split("/")) {
    const [key, value] = part.split(":");
    if (key === "AV") {
      info.attackVector = ({ N: "network", A: "adjacent", L: "local", P: "physical" } as const)[value as "N"] ?? null;
    } else if (key === "PR") {
      info.privileges = ({ N: "none", L: "low", H: "high" } as const)[value as "N"] ?? null;
    } else if (key === "UI") {
      // v3: N/R, v4: N/P/A
      info.userInteraction = value === "N" ? false : value ? true : null;
    }
  }
  return info;
}

const SEVERITY_BASE: Record<string, number> = { CRITICAL: 9.5, HIGH: 7.5, MEDIUM: 5, LOW: 2.5, NONE: 0 };

export interface PriorityInput {
  cvssScore?: number | null;
  severity?: string | null;
  /** EPSS probability, 0 to 1. */
  epss?: number | null;
  isKev?: boolean | null;
  knownRansomware?: boolean | null;
  exploitPublic?: boolean | null;
  cvssVector?: string | null;
}

export function priorityLevel(score: number): PriorityLevel {
  if (score >= 9) return "critical";
  if (score >= 7) return "high";
  if (score >= 4) return "medium";
  return "low";
}

/**
 * Priority from 0 to 10. Starts from CVSS, then weighs the threat: an exploited
 * CVE (CISA KEV) is at least 9, a public exploit or a high EPSS raises the
 * score, no known exploit lowers it. A local-only vector lowers it a little.
 */
export function computeVulnPriority(input: PriorityInput): { score: number; level: PriorityLevel } {
  let score =
    typeof input.cvssScore === "number" && Number.isFinite(input.cvssScore)
      ? input.cvssScore
      : SEVERITY_BASE[(input.severity ?? "").toUpperCase()] ?? 5;
  const epss = typeof input.epss === "number" ? input.epss : null;
  const exploited = Boolean(input.isKev);
  const exploitable = exploited || Boolean(input.exploitPublic);

  if (input.exploitPublic) score += 1;
  if (epss !== null) {
    if (epss >= 0.5) score += 1;
    else if (epss >= 0.1) score += 0.5;
    else if (epss < 0.01 && !exploitable) score -= 0.5;
  }
  if (!exploitable) score -= 1.5;

  const vector = parseCvssVector(input.cvssVector);
  if (vector.attackVector === "local" || vector.attackVector === "physical") score -= 0.5;
  if (vector.attackVector === "network" && vector.privileges === "none" && vector.userInteraction === false) score += 0.3;

  if (exploited) score = Math.max(9, score + 1);
  if (input.knownRansomware) score += 0.5;

  score = Math.round(Math.min(10, Math.max(0, score)) * 10) / 10;
  return { score, level: priorityLevel(score) };
}

/** Days allowed to fix a CVE, per priority. */
export const DEFAULT_SLA_DAYS: Record<PriorityLevel, number> = { critical: 7, high: 30, medium: 90, low: 180 };

const DAY_MS = 86_400_000;

/**
 * Deadline: first detection plus the SLA of its priority, or the CISA due date
 * when that comes first.
 */
export function computeDueDate(params: {
  level: PriorityLevel;
  firstDetectedAt: Date | string;
  kevDueDate?: Date | string | null;
  slaDays?: Record<PriorityLevel, number>;
}): Date {
  const detected = new Date(params.firstDetectedAt).getTime();
  const days = (params.slaDays ?? DEFAULT_SLA_DAYS)[params.level];
  let due = detected + days * DAY_MS;
  if (params.kevDueDate) {
    const kev = new Date(params.kevDueDate).getTime();
    if (Number.isFinite(kev)) due = Math.min(due, kev);
  }
  return new Date(due);
}

/** Whole days until the deadline (negative once it has passed). */
export function daysUntil(due: Date | string, now: Date = new Date()): number {
  return Math.ceil((new Date(due).getTime() - now.getTime()) / DAY_MS);
}

/**
 * Whether a machine's version is still affected. Without a known fixed version
 * the CVE is assumed to apply (the check ran on the oldest version installed).
 */
export function isHostAffected(hostVersion: string, fixedVersion: string | null | undefined): boolean {
  if (!fixedVersion) return true;
  return compareNormalizedVersions(hostVersion, fixedVersion) < 0;
}

/** The oldest of the versions (used as the item version when several machines report it). */
export function oldestVersion(versions: string[]): string | null {
  const list = versions.filter(Boolean);
  if (list.length === 0) return null;
  return list.reduce((min, v) => (compareNormalizedVersions(v, min) < 0 ? v : min));
}

export function parseReferences(raw: string | null | undefined): VulnReference[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is VulnReference => r && typeof r.url === "string" && /^https?:\/\//i.test(r.url) && typeof r.type === "string"
    );
  } catch {
    return [];
  }
}

/**
 * Keeps the links worth showing: advisories, patches and exploits first, at
 * most `max`, without duplicates.
 */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function pickReferences(refs: VulnReference[], max = 8, onePerSite = false): VulnReference[] {
  const order: ReferenceType[] = ["advisory", "patch", "exploit", "other"];
  const seen = new Set<string>();
  const out: VulnReference[] = [];
  for (const type of order) {
    for (const ref of refs) {
      // One link per type and site: two "Advisory · seclists.org" links read as a duplicate.
      const key = `${ref.type}:${hostOf(ref.url)}`;
      if (ref.type !== type || seen.has(ref.url) || (onePerSite && seen.has(key))) continue;
      seen.add(ref.url);
      seen.add(key);
      out.push(ref);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** Severity rank for sorting, highest first. */
export const PRIORITY_RANK: Record<PriorityLevel, number> = { critical: 4, high: 3, medium: 2, low: 1 };

/** State of the last CVE lookup of an item, read from its rawMetadata. */
export interface CveScanState {
  /** A lookup for the installed version has not finished yet. */
  pending: boolean;
  /** CVE lookup is turned off in the settings. */
  disabled: boolean;
  scannedAt: string | null;
  versionQueried: string | null;
  /** NVD products searched, "vendor:product". */
  products: string[];
  total: number | null;
  /** Sources that could not be queried in the last lookup (network or HTTP error). */
  failedSources: string[];
  /** Failed sources whose previous answer (cached) was used instead. */
  staleSources: string[];
  /**
   * No source answered for the item's product (package ecosystem or CPE): an
   * empty result does not mean "no known vulnerability".
   */
  incomplete: boolean;
  /** The installed version is a placeholder (0, 0.0.0): few CVE ranges start that low. */
  placeholderVersion: boolean;
}

export function isPlaceholderVersion(version: string | null | undefined): boolean {
  return !!version && /^0+(\.0+)*$/.test(version.trim());
}

/** hasSource: items without a source are never checked, so no lookup is waiting for them. */
export function readCveScan(
  rawMetadata: string | null | undefined,
  currentVersion: string | null,
  enabled: boolean,
  hasSource = true
): CveScanState {
  type ScanMeta = {
    versionQueried?: unknown;
    updatedAt?: unknown;
    cpes?: unknown;
    total?: unknown;
    failedSources?: unknown;
    staleSources?: unknown;
    incomplete?: unknown;
  };
  let meta: ScanMeta | null = null;
  try {
    const parsed = rawMetadata ? (JSON.parse(rawMetadata) as { cveMetadata?: ScanMeta | null }) : null;
    meta = parsed?.cveMetadata && typeof parsed.cveMetadata === "object" ? parsed.cveMetadata : null;
  } catch {
    meta = null;
  }
  const versionQueried = typeof meta?.versionQueried === "string" ? meta.versionQueried : null;
  const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);
  const failedSources = strings(meta?.failedSources);
  return {
    pending: enabled && hasSource && !!currentVersion && (!meta || versionQueried !== currentVersion),
    disabled: !enabled,
    scannedAt: typeof meta?.updatedAt === "string" ? meta.updatedAt : null,
    versionQueried,
    products: Array.isArray(meta?.cpes) ? meta.cpes.filter((v): v is string => typeof v === "string") : [],
    total: typeof meta?.total === "number" ? meta.total : null,
    failedSources,
    staleSources: strings(meta?.staleSources),
    // Lookups recorded before coverage was tracked: any failed source made them incomplete.
    incomplete: typeof meta?.incomplete === "boolean" ? meta.incomplete : failedSources.length > 0,
    placeholderVersion: isPlaceholderVersion(currentVersion),
  };
}
