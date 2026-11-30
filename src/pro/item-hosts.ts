/** Community edition: no collection agents, so no machines per item. */
import type { AgentHost, ItemHost } from "@/lib/vulnerabilities";

export async function getItemHosts(_itemIds: string[]): Promise<Map<string, ItemHost[]>> {
  return new Map();
}

export async function listAgentHosts(): Promise<AgentHost[]> {
  return [];
}
