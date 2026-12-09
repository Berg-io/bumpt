import { NextResponse } from "next/server";
import { runAllChecks } from "@/lib/run-all-checks";

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runAllChecks("cron");
  if (!result) {
    return NextResponse.json({ error: "A check run is already in progress" }, { status: 409 });
  }
  return NextResponse.json(result);
}

// Older docker-compose files trigger this endpoint with a plain `wget` (GET).
// Accept both methods so scheduled checks keep running after an upgrade.
export const GET = POST;
