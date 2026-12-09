"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { useDateSettings, useTranslation } from "@/i18n/config";
import { formatAppDate } from "@/lib/format-date";
import { useToast } from "@/components/ui/toast";

interface Connection {
  id: string;
  clientName: string;
  userEmail: string | null;
  scope: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** AI assistants connected to the MCP server through the sign-in (OAuth), with a disconnect action. */
export function McpConnections() {
  const t = useTranslation();
  const tr = t.settings.externalApi;
  const dateSettings = useDateSettings();
  const { toast } = useToast();
  const [connections, setConnections] = useState<Connection[] | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/mcp/oauth/connections", { cache: "no-store" });
      if (res.ok) setConnections((await res.json()).data);
      else setConnections([]);
    } catch {
      setConnections([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const disconnect = async (id: string) => {
    setConfirmId(null);
    const res = await fetch(`/api/mcp/oauth/connections?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) toast(t.common.error, "error");
    await load();
  };

  if (connections === null) return null;

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">{tr.mcpConnections}</h3>
      {connections.length === 0 ? (
        <p className="text-xs text-muted-foreground">{tr.mcpConnectionsEmpty}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {connections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
              <Bot className="h-4 w-4 text-primary flex-shrink-0" />
              <span className="font-medium">{c.clientName}</span>
              <span className="text-[11px] rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
                {c.scope.includes("mcp:write") ? tr.mcpReadWrite : tr.mcpReadOnly}
              </span>
              {c.userEmail && <span className="text-xs text-muted-foreground">{c.userEmail}</span>}
              <span className="text-xs text-muted-foreground">
                {tr.lastUsed}: {c.lastUsedAt ? formatAppDate(c.lastUsedAt, dateSettings) : tr.never}
              </span>
              <span className="ml-auto">
                {confirmId === c.id ? (
                  <span className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{tr.mcpDisconnectConfirm}</span>
                    <button onClick={() => disconnect(c.id)} className="text-destructive hover:underline">
                      {t.common.confirm}
                    </button>
                    <button onClick={() => setConfirmId(null)} className="text-muted-foreground hover:underline">
                      {t.common.cancel}
                    </button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmId(c.id)} className="text-xs text-destructive hover:underline">
                    {tr.mcpDisconnect}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
