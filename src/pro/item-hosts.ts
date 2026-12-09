/** Community edition: no collection agents, so no machines per item. */
import type { AgentHost, ItemHost } from "@/lib/vulnerabilities";
import type { DistroPackage } from "@/lib/cve-enrichment/providers/types";

export async function getItemHosts(_itemIds: string[]): Promise<Map<string, ItemHost[]>> {
  return new Map();
}

export async function listAgentHosts(): Promise<AgentHost[]> {
  return [];
}

export async function getItemDistroPackages(_itemId: string): Promise<DistroPackage[]> {
  return [];
}

export async function getItemHostOsNames(_itemId: string): Promise<string[]> {
  return [];
}
