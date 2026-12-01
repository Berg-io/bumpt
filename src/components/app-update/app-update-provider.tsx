"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";

/** Same shape as AppUpdateStatus in src/lib/app-update.ts (server-only module). */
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
  disabledByEnv: boolean;
}

interface AppUpdateContextValue {
  status: AppUpdateStatus | null;
  refresh: () => Promise<void>;
  setStatus: (status: AppUpdateStatus) => void;
}

const AppUpdateContext = createContext<AppUpdateContextValue>({
  status: null,
  refresh: async () => undefined,
  setStatus: () => undefined,
});

export function useAppUpdate() {
  return useContext(AppUpdateContext);
}

/** The server checks once a day: reading its answer every 30 minutes is plenty. */
const POLL_MS = 30 * 60 * 1000;

export const UPGRADE_COMMAND = "docker compose pull && docker compose up -d --remove-orphans";
export const UPGRADE_GUIDE_HREF = "/docs/guide#install";

/** Loads the "new version" state for admins; viewers never see it. */
export function AppUpdateProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const [status, setStatus] = useState<AppUpdateStatus | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/app-update", { cache: "no-store" });
      if (!res.ok) return;
      const body = (await res.json()) as Partial<AppUpdateStatus>;
      setStatus(body.currentVersion ? (body as AppUpdateStatus) : null);
    } catch {
      // Offline or restarting: the next poll tries again.
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) {
      setStatus(null);
      return;
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [isAdmin, refresh]);

  return <AppUpdateContext.Provider value={{ status, refresh, setStatus }}>{children}</AppUpdateContext.Provider>;
}
