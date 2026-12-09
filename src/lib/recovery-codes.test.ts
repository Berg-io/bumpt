import { test } from "node:test";
import assert from "node:assert/strict";
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  normalizeRecoveryCode,
  parseStoredRecoveryCodes,
  RECOVERY_CODE_COUNT,
} from "./recovery-codes";

test("generates distinct codes in the xxxxx-xxxxx format with matching hashes", () => {
  const { codes, hashes } = generateRecoveryCodes();
  assert.equal(codes.length, RECOVERY_CODE_COUNT);
  assert.equal(new Set(codes).size, RECOVERY_CODE_COUNT);
  for (const [i, code] of codes.entries()) {
    assert.match(code, /^[a-z2-9]{5}-[a-z2-9]{5}$/);
    assert.ok(looksLikeRecoveryCode(code));
    assert.equal(hashes[i], hashRecoveryCode(code));
    assert.ok(!hashes[i].includes(code.replace("-", "")));
  }
});

test("normalizes case, spaces and dashes", () => {
  assert.equal(normalizeRecoveryCode(" ABCDE-fghjk "), "abcdefghjk");
  assert.equal(hashRecoveryCode("ABCDE FGHJK"), hashRecoveryCode("abcde-fghjk"));
});

test("a code works once, the others keep working", () => {
  const { codes, hashes } = generateRecoveryCodes(3);
  const stored = JSON.stringify(hashes);
  const remaining = consumeRecoveryCode(stored, codes[1].toUpperCase());
  assert.deepEqual(remaining, [hashes[0], hashes[2]]);
  assert.equal(consumeRecoveryCode(JSON.stringify(remaining), codes[1]), null);
  assert.deepEqual(consumeRecoveryCode(JSON.stringify(remaining), codes[0]), [hashes[2]]);
});

test("rejects TOTP codes, unknown codes and broken storage", () => {
  const { hashes } = generateRecoveryCodes(2);
  const stored = JSON.stringify(hashes);
  assert.equal(consumeRecoveryCode(stored, "123456"), null);
  assert.equal(consumeRecoveryCode(stored, "aaaaa-aaaaa"), null);
  assert.equal(consumeRecoveryCode(null, "aaaaa-aaaaa"), null);
  assert.deepEqual(parseStoredRecoveryCodes("not json"), []);
  assert.deepEqual(parseStoredRecoveryCodes('{"a":1}'), []);
  assert.deepEqual(parseStoredRecoveryCodes('["short", 3]'), []);
});
