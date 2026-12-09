export function normalizeVersionParts(version: string | null | undefined): number[] {
  if (!version) return [];
  return version
    .replace(/^[^\d]*/, "")
    .replace(/[^0-9.].*$/, "")
    .split(".")
    .map((part) => Number(part))
    .filter((part) => Number.isFinite(part));
}

/**
 * Latest two-digit year a calendar version can name: next year (vendors ship
 * "26.1" builds in late 2025). A larger number is an ordinary major version
 * (Chrome 131, Firefox 99), never a year, so it is not read as a date.
 */
function maxCalendarYear(): number {
  return (new Date().getUTCFullYear() % 100) + 1;
}

/**
 * A compact calendar version writes year and month as one number: YYMM
 * (Citrix Workspace 1904, 2203.1; Ubuntu-style 2204). Returns the parts split
 * into [YY, MM, ...rest], or null when the first part is not a plausible YYMM.
 */
function splitCompactCalendar(parts: number[]): number[] | null {
  const head = parts[0];
  if (head === undefined || !Number.isInteger(head) || head < 1001 || head > 9912) return null;
  const year = Math.floor(head / 100);
  const month = head % 100;
  if (month < 1 || month > 12 || year > maxCalendarYear()) return null;
  return [year, month, ...parts.slice(1)];
}

/** A dotted calendar version starts with YY.MM (Citrix Workspace 26.10.0.31, 24.2.0). */
function isDottedCalendar(parts: number[]): boolean {
  return parts.length >= 2 && parts[0] >= 10 && parts[0] <= maxCalendarYear() && parts[1] >= 1 && parts[1] <= 12;
}

/**
 * Brings two versions to the same scheme when a vendor moved from compact
 * calendar versions (YYMM: 1904, 2203.1) to dotted ones (YY.MM: 26.10.0.31).
 * Compared digit by digit, 26.10 would sort below 1904, so an up-to-date
 * install would match every old CVE "fixed in 1904". Only the compact side is
 * rewritten, and only when the other side reads as YY.MM; every other pair
 * keeps the plain numeric comparison.
 */
function alignCalendarSchemes(ap: number[], bp: number[]): [number[], number[]] {
  const aCompact = splitCompactCalendar(ap);
  const bCompact = splitCompactCalendar(bp);
  if (aCompact && !bCompact && isDottedCalendar(bp)) return [aCompact, bp];
  if (bCompact && !aCompact && isDottedCalendar(ap)) return [ap, bCompact];
  return [ap, bp];
}

export function compareNormalizedVersions(
  a: string | null | undefined,
  b: string | null | undefined
): number {
  const [ap, bp] = alignCalendarSchemes(normalizeVersionParts(a), normalizeVersionParts(b));
  const max = Math.max(ap.length, bp.length);
  for (let i = 0; i < max; i++) {
    const av = ap[i] ?? 0;
    const bv = bp[i] ?? 0;
    if (av > bv) return 1;
    if (av < bv) return -1;
  }
  return 0;
}

export function isVersionOutdated(
  current: string | null | undefined,
  latest: string | null | undefined
): boolean {
  if (!current || !latest) return false;
  if (current === latest) return false;
  return compareNormalizedVersions(latest, current) > 0;
}

/**
 * True when the source offers a real, strictly newer version than the installed one.
 * Equivalent spellings (2.62 / 2.62.0, 26.06 / 26.6.0), an installed version ahead of the
 * source (4.101.0 vs 4.100.1) and placeholders such as 0.0.0 are not an update.
 */
export function hasNewerVersion(
  current: string | null | undefined,
  latest: string | null | undefined
): boolean {
  if (!current || !latest) return false;
  if (/^0+(\.0+)*$/.test(latest.trim())) return false;
  return isVersionOutdated(current, latest);
}

const PRERELEASE_PATTERN =
  /(?:^|[\d.\-_+~])(?:alpha|beta|rc|pre|preview|dev|nightly|canary|snapshot)(?![a-z])/i;

/**
 * True when a version string looks like a pre-release (alpha, beta, rc, nightly...).
 * Used to avoid reporting unstable builds as the "latest" version.
 */
export function isPrereleaseVersion(version: string | null | undefined): boolean {
  if (!version) return false;
  return PRERELEASE_PATTERN.test(version.trim());
}

/**
 * True when `version` belongs to the tracked branch, given as a version prefix:
 * "16" matches 16.0, 16.4.1...; "3.11" matches 3.11.x but not 3.1 or 3.12.
 * An empty branch matches everything.
 */
export function matchesBranch(version: string | null | undefined, branch: string | null | undefined): boolean {
  const wanted = normalizeVersionParts((branch ?? "").replace(/\.?[x*]$/i, ""));
  if (wanted.length === 0) return true;
  const parts = normalizeVersionParts(version);
  if (parts.length < wanted.length) return false;
  return wanted.every((part, i) => parts[i] === part);
}

/** Highest stable version of a branch among `versions` (null when none). */
export function pickLatestInBranch(versions: string[], branch: string | null | undefined): string | null {
  const candidates = versions.filter((v) => !isPrereleaseVersion(v) && matchesBranch(v, branch));
  candidates.sort(semverSortDescending);
  return candidates[0] ?? null;
}

export function semverSortDescending(a: string, b: string): number {
  return compareNormalizedVersions(a, b) * -1;
}
