"use client";

import { useEffect, useState } from "react";
import { ExternalLink, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/i18n/config";
import { useAppUpdate } from "./app-update-provider";

const DISMISS_KEY = "bumpt_app_update_banner_dismissed";

/** Admins only, and only when a pending release fixes a vulnerability. Hidden per browser until the next version. */
export function AppUpdateBanner() {
  const { status } = useAppUpdate();
  const t = useTranslation();
  const [dismissed, setDismissed] = useState<string | null>(null);

  useEffect(() => {
    setDismissed(localStorage.getItem(DISMISS_KEY));
  }, []);

  if (!status?.updateAvailable || !status.security || !status.bannerEnabled || !status.latestVersion) return null;
  if (dismissed === status.latestVersion) return null;

  const latest = status.latestVersion;
  const fill = (text: string) => text.replace("{latest}", latest).replace("{current}", status.currentVersion);

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-st-bad-border bg-st-bad-bg py-2.5 pe-4 ps-16 text-sm lg:px-8"
    >
      <ShieldAlert className="size-4 shrink-0 text-st-bad" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold text-st-bad">{fill(t.appUpdate.banner)}</span>{" "}
        <span>{fill(t.appUpdate.bannerDetail)}</span>
      </p>
      <div className="flex items-center gap-1">
        {status.releaseUrl && (
          <a
            href={status.releaseUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-[13px] font-medium leading-none shadow-xs transition-colors hover:bg-control-hover dark:bg-secondary [&_svg]:size-3.5"
          >
            <ExternalLink aria-hidden="true" />
            {t.appUpdate.releaseNotes}
          </a>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, latest);
            setDismissed(latest);
          }}
        >
          <X />
          {t.appUpdate.dismissUntilNext}
        </Button>
      </div>
    </div>
  );
}
