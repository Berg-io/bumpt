import { NextResponse } from "next/server";
import { withAuth } from "@/lib/middleware-auth";
import { getVulnerabilityGroups } from "@/lib/vulnerability-views";

/** Open CVEs grouped by CVE id, with the items and machines each one affects. */
export const GET = withAuth(
  async () => {
    const data = await getVulnerabilityGroups();
    return NextResponse.json({ data, total: data.length });
  },
  { roles: ["VIEWER"] }
);
