"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, ExternalLink, RefreshCw } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/components/ui/toast";
import { useDateSettings, useTranslation } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { cn } from "@/utils/cn";
import { useAppUpdate, type AppUpdateStatus } from "@/components/app-update/app-update-provider";

/** Settings > General: daily check for a new Bumpt version and the security banner. */
export function AppUpdatePanel() {
  const t = useTranslation();
  const ta = t.appUpdate;
  const dateSettings = useDateSettings();
  const { toast } = useToast();
  const { status: shared, setStatus: setShared } = useAppUpdate();
  const [status, setStatus] = useState<AppUpdateStatus | null>(shared);
  const [saving, setSaving] = useState<"check" | "banner" | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (shared) setStatus(shared);
  }, [shared]);

  useEffect(() => {
    if (status) return;
    void fetch("/api/app-update", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: AppUpdateStatus | null) => body?.currentVersion && setStatus(body))
      .catch(() => undefined);
  }, [status]);

  const apply = (next: AppUpdateStatus) => {
    setStatus(next);
    setShared(next);
  };

  const save = async (field: "check" | "banner", value: boolean) => {
    setSaving(field);
    try {
      const res = await fetch("/api/app-update", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(field === "check" ? { checkEnabled: value } : { bannerEnabled: value }),
      });
      if (!res.ok) throw new Error();
      apply(await res.json());
      toast(t.settings.saved, "success");
    } catch {
      toast(t.settings.saveError, "error");
    } finally {
      setSaving(null);
    }
  };

  const checkNow = async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/app-update", { method: "POST" });
      if (!res.ok) throw new Error();
      apply(await res.json());
    } catch {
      toast(t.common.networkError, "error");
    } finally {
      setChecking(false);
    }
  };

  if (!status) return null;

  const fill = (text: string) =>
    text.replace("{latest}", status.latestVersion ?? "").replace("{current}", status.currentVersion);

  return (
    <Card className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{ta.settingsTitle}</h2>
          <p className="text-sm text-muted-foreground">{ta.settingsHint}</p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void checkNow()}
          loading={checking}
          disabled={!status.checkEnabled}
        >
          <RefreshCw />
          {ta.checkNow}
        </Button>
      </div>

      {status.checkEnabled && status.latestVersion && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-4 py-3 text-sm",
            status.updateAvailable
              ? status.security
                ? "border-st-bad-border bg-st-bad-bg"
                : "border-st-info-border bg-st-info-bg"
              : "bg-muted/40"
          )}
        >
          <ArrowUpCircle
            className={cn("size-4 shrink-0", status.updateAvailable ? (status.security ? "text-st-bad" : "text-st-info") : "text-muted-foreground")}
            aria-hidden="true"
          />
          <span className="flex-1">{fill(status.updateAvailable ? ta.available : ta.upToDate)}</span>
          {status.updateAvailable && status.releaseUrl && (
            <a
              href={status.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[13px] text-primary underline-offset-4 hover:underline"
            >
              {ta.releaseNotes}
              <ExternalLink className="size-3" aria-hidden="true" />
            </a>
          )}
        </div>
      )}

      <div className="divide-y rounded-lg border">
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-medium">{ta.checkEnabled}</p>
            <p className="text-xs text-muted-foreground">
              {status.disabledByEnv ? ta.disabledByEnv : ta.checkEnabledHint}
            </p>
          </div>
          <Switch
            checked={status.checkEnabled}
            onCheckedChange={(value) => void save("check", value)}
            disabled={status.disabledByEnv || saving !== null}
            loading={saving === "check"}
            aria-label={ta.checkEnabled}
          />
        </div>
        <div className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className="text-sm font-medium">{ta.bannerEnabled}</p>
            <p className="text-xs text-muted-foreground">{ta.bannerEnabledHint}</p>
          </div>
          <Switch
            checked={status.bannerEnabled}
            onCheckedChange={(value) => void save("banner", value)}
            disabled={!status.checkEnabled || saving !== null}
            loading={saving === "banner"}
            aria-label={ta.bannerEnabled}
          />
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {status.checkedAt ? ta.lastCheck.replace("{date}", formatAppDate(status.checkedAt, dateSettings)) : ta.neverChecked}
        {" · "}
        <span dir="ltr">v{status.currentVersion}</span>
        {status.lastError && (
          <span className="mt-1 block text-st-bad">{ta.lastError.replace("{error}", status.lastError)}</span>
        )}
      </p>
    </Card>
  );
}
