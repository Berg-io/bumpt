/**
 * Release track of an item: some products ship two lines side by side, each
 * with its own versions and its own CVEs. Citrix Workspace has its Current
 * Releases (CR, 2409, 2411...) and its Long Term Service Releases (LTSR 2402
 * CU1, CU2...); Firefox and Thunderbird have their ESR; Windows has LTSC.
 *
 * The track is set per item in its source parameters (`releaseTrack`), or
 * guessed from its name ("Citrix Workspace 2402 LTSR"). It is used:
 *  - in CVE matching: NVD tags the statements of one line in the CPE
 *    sw_edition field ("ltsr" for LTSR, "-" for CR), CVE JSON 5 records in
 *    their version strings ("2402 LTSR CU1");
 *  - in update detection: a known product follows the package of its line
 *    (winget Citrix.Workspace.LTSR instead of Citrix.Workspace).
 */

/** "current": the main line (CR, rapid release). "lts": a long term line (LTSR, LTS, ESR, LTSC). */
export type ReleaseTrack = "current" | "lts";

export const RELEASE_TRACKS: ReleaseTrack[] = ["current", "lts"];

/** Source parameter holding the track ("channel" is taken by the Chrome source). */
export const RELEASE_TRACK_PARAM = "releaseTrack";

export function parseReleaseTrack(value: unknown): ReleaseTrack | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  if (v === "lts" || v === "current") return v;
  return wordTrack(v);
}

const LTS_WORDS = new Set([
  "lts",
  "ltsr",
  "ltsc",
  "esr",
  "ltss",
  "extended_support",
  "extended_support_release",
  "long_term_support",
  "long_term_service_release",
  "long_term_servicing_channel",
]);
const CURRENT_WORDS = new Set(["cr", "current", "current_release", "rapid_release"]);

/** Track named by a single word ("ltsr", "esr", "cr"), null for anything else. */
function wordTrack(word: string): ReleaseTrack | null {
  const w = word.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (LTS_WORDS.has(w)) return "lts";
  if (CURRENT_WORDS.has(w)) return "current";
  return null;
}

/**
 * Track named anywhere in a free text: a product name ("Citrix Workspace 2402
 * LTSR", "Firefox ESR") or a CVE JSON 5 version ("2203.1 LTSR CU5", "2402 CR").
 */
export function textTrack(text: string | null | undefined): ReleaseTrack | null {
  if (!text) return null;
  if (/\b(ltsr|ltsc|lts|esr)\b|long[\s-]term|extended support/i.test(text)) return "lts";
  if (/\bcr\b|current release/i.test(text)) return "current";
  return null;
}

/** Track of an item: its explicit setting, otherwise guessed from its name. Null when unknown. */
export function itemReleaseTrack(input: { sourceParams?: Record<string, string> | null; name?: string | null }): ReleaseTrack | null {
  return parseReleaseTrack(input.sourceParams?.[RELEASE_TRACK_PARAM]) ?? textTrack(input.name);
}

/**
 * Edition a CPE statement is restricted to, from its sw_edition field (or the
 * legacy edition field): "lts" / "current" for a named line, "none" for "-"
 * (no edition: the main line when the CVE names lines elsewhere), "any" for
 * "*" or an edition that is not a release line ("enterprise").
 */
export function cpeEditionTrack(criteria: string): ReleaseTrack | "none" | "any" {
  const parts = criteria.toLowerCase().split(":");
  if (parts[0] !== "cpe" || parts[1] !== "2.3") return "any";
  const swEdition = parts[9] ?? "*";
  const edition = parts[7] ?? "*";
  for (const field of [swEdition, edition]) {
    const track = field && field !== "*" && field !== "-" ? wordTrack(field) : null;
    if (track) return track;
  }
  return swEdition === "-" ? "none" : "any";
}

/**
 * Keeps the CPE statements that can apply to an item of `track`. When the
 * CVE names release lines at all, a statement with no edition ("-") is the
 * main line and does not apply to a long term install; statements of the
 * other named line never apply. Without a track, everything is kept.
 */
export function filterCpeStatementsByTrack<T extends { criteria: string }>(statements: T[], track: ReleaseTrack | null | undefined): T[] {
  if (!track) return statements;
  const editions = statements.map((statement) => cpeEditionTrack(statement.criteria));
  const namesLines = editions.some((edition) => edition === "lts" || edition === "current");
  return statements.filter((_, index) => {
    const edition = editions[index];
    if (edition === "any") return true;
    if (edition === "none") return track === "current" || !namesLines;
    return edition === track;
  });
}

/**
 * Same for CVE JSON 5 version entries of one "affected" block: an entry whose
 * version text names a line ("2203 LTSR") applies to that line only; when
 * some entries name the long term line, the unnamed ones are the main line.
 * A line named in the block's product ("... LTSR for Windows") covers all its entries.
 */
export function filterVersionEntriesByTrack<T extends { version?: string; lessThan?: string; lessThanOrEqual?: string; status?: string }>(
  entries: T[],
  track: ReleaseTrack | null | undefined,
  blockText?: string | null
): T[] {
  if (!track) return entries;
  const blockTrack = textTrack(blockText);
  if (blockTrack) return blockTrack === track ? entries : [];
  const tracks = entries.map((entry) => textTrack([entry.version, entry.lessThan, entry.lessThanOrEqual].filter(Boolean).join(" ")));
  const namesLts = tracks.includes("lts");
  return entries.filter((_, index) => {
    const entryTrack = tracks[index];
    if (entryTrack) return entryTrack === track;
    // An unnamed "unaffected" entry (a fixed build) is kept: it can only remove a finding.
    return track === "current" || !namesLts || (entries[index].status ?? "").toLowerCase() === "unaffected";
  });
}

/**
 * Packages that exist once per release line. When an item follows one line,
 * its version source is switched to that line's package, so that an LTSR
 * install is compared with the latest LTSR and not with the latest CR.
 */
interface TrackPackage {
  sourceType: string;
  param: string;
  current: string;
  lts: string;
}

const TRACK_PACKAGES: TrackPackage[] = [
  { sourceType: "winget", param: "packageId", current: "Citrix.Workspace", lts: "Citrix.Workspace.LTSR" },
  { sourceType: "winget", param: "packageId", current: "Mozilla.Firefox", lts: "Mozilla.Firefox.ESR" },
  { sourceType: "winget", param: "packageId", current: "Mozilla.Thunderbird", lts: "Mozilla.Thunderbird.ESR" },
  { sourceType: "chocolatey", param: "package", current: "firefox", lts: "firefoxesr" },
];

/**
 * Packages of a source that has no LTS package of its own: an LTS item is
 * routed to another source that has one (Chocolatey only has the Citrix CR).
 */
const LTS_REROUTES: Array<{ sourceType: string; param: string; value: string; to: { sourceType: string; params: Record<string, string> } }> = [
  { sourceType: "chocolatey", param: "package", value: "citrix-workspace", to: { sourceType: "winget", params: { packageId: "Citrix.Workspace.LTSR" } } },
];

/**
 * Version source to ask for an item following `track`: the same one, or the
 * package of its line for a product published once per line. Other
 * parameters (branch, currentVersion...) are kept.
 */
export function routeForTrack(
  sourceType: string,
  params: Record<string, string>,
  track: ReleaseTrack | null | undefined
): { sourceType: string; params: Record<string, string> } {
  if (!track) return { sourceType, params };
  for (const entry of TRACK_PACKAGES) {
    if (entry.sourceType !== sourceType) continue;
    const value = (params[entry.param] ?? "").trim().toLowerCase();
    if (value !== entry.current.toLowerCase() && value !== entry.lts.toLowerCase()) continue;
    return { sourceType, params: { ...params, [entry.param]: track === "lts" ? entry.lts : entry.current } };
  }
  if (track === "lts") {
    for (const entry of LTS_REROUTES) {
      if (entry.sourceType !== sourceType) continue;
      if ((params[entry.param] ?? "").trim().toLowerCase() !== entry.value) continue;
      const { [entry.param]: _dropped, ...rest } = params;
      return { sourceType: entry.to.sourceType, params: { ...rest, ...entry.to.params } };
    }
  }
  return { sourceType, params };
}
