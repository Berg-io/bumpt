import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stripPackageFixSuffix } from "./chocolatey";

describe("stripPackageFixSuffix", () => {
  it("drops a Chocolatey package-fix date", () => {
    assert.equal(stripPackageFixSuffix("1.2.3.20251130"), "1.2.3");
  });
  it("keeps real four-part versions and rebuild numbers", () => {
    assert.equal(stripPackageFixSuffix("2.56.1.2"), "2.56.1.2");
    assert.equal(stripPackageFixSuffix("8.9.9.1"), "8.9.9.1");
    assert.equal(stripPackageFixSuffix("158.0.4370.45"), "158.0.4370.45");
    assert.equal(stripPackageFixSuffix("26.10.0.12345678"), "26.10.0.12345678");
  });
});
