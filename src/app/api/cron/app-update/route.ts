import { NextResponse } from "next/server";
import { checkForAppUpdate } from "@/lib/app-update";

/** Daily check for a new Bumpt version, called by the built-in scheduler. */
export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const status = await checkForAppUpdate();
  return NextResponse.json(status);
}
