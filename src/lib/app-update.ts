import pkg from "../../package.json";
import { getAllSettings, setMultipleSettings, SETTING_KEYS } from "@/lib/settings";
import { recordNotification } from "@/lib/notifications";
import { compareVersions, hasPendingSecurityFix, summarizeReleases } from "@/lib/app-update-utils";

/**
 * "A new Bumpt version is available": once a day the server reads the
 * published releases of the public repository (both editions ship the same
 * version numbers), stores what it found in the app settings and records one
 * bell notification per new version. Admins see it in the bell, as a badge
 * next to the version number and, for security fixes, as a banner.
 *
 * Off for air-gapped installs: Settings > General, or APP_UPDATE_CHECK=false.
 */

const DEFAULT_RELEASES_URL = "https://api.github.com/repos/Berg-io/bumpt/releases?per_page=30";
const FETCH_TIMEOUT_MS = 15_000;

export const CURRENT_VERSION: string = typeof pkg.version === "string" ? pkg.version : "0.0.0";

export interface AppUpdateStatus {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  security: boolean;
  releaseUrl: string | null;
  checkedAt: string | null;
  lastError: string | null;
  checkEnabled: boolean;
  bannerEnabled: boolean;
  /** APP_UPDATE_CHECK=false: the switch in the settings cannot turn it back on. */
  disabledByEnv: boolean;
}

function disabledByEnv(): boolean {
  return process.env.APP_UPDATE_CHECK === "false";
}

function releasesUrl(): string {
  const custom = process.env.APP_UPDATE_RELEASES_URL;
  return custom && custom.startsWith("https://") ? custom : DEFAULT_RELEASES_URL;
}

function statusFrom(settings: Record<string, string>): AppUpdateStatus {
  const checkEnabled = !disabledByEnv() && settings[SETTING_KEYS.APP_UPDATE_CHECK_ENABLED] !== "false";
  const latestVersion = settings[SETTING_KEYS.APP_UPDATE_LATEST] || null;
  const securityVersions = (settings[SETTING_KEYS.APP_UPDATE_SECURITY_VERSIONS] || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  // Compared with the running version, so the notice goes away by itself after an upgrade.
  const updateAvailable = checkEnabled && !!latestVersion && compareVersions(latestVersion, CURRENT_VERSION) > 0;
  return {
    currentVersion: CURRENT_VERSION,
    latestVersion,
    updateAvailable,
    security: updateAvailable && hasPendingSecurityFix(CURRENT_VERSION, latestVersion, securityVersions),
    releaseUrl: settings[SETTING_KEYS.APP_UPDATE_RELEASE_URL] || null,
    checkedAt: settings[SETTING_KEYS.APP_UPDATE_CHECKED_AT] || null,
    lastError: settings[SETTING_KEYS.APP_UPDATE_LAST_ERROR] || null,
    checkEnabled,
    bannerEnabled: settings[SETTING_KEYS.APP_UPDATE_BANNER_ENABLED] !== "false",
    disabledByEnv: disabledByEnv(),
  };
}

export async function getAppUpdateStatus(): Promise<AppUpdateStatus> {
  return statusFrom(await getAllSettings());
}

/** Reads the published releases once. Never throws: a failure is stored and shown in the settings. */
export async function checkForAppUpdate(): Promise<AppUpdateStatus> {
  const settings = await getAllSettings();
  if (!statusFrom(settings).checkEnabled) return statusFrom(settings);

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(releasesUrl(), {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": `bumpt/${CURRENT_VERSION}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const summary = summarizeReleases(await res.json());
    if (!summary.latestVersion) throw new Error("No published release found");

    await setMultipleSettings({
      [SETTING_KEYS.APP_UPDATE_LATEST]: summary.latestVersion,
      [SETTING_KEYS.APP_UPDATE_RELEASE_URL]: summary.releaseUrl ?? "",
      [SETTING_KEYS.APP_UPDATE_SECURITY_VERSIONS]: summary.securityVersions.join(","),
      [SETTING_KEYS.APP_UPDATE_CHECKED_AT]: checkedAt,
      [SETTING_KEYS.APP_UPDATE_LAST_ERROR]: "",
    });

    const status = await getAppUpdateStatus();
    if (status.updateAvailable && status.latestVersion) {
      await recordNotification({
        type: "app_update",
        severity: status.security ? "critical" : "info",
        itemName: "Bumpt",
        data: {
          currentVersion: CURRENT_VERSION,
          latestVersion: status.latestVersion,
          releaseUrl: status.releaseUrl,
          security: status.security,
        },
        // One notification per new version, however many checks see it.
        dedupeKey: `app_update:${status.latestVersion}`,
      });
    }
    return status;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[AppUpdate] check failed:", message);
    await setMultipleSettings({
      [SETTING_KEYS.APP_UPDATE_CHECKED_AT]: checkedAt,
      [SETTING_KEYS.APP_UPDATE_LAST_ERROR]: message.slice(0, 200),
    }).catch(() => undefined);
    return getAppUpdateStatus();
  }
}
