"use client";

import pkg from "../../../package.json";
import { useLicense } from "@/hooks/use-license";
import { useTranslation } from "@/i18n/config";
import { cn } from "@/utils/cn";
import { useAppUpdate } from "@/components/app-update/app-update-provider";

export function ReleaseBadge() {
  const { license } = useLicense();
  const { status } = useAppUpdate();
  const t = useTranslation();
  const edition = license?.edition === "professional" ? "pro" : "community";
  const version = typeof pkg.version === "string" ? pkg.version : "0.0.0";

  // Admins with a newer version published: a visible pill that leads to the release notes.
  if (status?.updateAvailable && status.latestVersion) {
    const title = t.appUpdate.badgeTitle.replace("{latest}", status.latestVersion);
    const content = (
      <>
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full ring-[3px]",
            status.security ? "bg-st-bad-dot ring-st-bad-bg" : "bg-primary ring-primary/15"
          )}
        />
        <span>
          {edition}/v{version} → <b className="font-semibold text-foreground">{status.latestVersion}</b>
        </span>
      </>
    );
    const className =
      "inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-0.5 text-[11px] text-muted-foreground shadow-xs transition-colors hover:bg-control-hover";
    return (
      <div className="w-full flex justify-end px-3 pb-2 mt-2">
        {status.releaseUrl ? (
          <a href={status.releaseUrl} target="_blank" rel="noopener noreferrer" title={title} aria-label={title} className={className}>
            {content}
          </a>
        ) : (
          <span title={title} aria-label={title} className={className}>
            {content}
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full flex justify-end px-3 pb-2 mt-2" aria-hidden="true">
      <span className="pointer-events-none text-[10px] text-muted-foreground/35 select-none">
        {edition}/v{version}
      </span>
    </div>
  );
}
