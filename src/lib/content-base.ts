/**
 * Release notes and READMEs often reference images and pages by a path relative to
 * their repository ("docs/logo.svg"). Rendered inside bum.pt those paths point at
 * bum.pt itself and show as broken images. These helpers find where the content came
 * from and turn such paths into absolute URLs.
 */

export interface ContentBase {
  /** Base for <img src>: serves raw files. */
  image: string;
  /** Base for <a href>: the page that shows the file. */
  link: string;
  /** Root-relative paths ("/docs/x.png") resolve against the repository root, as on GitHub. */
  repoRoot: boolean;
}

const ABSOLUTE_RE = /^[a-z][a-z0-9+.-]*:/i;

// Paths under github.com that are not repositories.
const GITHUB_RESERVED = new Set([
  "about", "apps", "collections", "contact", "customer-stories", "enterprise", "events", "explore",
  "features", "login", "marketplace", "notifications", "orgs", "pricing", "pulls", "issues", "search",
  "security", "settings", "sponsors", "topics", "trending", "user-attachments", "users",
]);

function githubBase(owner: string, repo: string): ContentBase {
  const name = repo.replace(/\.git$/i, "");
  return {
    image: `https://raw.githubusercontent.com/${owner}/${name}/HEAD/`,
    link: `https://github.com/${owner}/${name}/blob/HEAD/`,
    repoRoot: true,
  };
}

function fromRepoUrl(url: URL): ContentBase | null {
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "github.com" || host === "www.github.com") {
    if (parts.length >= 2 && !GITHUB_RESERVED.has(parts[0].toLowerCase())) return githubBase(parts[0], parts[1]);
    return null;
  }
  if (host === "raw.githubusercontent.com" && parts.length >= 2) return githubBase(parts[0], parts[1]);
  if (host === "gitlab.com") {
    // gitlab.com/group/sub/project/-/releases/v1: the project path stops at "/-/".
    const dash = parts.indexOf("-");
    const project = (dash === -1 ? parts : parts.slice(0, dash)).join("/");
    if (!project.includes("/")) return null;
    return {
      image: `https://gitlab.com/${project}/-/raw/HEAD/`,
      link: `https://gitlab.com/${project}/-/blob/HEAD/`,
      repoRoot: true,
    };
  }
  return null;
}

function parseHttpUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** The GitHub repository the content links to most often, e.g. a README synced to Docker Hub. */
function mostLinkedGithubRepo(content: string): ContentBase | null {
  const counts = new Map<string, number>();
  for (const match of content.matchAll(/https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)/g)) {
    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, "");
    if (GITHUB_RESERVED.has(owner.toLowerCase()) || !repo || repo.startsWith(".")) continue;
    const key = `${owner}/${repo}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  if (!best) return null;
  const [owner, repo] = best.split("/");
  return githubBase(owner, repo);
}

// Pages whose own address is no base for the files a README references.
const NOT_A_BASE_HOSTS = new Set(["hub.docker.com", "www.npmjs.com", "pypi.org", "marketplace.visualstudio.com"]);

/**
 * Where relative paths in `content` should point: the repository of the release when
 * `sourceUrl` is on GitHub/GitLab, else the repository the content links to most,
 * else the page itself. Null when nothing fits.
 */
export function deriveContentBase(sourceUrl: string | null | undefined, content: string): ContentBase | null {
  const url = parseHttpUrl(sourceUrl);
  const fromUrl = url ? fromRepoUrl(url) : null;
  if (fromUrl) return fromUrl;
  const fromContent = mostLinkedGithubRepo(content);
  if (fromContent) return fromContent;
  if (url && !NOT_A_BASE_HOSTS.has(url.hostname.toLowerCase())) {
    return { image: url.href, link: url.href, repoRoot: false };
  }
  return null;
}

export function isRelativeUrl(value: string): boolean {
  const v = value.trim();
  return v !== "" && !ABSOLUTE_RE.test(v) && !v.startsWith("//") && !v.startsWith("#");
}

/**
 * Absolute URL for `value` against `base`, or null when it cannot be resolved.
 * Absolute URLs and anchors come back unchanged.
 */
export function resolveContentUrl(value: string, base: string | null, repoRoot = false): string | null {
  if (!isRelativeUrl(value)) return value;
  if (!base) return null;
  const path = repoRoot ? value.trim().replace(/^\.?\/+/, "") : value.trim();
  try {
    return new URL(path, base).href;
  } catch {
    return null;
  }
}
