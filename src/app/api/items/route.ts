import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withAuth } from "@/lib/middleware-auth";
import { createItemSchema } from "@/lib/validations";
import { logAudit } from "@/lib/audit";
import { checkItemSoon } from "@/lib/run-item-check";
import { canCreateItem } from "@/lib/license";
import { getAppSetting } from "@/lib/settings";
import { getUserPreferences } from "@/lib/user-preferences";
import { displayStatusWhere, isDisplayStatus } from "@/lib/item-classification";
import { getItemVulnSummaries } from "@/lib/vulnerability-views";
import type { JWTPayload } from "@/types";

const ALLOWED_PAGE_SIZES = new Set([25, 50, 100, 500]);

function resolvePageSize(rawPageSize: string | null, settingPageSize: string | null): number | undefined {
  const normalize = (value: string | null): number | undefined => {
    if (!value) return undefined;
    if (value.toLowerCase() === "all") return undefined;
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return undefined;
    if (!ALLOWED_PAGE_SIZES.has(parsed)) return undefined;
    return parsed;
  };
  const fromQuery = normalize(rawPageSize);
  if (fromQuery !== undefined || rawPageSize?.toLowerCase() === "all") return fromQuery;
  const fromSetting = normalize(settingPageSize);
  return fromSetting ?? 25;
}

export const GET = withAuth(
  async (request: Request, { user }) => {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const status = searchParams.get("status");
    const securityState = searchParams.get("securityState");
    const riskState = searchParams.get("riskState");
    const displayStatus = searchParams.get("displayStatus");
    const search = searchParams.get("search");
    const page = parseInt(searchParams.get("page") || "1", 10);
    const dashboardDefaultPageSize =
      (await getUserPreferences(user.id)).pageSize ?? (await getAppSetting("dashboard_default_page_size"));
    const pageSize = resolvePageSize(searchParams.get("pageSize"), dashboardDefaultPageSize);
    const effectivePage = pageSize === undefined ? 1 : Math.max(page, 1);

    const monitoringEnabled = searchParams.get("monitoringEnabled");

    const tags = searchParams.get("tags");
    // Items created by collection agents carry the "agent" tag.
    const origin = searchParams.get("origin");

    const where: Record<string, unknown> = {};
    // Every extra condition goes into AND, so the filters never overwrite each other's OR.
    const and: Record<string, unknown>[] = [];
    if (type) where.type = type;
    if (isDisplayStatus(displayStatus)) {
      and.push(displayStatusWhere(displayStatus));
    } else if (status) {
      where.status = status;
    }
    if (securityState) where.securityState = securityState;
    if (riskState === "at_risk") {
      and.push({ OR: [displayStatusWhere("end_of_life"), displayStatusWhere("critical")] });
    }
    if (monitoringEnabled === "true") where.monitoringEnabled = true;
    if (monitoringEnabled === "false") where.monitoringEnabled = false;
    if (search) {
      and.push({
        OR: [
          { name: { contains: search } },
          { tags: { contains: search } },
          { userNote: { contains: search } },
          { source: { is: { name: { contains: search } } } },
        ],
      });
    }
    if (origin === "agent" || origin === "manual") {
      const agentClause = { tags: { contains: '"agent"' } };
      and.push(origin === "agent" ? agentClause : { OR: [{ tags: null }, { NOT: agentClause }] });
    }
    if (tags) {
      const tagList = tags.split(",").map((t) => t.trim()).filter(Boolean);
      and.push(...tagList.map((tag) => ({ tags: { contains: tag } })));
    }
    if (and.length > 0) where.AND = and;

    const [items, total] = await Promise.all([
      prisma.monitoredItem.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        ...(pageSize === undefined
          ? {}
          : {
              skip: (effectivePage - 1) * pageSize,
              take: pageSize,
            }),
        include: { source: { select: { id: true, name: true, type: true } } },
      }),
      prisma.monitoredItem.count({ where }),
    ]);

    const summaries = await getItemVulnSummaries(items.map((item) => item.id));
    const data = items.map(({ rawMetadata: _rm, aiSummary: _ai, ...item }) => ({
      ...item,
      vulnSummary: summaries.get(item.id) ?? null,
    }));

    return NextResponse.json({ data, total, page: effectivePage, pageSize: pageSize ?? "all" });
  },
  { roles: ["VIEWER"] }
);

export const DELETE = withAuth(
  async (_request: Request, { user }: { params: Promise<Record<string, string>>; user: JWTPayload }) => {
    try {
      const count = await prisma.monitoredItem.count();
      await prisma.monitoredItem.deleteMany();

      await logAudit({
        action: "items.purged",
        entityType: "item",
        entityName: `${count} items`,
        details: { count },
        userId: user.id,
        userEmail: user.email,
      });

      return NextResponse.json({ deleted: count });
    } catch {
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  },
  { roles: ["ADMIN"] }
);

export const POST = withAuth(
  async (request: Request, { user }: { params: Promise<Record<string, string>>; user: JWTPayload }) => {
    try {
      const itemLimit = await canCreateItem();
      if (!itemLimit.allowed) {
        return NextResponse.json(
          {
            error: "item_limit_reached",
            edition: itemLimit.edition,
            current: itemLimit.current,
            max: itemLimit.max,
          },
          { status: 403 }
        );
      }

      const body = await request.json();
      const parsed = createItemSchema.safeParse(body);

      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid input data", details: parsed.error.flatten() },
          { status: 400 }
        );
      }

      const { tags: tagArray, ...rest } = parsed.data;
      const item = await prisma.monitoredItem.create({
        data: {
          ...rest,
          tags: tagArray ? JSON.stringify(tagArray) : "[]",
        },
      });

      await logAudit({
        action: "item.created",
        entityType: "item",
        entityId: item.id,
        entityName: item.name,
        details: { type: item.type, checkMethod: item.checkMethod, currentVersion: item.currentVersion },
        userId: user.id,
        userEmail: user.email,
      });

      // Check right away: until then the item has no real status to show.
      if (item.sourceId) checkItemSoon(item.id, { id: user.id, email: user.email });

      return NextResponse.json(item, { status: 201 });
    } catch {
      return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
  },
  { roles: ["ADMIN"] }
);
