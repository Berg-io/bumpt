import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/middleware-auth";
import { logAudit } from "@/lib/audit";
import type { JWTPayload } from "@/types";

const MAX_DAYS = 366;

const acceptSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
  /** Expiry date (ISO date or datetime). An acceptance never lasts forever. */
  until: z.string().min(1),
});

type Ctx = { params: Promise<Record<string, string>>; user: JWTPayload };

export const POST = withAuth(
  async (request: Request, { params, user }: Ctx) => {
    const { id } = await params;
    const parsed = acceptSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input data", details: parsed.error.flatten() }, { status: 400 });
    }

    const until = new Date(parsed.data.until);
    const now = new Date();
    if (isNaN(until.getTime()) || until <= now) {
      return NextResponse.json({ error: "The expiry date must be in the future" }, { status: 400 });
    }
    if (until.getTime() - now.getTime() > MAX_DAYS * 24 * 3600 * 1000) {
      return NextResponse.json({ error: `A risk can be accepted for ${MAX_DAYS} days at most` }, { status: 400 });
    }

    const item = await prisma.monitoredItem.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });

    const updated = await prisma.monitoredItem.update({
      where: { id },
      data: {
        riskAcceptedAt: now,
        riskAcceptedBy: user.email,
        riskAcceptedReason: parsed.data.reason,
        riskAcceptedUntil: until,
      },
    });

    await logAudit({
      action: "item.risk_accepted",
      entityType: "item",
      entityId: item.id,
      entityName: item.name,
      details: { reason: parsed.data.reason, until: until.toISOString() },
      userId: user.id,
      userEmail: user.email,
    });

    const { rawMetadata: _rm, aiSummary: _ai, ...data } = updated;
    return NextResponse.json(data);
  },
  { roles: ["ADMIN"] }
);

export const DELETE = withAuth(
  async (_request: Request, { params, user }: Ctx) => {
    const { id } = await params;
    const item = await prisma.monitoredItem.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });

    const updated = await prisma.monitoredItem.update({
      where: { id },
      data: { riskAcceptedAt: null, riskAcceptedBy: null, riskAcceptedReason: null, riskAcceptedUntil: null },
    });

    await logAudit({
      action: "item.risk_acceptance_revoked",
      entityType: "item",
      entityId: item.id,
      entityName: item.name,
      userId: user.id,
      userEmail: user.email,
    });

    const { rawMetadata: _rm, aiSummary: _ai, ...data } = updated;
    return NextResponse.json(data);
  },
  { roles: ["ADMIN"] }
);
