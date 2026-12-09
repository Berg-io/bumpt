import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { comparePassword, signToken, AUTH_COOKIE_NAME, createCookieOptions } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { verifyTotp } from "@/lib/totp";
import { consumeRecoveryCode } from "@/lib/recovery-codes";
import type { UserRole } from "@/types";
import { z } from "zod";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  /** Code from the authenticator app (or a recovery code), required when two-factor authentication is on. */
  code: z.string().max(32).optional(),
});

const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function getLoginIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }

  entry.count++;
  if (entry.count > LOGIN_MAX_ATTEMPTS) {
    return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfter: 0 };
}

export async function POST(request: Request) {
  try {
    const ip = getLoginIp(request);
    const rl = checkLoginRateLimit(ip);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many login attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(rl.retryAfter) } }
      );
    }

    const body = await request.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid input data" },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return NextResponse.json(
        { error: "Invalid credentials" },
        { status: 401 }
      );
    }

    const valid = await comparePassword(password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid credentials" },
        { status: 401 }
      );
    }

    if (user.totpEnabled && user.totpSecret) {
      // Only reached with a correct password; the per-IP login limit above also
      // applies to code attempts.
      if (!parsed.data.code) {
        return NextResponse.json({ mfaRequired: true }, { status: 401 });
      }
      if (!verifyTotp(user.totpSecret, parsed.data.code)) {
        const remaining = consumeRecoveryCode(user.totpRecoveryCodes, parsed.data.code);
        // Conditional update: two sign-ins racing with the same recovery code cannot both win.
        const used =
          remaining !== null &&
          (
            await prisma.user.updateMany({
              where: { id: user.id, totpRecoveryCodes: user.totpRecoveryCodes },
              data: { totpRecoveryCodes: JSON.stringify(remaining) },
            })
          ).count === 1;
        if (!used) {
          return NextResponse.json({ error: "Invalid code", mfaRequired: true }, { status: 401 });
        }
        await logAudit({
          action: "user.updated",
          entityType: "user",
          entityId: user.id,
          entityName: user.email,
          details: { mfa: "recovery code used", recoveryCodesRemaining: remaining.length },
          userId: user.id,
          userEmail: user.email,
        });
      }
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      role: user.role as UserRole,
    });

    await logAudit({
      action: "auth.login",
      entityType: "auth",
      entityId: user.id,
      entityName: user.email,
      userId: user.id,
      userEmail: user.email,
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
      },
      token,
    });

    response.cookies.set(AUTH_COOKIE_NAME, token, createCookieOptions());
    return response;
  } catch {
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
