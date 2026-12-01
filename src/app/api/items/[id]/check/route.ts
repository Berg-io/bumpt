import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/middleware-auth";
import { runItemCheck } from "@/lib/run-item-check";
import type { JWTPayload } from "@/types";

export const POST = withAuth(
  async (_request: Request, { params, user }: { params: Promise<Record<string, string>>; user: JWTPayload }) => {
    const { id } = await params;
    const item = await prisma.monitoredItem.findUnique({ where: { id } });

    if (!item) {
      return NextResponse.json({ error: "Item not found" }, { status: 404 });
    }

    if (item.checkMethod === "manual" && !item.sourceId) {
      return NextResponse.json(
        { error: "Manual check - no automatic check possible" },
        { status: 400 }
      );
    }

    try {
      const result = await runItemCheck(item, { id: user.id, email: user.email });
      return NextResponse.json(result);
    } catch (err) {
      return NextResponse.json(
        { error: "Check failed", details: String(err), itemName: item.name },
        { status: 500 }
      );
    }
  },
  { roles: ["ADMIN"] }
);
