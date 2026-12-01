import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeExternalScore, computeInternalScore } from "./index";

describe("computeInternalScore", () => {
  it("ranks an up-to-date item without CVE as low, not medium", () => {
    const r = computeInternalScore(null, {}, null, false, 0);
    assert.equal(r.severity, "low");
  });
  it("uses the same bands as the external score", () => {
    const ext = computeExternalScore({ isEolPast: true, cveCount: 0 });
    const int = computeInternalScore(ext.score, {}, null, true, 0);
    assert.equal(ext.score, 85);
    assert.equal(int.score, 85);
    assert.equal(int.severity, ext.severity);
  });
  it("keeps EOL with known CVEs critical", () => {
    const r = computeInternalScore(95, {}, 0.5, true, 3);
    assert.equal(r.severity, "critical");
  });
});
