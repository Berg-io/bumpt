import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { verifyToken, AUTH_COOKIE_NAME, hasRole } from "./auth";
import { validateApiKey } from "./api-keys";
import { prisma } from "./prisma";
import { getContextUser } from "./request-user-context";
import type { JWTPayload, UserRole } from "@/types";

interface AuthOptions {
  roles?: UserRole[];
}

type RouteHandler = (
  request: Request,
  context: { params: Promise<Record<string, string>>; user: JWTPayload }
) => Promise<Response>;

/**
 * A JWT stays valid until it expires, so re-read the account: a deleted user
 * loses access immediately and a role change applies to the next request.
 */
async function refreshFromDatabase(payload: JWTPayload | null): Promise<JWTPayload | null> {
  if (!payload?.id) return null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { id: true, email: true, role: true },
    });
    if (!user) return null;
    return { ...payload, email: user.email, role: user.role as UserRole };
  } catch {
    return null;
  }
}

async function resolveUser(): Promise<JWTPayload | null> {
  // Set by the MCP endpoint, which authenticated the request itself.
  const contextUser = getContextUser();
  if (contextUser) return contextUser;

  const headerStore = await headers();

  const apiKey = headerStore.get("x-api-key");
  if (apiKey) {
    return validateApiKey(apiKey);
  }

  const authHeader = headerStore.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    const user = verifyToken(token);
    if (user) return refreshFromDatabase(user);
    return validateApiKey(token);
  }

  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (cookieToken) {
    return refreshFromDatabase(verifyToken(cookieToken));
  }

  return null;
}

export function withAuth(handler: RouteHandler, options: AuthOptions = {}) {
  return async (
    request: Request,
    context: { params: Promise<Record<string, string>> }
  ): Promise<Response> => {
    const user = await resolveUser();

    if (!user) {
      return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
    }

    if (options.roles && !hasRole(user.role, options.roles)) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    return handler(request, { ...context, user });
  };
}

export async function getAuthUser(): Promise<JWTPayload | null> {
  return resolveUser();
}
