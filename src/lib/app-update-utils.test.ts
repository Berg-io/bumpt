import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareVersions,
  hasPendingSecurityFix,
  isSecurityRelease,
  summarizeReleases,
  versionFromTag,
} from "./app-update-utils";

test("versionFromTag reads the Community, Pro and plain tag formats", () => {
  assert.equal(versionFromTag("community/v0.5.0"), "0.5.0");
  assert.equal(versionFromTag("pro/v1.2.3"), "1.2.3");
  assert.equal(versionFromTag("v0.4.0"), "0.4.0");
  assert.equal(versionFromTag("0.4.0"), "0.4.0");
  assert.equal(versionFromTag("v0.5.0-rc.1"), null);
  assert.equal(versionFromTag("latest"), null);
  assert.equal(versionFromTag(undefined), null);
});

test("compareVersions compares numerically", () => {
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.ok(compareVersions("0.4.0", "0.5.0") < 0);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.ok(compareVersions(null, "0.1.0") < 0);
});

test("isSecurityRelease finds a Security entry or heading", () => {
  assert.equal(isSecurityRelease("## What's changed\n\n- Security: Fixed a session fixation."), true);
  assert.equal(isSecurityRelease("Intro\n\n## Security\n\n- Upgraded a dependency."), true);
  assert.equal(isSecurityRelease("- Fixed: hardens default security settings."), false);
  assert.equal(isSecurityRelease(null), false);
});

test("summarizeReleases skips drafts, pre-releases and unknown tags", () => {
  const summary = summarizeReleases([
    { tag_name: "community/v0.6.0", draft: true, html_url: "https://example.test/0.6.0" },
    { tag_name: "community/v0.5.1-beta", prerelease: true },
    { tag_name: "community/v0.4.0", html_url: "https://example.test/0.4.0", body: "- Fixed: x" },
    { tag_name: "community/v0.5.0", html_url: "https://example.test/0.5.0", body: "- Security: y" },
    { tag_name: "nightly" },
  ]);
  assert.deepEqual(summary, {
    latestVersion: "0.5.0",
    releaseUrl: "https://example.test/0.5.0",
    securityVersions: ["0.5.0"],
  });
  assert.deepEqual(summarizeReleases("not a list"), { latestVersion: null, releaseUrl: null, securityVersions: [] });
});

test("hasPendingSecurityFix only counts versions after the installed one", () => {
  assert.equal(hasPendingSecurityFix("0.4.0", "0.6.0", ["0.5.0"]), true);
  assert.equal(hasPendingSecurityFix("0.5.0", "0.6.0", ["0.5.0"]), false);
  assert.equal(hasPendingSecurityFix("0.4.0", "0.6.0", ["0.7.0"]), false);
  assert.equal(hasPendingSecurityFix("0.4.0", null, ["0.5.0"]), false);
});
