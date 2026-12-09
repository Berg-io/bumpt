import { test } from "node:test";
import assert from "node:assert/strict";
import { deriveContentBase, isRelativeUrl, resolveContentUrl } from "./content-base";

test("GitHub release: raw files for images, blob pages for links", () => {
  const base = deriveContentBase("https://github.com/prometheus/prometheus/releases/tag/v3.0.0", "");
  assert.ok(base);
  assert.equal(
    resolveContentUrl("documentation/images/prometheus-logo.svg", base.image, base.repoRoot),
    "https://raw.githubusercontent.com/prometheus/prometheus/HEAD/documentation/images/prometheus-logo.svg",
  );
  assert.equal(
    resolveContentUrl("/CONTRIBUTING.md", base.link, base.repoRoot),
    "https://github.com/prometheus/prometheus/blob/HEAD/CONTRIBUTING.md",
  );
  assert.equal(
    resolveContentUrl("./docs/a.png", base.image, base.repoRoot),
    "https://raw.githubusercontent.com/prometheus/prometheus/HEAD/docs/a.png",
  );
});

test("GitLab release in a subgroup", () => {
  const base = deriveContentBase("https://gitlab.com/group/sub/project/-/releases/v1.2", "");
  assert.equal(base?.image, "https://gitlab.com/group/sub/project/-/raw/HEAD/");
});

test("Docker Hub README: falls back to the GitHub repository it links to most", () => {
  const readme = [
    "<img src=\"documentation/images/prometheus-logo.svg\">",
    "See https://github.com/prometheus/prometheus/blob/main/README.md and",
    "https://github.com/prometheus/prometheus/issues, built with https://github.com/golang/go.",
    "Sponsor: https://github.com/sponsors/someone",
  ].join("\n");
  const base = deriveContentBase("https://hub.docker.com/r/prom/prometheus/tags?name=v3", readme);
  assert.equal(base?.image, "https://raw.githubusercontent.com/prometheus/prometheus/HEAD/");
});

test("Docker Hub without any repository link: no base", () => {
  assert.equal(deriveContentBase("https://hub.docker.com/r/library/nginx/tags", "![logo](logo.png)"), null);
});

test("Vendor page: relative paths resolve against the page", () => {
  const base = deriveContentBase("https://vendor.example/releases/7.2/notes.html", "");
  assert.ok(base);
  assert.equal(resolveContentUrl("img/new.png", base.image, base.repoRoot), "https://vendor.example/releases/7.2/img/new.png");
  assert.equal(resolveContentUrl("/logo.png", base.image, base.repoRoot), "https://vendor.example/logo.png");
});

test("absolute URLs, protocol-relative URLs and anchors are left alone", () => {
  assert.equal(isRelativeUrl("https://x.y/a.png"), false);
  assert.equal(isRelativeUrl("data:image/png;base64,AAA"), false);
  assert.equal(isRelativeUrl("//cdn.x/a.png"), false);
  assert.equal(isRelativeUrl("#install"), false);
  assert.equal(isRelativeUrl("docs/a.png"), true);
  assert.equal(resolveContentUrl("https://x.y/a.png", null), "https://x.y/a.png");
  assert.equal(resolveContentUrl("docs/a.png", null), null);
});
