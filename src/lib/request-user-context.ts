import { AsyncLocalStorage } from "node:async_hooks";
import type { JWTPayload } from "@/types";

/**
 * Lets server code that has already authenticated a request (the MCP endpoint)
 * run the REST route handlers as that user, so both share one implementation:
 * validation, role checks, audit entries and live events.
 *
 * Only server code can set it; nothing in a request can.
 */
const storage = new AsyncLocalStorage<JWTPayload>();

export function runAsUser<T>(user: JWTPayload, fn: () => Promise<T>): Promise<T> {
  return storage.run(user, fn);
}

export function getContextUser(): JWTPayload | null {
  return storage.getStore() ?? null;
}
