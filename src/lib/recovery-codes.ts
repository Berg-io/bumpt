import { createHash, randomInt, timingSafeEqual } from "crypto";

/**
 * Single-use recovery codes for two-factor authentication. Only SHA-256 hashes are
 * stored: each code carries 50 random bits, so a fast hash is enough (no brute force
 * on a stolen database before the codes are regenerated).
 */

// No 0/O, 1/l/I: codes are often copied by hand from paper.
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const GROUP_LENGTH = 5;
export const RECOVERY_CODE_COUNT = 10;

/** Lowercase, spaces and dashes removed: "ABCDE-FGHJK" and "abcde fghjk" are the same code. */
export function normalizeRecoveryCode(code: string): string {
  return (code ?? "").toLowerCase().replace(/[\s-]+/g, "");
}

export function looksLikeRecoveryCode(code: string): boolean {
  const normalized = normalizeRecoveryCode(code);
  return normalized.length === GROUP_LENGTH * 2 && [...normalized].every((c) => ALPHABET.includes(c));
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(normalizeRecoveryCode(code)).digest("hex");
}

function randomGroup(): string {
  let out = "";
  for (let i = 0; i < GROUP_LENGTH; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/** Returns the plain codes (shown once) and the hashes to store. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): { codes: string[]; hashes: string[] } {
  const codes = new Set<string>();
  while (codes.size < count) codes.add(`${randomGroup()}-${randomGroup()}`);
  const list = [...codes];
  return { codes: list, hashes: list.map(hashRecoveryCode) };
}

/** Stored value (JSON array of hashes) to array; anything unexpected counts as no codes. */
export function parseStoredRecoveryCodes(stored: string | null | undefined): string[] {
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === "string" && /^[0-9a-f]{64}$/.test(h)) : [];
  } catch {
    return [];
  }
}

/**
 * Checks a code against the stored hashes. On a match, returns the hashes that remain
 * once the code is used up; otherwise null.
 */
export function consumeRecoveryCode(stored: string | null | undefined, code: string): string[] | null {
  if (!looksLikeRecoveryCode(code)) return null;
  const hashes = parseStoredRecoveryCodes(stored);
  const candidate = Buffer.from(hashRecoveryCode(code), "hex");
  let matchIndex = -1;
  hashes.forEach((hash, index) => {
    // Compare against every hash so the time taken does not reveal which one matched.
    if (timingSafeEqual(Buffer.from(hash, "hex"), candidate) && matchIndex === -1) matchIndex = index;
  });
  if (matchIndex === -1) return null;
  return hashes.filter((_, index) => index !== matchIndex);
}
