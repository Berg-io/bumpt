import { NextResponse } from "next/server";
import { withAuth } from "@/lib/middleware-auth";
import { getMachineGroups } from "@/lib/vulnerability-views";

/** Machines reporting through agents, with their software and open CVEs (empty in Community). */
export const GET = withAuth(
  async () => {
    const data = await getMachineGroups();
    return NextResponse.json({ data, total: data.length });
  },
  { roles: ["VIEWER"] }
);
