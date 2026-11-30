import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/middleware-auth";
import { logAudit } from "@/lib/audit";
import type { JWTPayload } from "@/types";

const remediationSchema = z.object({
  owner: z.string().trim().min(1).max(200),
  /** Due date as YYYY-MM-DD (a calendar day, no time zone). */
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(1000).optional().nullable(),
});

type Ctx = { params: Promise<Record<string, string>>; user: JWTPayload };

export const POST = withAuth(
  async (request: Request, { params, user }: Ctx) => {
    const { id } = await params;
    const parsed = remediationSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input data", details: parsed.error.flatten() }, { status: 400 });
    }
    if (isNaN(new Date(`${parsed.data.dueDate}T00:00:00Z`).getTime())) {
      return NextResponse.json({ error: "Invalid due date" }, { status: 400 });
    }

    const item = await prisma.monitoredItem.findUnique({
      where: { id },
      select: { id: true, name: true, remediationOwner: true },
    });
    if (!item) return NextResponse.json({ error: "Item not found" }, { status: 404 });

    const updated = await prisma.monitoredItem.update({
      where: { id },
      data: {
        remediationOwner: parsed.data.owner,
        remediationDueDate: parsed.data.dueDate,
        remediationNote: parsed.data.note || null,
        remediationSetBy: user.email,
        remediationSetAt: new Date(),
      },
    });

    await logAudit({
      action: item.remediationOwner ? "item.remediation_updated" : "item.remediation_planned",
      entityType: "item",
      entityId: item.id,
      entityName: item.name,
      details: { owner: parsed.data.owner, dueDate: parsed.data.dueDate, note: parsed.data.note || undefined },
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
      data: {
        remediationOwner: null,
        remediationDueDate: null,
        remediationNote: null,
        remediationSetBy: null,
        remediationSetAt: null,
      },
    });

    await logAudit({
      action: "item.remediation_closed",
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
