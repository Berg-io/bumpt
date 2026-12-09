import { test } from "node:test";
import assert from "node:assert/strict";
import {
  computeDueDate,
  computeVulnPriority,
  daysUntil,
  isHostAffected,
  oldestVersion,
  parseCvssVector,
  parseReferences,
  pickReferences,
  readCveScan,
  isPlaceholderVersion,
} from "./vulnerabilities";

test("parseCvssVector reads v3 and v4 vectors", () => {
  assert.deepEqual(parseCvssVector("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H"), {
    attackVector: "network",
    privileges: "none",
    userInteraction: true,
  });
  assert.deepEqual(parseCvssVector("CVSS:4.0/AV:L/AC:L/AT:N/PR:L/UI:N/VC:H"), {
    attackVector: "local",
    privileges: "low",
    userInteraction: false,
  });
  assert.deepEqual(parseCvssVector(null), { attackVector: null, privileges: null, userInteraction: null });
});

test("an exploited CVE outranks a higher CVSS without exploit", () => {
  const kev = computeVulnPriority({ cvssScore: 8.8, epss: 0.031, isKev: true, cvssVector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:R" });
  const noExploit = computeVulnPriority({ cvssScore: 9.8, epss: 0.012 });
  assert.equal(kev.level, "critical");
  assert.equal(noExploit.level, "high");
  assert.ok(kev.score > noExploit.score);
});

test("a KEV is never below 9 and the score stays within 0-10", () => {
  assert.ok(computeVulnPriority({ cvssScore: 4, isKev: true }).score >= 9);
  assert.equal(computeVulnPriority({ cvssScore: 10, isKev: true, knownRansomware: true, exploitPublic: true, epss: 0.9 }).score, 10);
  assert.equal(computeVulnPriority({ cvssScore: 0.5, epss: 0.0001 }).score, 0);
});

test("low EPSS and no exploit lower the priority, severity is used without CVSS", () => {
  assert.equal(computeVulnPriority({ cvssScore: 5.4, epss: 0.001 }).level, "low");
  assert.equal(computeVulnPriority({ severity: "HIGH", exploitPublic: true }).level, "high");
});

test("computeDueDate uses the SLA or the CISA date when earlier", () => {
  const detected = "2026-11-21T00:00:00Z";
  assert.equal(computeDueDate({ level: "critical", firstDetectedAt: detected }).toISOString(), "2026-11-28T00:00:00.000Z");
  assert.equal(
    computeDueDate({ level: "low", firstDetectedAt: detected, kevDueDate: "2026-12-01T00:00:00Z" }).toISOString(),
    "2026-12-01T00:00:00.000Z"
  );
  assert.equal(daysUntil("2026-11-28T00:00:00Z", new Date("2026-11-30T00:00:00Z")), -2);
});

test("host exposure and oldest version", () => {
  assert.equal(isHostAffected("131.0.6778.69", "131.0.6778.85"), true);
  assert.equal(isHostAffected("131.0.6778.86", "131.0.6778.85"), false);
  // Vendor moved from YYMM to YY.MM: 26.10 is newer than 1904.
  assert.equal(isHostAffected("26.10.0.31", "1904"), false);
  assert.equal(isHostAffected("1.0", null), true);
  assert.equal(oldestVersion(["131.0.6778.69", "130.0.6723.117", "131.0.6778.86"]), "130.0.6723.117");
  assert.equal(oldestVersion([]), null);
});

test("references are validated and ordered", () => {
  const refs = parseReferences(
    JSON.stringify([
      { url: "https://example.com/other", type: "other" },
      { url: "javascript:alert(1)", type: "advisory" },
      { url: "https://example.com/exploit", type: "exploit" },
      { url: "https://example.com/advisory", type: "advisory" },
    ])
  );
  assert.equal(refs.length, 3);
  assert.deepEqual(
    pickReferences(refs).map((r) => r.type),
    ["advisory", "exploit", "other"]
  );
  assert.deepEqual(parseReferences("not json"), []);
});

test("CVE scan state: pending until the installed version was looked up", () => {
  assert.equal(readCveScan(null, "8.0.0", true).pending, true);
  assert.equal(readCveScan(null, null, true).pending, false);
  assert.equal(readCveScan(null, "8.0.0", false).pending, false);
  assert.equal(readCveScan(null, "8.0.0", true, false).pending, false);
  const raw = JSON.stringify({ cveMetadata: { versionQueried: "8.0.0", updatedAt: "2026-11-30T20:00:00Z", cpes: ["haxx:curl"], total: 3 } });
  const done = readCveScan(raw, "8.0.0", true);
  assert.equal(done.pending, false);
  assert.deepEqual(done.products, ["haxx:curl"]);
  assert.equal(done.total, 3);
  assert.equal(readCveScan(raw, "8.1.0", true).pending, true);
  assert.equal(readCveScan("{bad", "1", true).pending, true);
  assert.equal(isPlaceholderVersion("0.0.0"), true);
  assert.equal(isPlaceholderVersion("0"), true);
  assert.equal(isPlaceholderVersion("0.0.1"), false);
});
