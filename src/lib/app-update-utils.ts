/**
 * Pure helpers for the "new Bumpt version" notice: no database, no network,
 * so they can be unit tested. The check itself lives in app-update.ts.
 */

export interface GithubRelease {
  tag_name?: unknown;
  html_url?: unknown;
  body?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
}

export interface ParsedRelease {
  version: string;
  url: string | null;
  security: boolean;
  publishedAt: string | null;
}

export interface UpdateSummary {
  latestVersion: string | null;
  releaseUrl: string | null;
  /** Every published version that the release notes mark as a security fix. */
  securityVersions: string[];
}

const VERSION_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/** "community/v0.5.0", "pro/v0.5.0", "v0.5.0" or "0.5.0" -> "0.5.0"; anything else -> null. */
export function versionFromTag(tag: unknown): string | null {
  if (typeof tag !== "string") return null;
  const bare = tag.trim().replace(/^(?:community|pro)\//i, "").replace(/^v/i, "");
  return VERSION_RE.test(bare) ? bare : null;
}

/** Numeric X.Y.Z comparison: negative if a < b, 0 if equal, positive if a > b. Invalid versions sort first. */
export function compareVersions(a: string | null | undefined, b: string | null | undefined): number {
  const pa = a ? VERSION_RE.exec(a) : null;
  const pb = b ? VERSION_RE.exec(b) : null;
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(pa[i]) - Number(pb[i]);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * A release fixes a vulnerability when its notes have a "Security:" entry
 * (written by scripts/generate-release-notes.mjs) or a "## Security" heading.
 */
export function isSecurityRelease(body: unknown): boolean {
  if (typeof body !== "string" || !body) return false;
  return /^\s*[-*]\s*security\s*:/im.test(body) || /^#{2,3}\s*security\b/im.test(body);
}

export function parseRelease(release: GithubRelease): ParsedRelease | null {
  if (release.draft === true || release.prerelease === true) return null;
  const version = versionFromTag(release.tag_name);
  if (!version) return null;
  const url = typeof release.html_url === "string" && release.html_url.startsWith("https://") ? release.html_url : null;
  return {
    version,
    url,
    security: isSecurityRelease(release.body),
    publishedAt: typeof release.published_at === "string" ? release.published_at : null,
  };
}

/** Latest published version, its page, and every version marked as a security fix. */
export function summarizeReleases(releases: unknown): UpdateSummary {
  const parsed = (Array.isArray(releases) ? releases : [])
    .map((release) => (release && typeof release === "object" ? parseRelease(release as GithubRelease) : null))
    .filter((release): release is ParsedRelease => release !== null)
    .sort((a, b) => compareVersions(b.version, a.version));
  const latest = parsed[0] ?? null;
  return {
    latestVersion: latest?.version ?? null,
    releaseUrl: latest?.url ?? null,
    securityVersions: [...new Set(parsed.filter((release) => release.security).map((release) => release.version))],
  };
}

/** True when a version newer than the installed one, up to the latest, fixes a vulnerability. */
export function hasPendingSecurityFix(current: string, latest: string | null, securityVersions: string[]): boolean {
  if (!latest) return false;
  return securityVersions.some(
    (version) => compareVersions(version, current) > 0 && compareVersions(version, latest) <= 0
  );
}
