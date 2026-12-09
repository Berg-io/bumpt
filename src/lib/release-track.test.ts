import test from "node:test";
import assert from "node:assert/strict";
import {
  cpeEditionTrack,
  filterCpeStatementsByTrack,
  filterVersionEntriesByTrack,
  itemReleaseTrack,
  parseReleaseTrack,
  routeForTrack,
  textTrack,
} from "./release-track";
import { cve5Affects, type Cve5Record } from "./cve-enrichment/cve5";
import { pickWingetVersion } from "./version-checkers/winget-manifest";

test("release track: setting values and line names", () => {
  assert.equal(parseReleaseTrack("lts"), "lts");
  assert.equal(parseReleaseTrack("current"), "current");
  assert.equal(parseReleaseTrack("LTSR"), "lts");
  assert.equal(parseReleaseTrack("esr"), "lts");
  assert.equal(parseReleaseTrack("CR"), "current");
  assert.equal(parseReleaseTrack(""), null);
  assert.equal(parseReleaseTrack("stable"), null);
  assert.equal(parseReleaseTrack(undefined), null);
});

test("release track: guessed from a name or a version text", () => {
  assert.equal(textTrack("Citrix Workspace 2402 LTSR"), "lts");
  assert.equal(textTrack("Mozilla Firefox ESR"), "lts");
  assert.equal(textTrack("Ubuntu 24.04 LTS"), "lts");
  assert.equal(textTrack("2203.1 LTSR CU5"), "lts");
  assert.equal(textTrack("2402 CR"), "current");
  assert.equal(textTrack("Citrix Workspace"), null);
  assert.equal(textTrack("Microsoft Edge"), null);
  assert.equal(textTrack("Escrow"), null);
});

test("release track: the explicit setting wins over the name", () => {
  assert.equal(itemReleaseTrack({ sourceParams: { releaseTrack: "current" }, name: "Firefox ESR" }), "current");
  assert.equal(itemReleaseTrack({ sourceParams: {}, name: "Firefox ESR" }), "lts");
  assert.equal(itemReleaseTrack({ sourceParams: { channel: "stable" }, name: "Google Chrome" }), null);
});

test("release track: sw_edition of CPE statements", () => {
  assert.equal(cpeEditionTrack("cpe:2.3:a:citrix:workspace:*:*:*:*:ltsr:windows:*:*"), "lts");
  assert.equal(cpeEditionTrack("cpe:2.3:a:citrix:workspace:*:*:*:*:-:windows:*:*"), "none");
  assert.equal(cpeEditionTrack("cpe:2.3:a:citrix:workspace:*:*:*:*:*:windows:*:*"), "any");
  assert.equal(cpeEditionTrack("cpe:2.3:a:jenkins:jenkins:*:*:*:*:lts:*:*:*"), "lts");
  assert.equal(cpeEditionTrack("cpe:2.3:a:foo:bar:*:*:*:*:enterprise:*:*:*"), "any");
});

test("release track: CPE statements kept for each line", () => {
  const ltsr = { criteria: "cpe:2.3:a:citrix:workspace:*:*:*:*:ltsr:windows:*:*" };
  const cr = { criteria: "cpe:2.3:a:citrix:workspace:*:*:*:*:-:windows:*:*" };
  const any = { criteria: "cpe:2.3:a:citrix:workspace:*:*:*:*:*:windows:*:*" };
  assert.deepEqual(filterCpeStatementsByTrack([ltsr, cr, any], "lts"), [ltsr, any]);
  assert.deepEqual(filterCpeStatementsByTrack([ltsr, cr, any], "current"), [cr, any]);
  assert.deepEqual(filterCpeStatementsByTrack([ltsr, cr, any], null), [ltsr, cr, any]);
  // A CVE that names no line: "-" is not the main line, it is every install.
  assert.deepEqual(filterCpeStatementsByTrack([cr], "lts"), [cr]);
});

test("release track: CVE JSON 5 version entries", () => {
  const cr = { version: "0", lessThan: "2403.1", status: "affected" };
  const ltsr = { version: "2203 LTSR", lessThan: "2203.1 LTSR CU5", status: "affected" };
  const fixed = { version: "2402 CU1", status: "unaffected" };
  assert.deepEqual(filterVersionEntriesByTrack([cr, ltsr, fixed], "lts"), [ltsr, fixed]);
  assert.deepEqual(filterVersionEntriesByTrack([cr, ltsr, fixed], "current"), [cr, fixed]);
  assert.deepEqual(filterVersionEntriesByTrack([cr], "lts"), [cr]);
  assert.deepEqual(filterVersionEntriesByTrack([cr], "current", "Citrix Workspace app LTSR for Windows"), []);
});

test("release track: CVE JSON 5 record of a CR fix does not hit an LTSR install", () => {
  const record: Cve5Record = {
    cveMetadata: { cveId: "CVE-2099-0001", state: "PUBLISHED" },
    containers: {
      cna: {
        affected: [
          {
            vendor: "Citrix",
            product: "Citrix Workspace app for Windows",
            cpes: ["cpe:2.3:a:citrix:workspace:*:*:*:*:*:windows:*:*"],
            versions: [
              { version: "0", lessThan: "2405", status: "affected", versionType: "custom" },
              { version: "2203 LTSR", lessThan: "2203.1 LTSR CU5", status: "affected", versionType: "custom" },
            ],
          },
        ],
      },
    },
  };
  const cpe = { vendor: "citrix", product: "workspace" };
  assert.equal(cve5Affects(record, cpe, "24.2.1000.13", ["Citrix Workspace"], ["windows"]).affected, true);
  assert.equal(cve5Affects(record, cpe, "24.2.1000.13", ["Citrix Workspace"], ["windows"], "lts").affected, false);
  assert.equal(cve5Affects(record, cpe, "24.3.0.64", ["Citrix Workspace"], ["windows"], "current").affected, true);
});

test("release track: a product published once per line follows the package of its line", () => {
  assert.deepEqual(routeForTrack("winget", { packageId: "Citrix.Workspace" }, "lts"), {
    sourceType: "winget",
    params: { packageId: "Citrix.Workspace.LTSR" },
  });
  assert.deepEqual(routeForTrack("winget", { packageId: "Citrix.Workspace.LTSR", branch: "24.2" }, "current"), {
    sourceType: "winget",
    params: { packageId: "Citrix.Workspace", branch: "24.2" },
  });
  // Chocolatey has no Citrix LTSR package: WinGet has one.
  assert.deepEqual(routeForTrack("chocolatey", { package: "citrix-workspace" }, "lts"), {
    sourceType: "winget",
    params: { packageId: "Citrix.Workspace.LTSR" },
  });
  assert.deepEqual(routeForTrack("chocolatey", { package: "citrix-workspace" }, "current"), {
    sourceType: "chocolatey",
    params: { package: "citrix-workspace" },
  });
  assert.deepEqual(routeForTrack("chocolatey", { package: "firefox" }, "lts"), { sourceType: "chocolatey", params: { package: "firefoxesr" } });
  assert.deepEqual(routeForTrack("winget", { packageId: "Microsoft.PowerToys" }, "lts"), {
    sourceType: "winget",
    params: { packageId: "Microsoft.PowerToys" },
  });
  assert.deepEqual(routeForTrack("winget", { packageId: "Citrix.Workspace" }, null), { sourceType: "winget", params: { packageId: "Citrix.Workspace" } });
});

test("release track: WinGet versions of a tracked branch", () => {
  const dirs = ["24.2.1000.1016", "24.2.4000.4019", "25.7.1000.1013", "26.7.0.19"].map((name) => ({ name, type: "dir" }));
  assert.equal(pickWingetVersion(dirs), "26.7.0.19");
  assert.equal(pickWingetVersion(dirs, "24.2"), "24.2.4000.4019");
  assert.equal(pickWingetVersion(dirs, "23.3"), null);
});
