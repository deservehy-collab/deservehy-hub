import { config } from '../../config.ts';
import { fetchTextWithLimit, HttpStatusError } from '../utils.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const MAX_README_CHARS = 3000;
const MAX_MANIFEST_BYTES = 50 * 1024;
const MAX_MANIFEST_CHARS = 2400;
const MAX_TREE_PATHS = 40;

const MANIFEST_PRIORITY = [
  'package.json',
  'pyproject.toml',
  'go.mod',
  'Cargo.toml',
] as const;

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  '.git',
  '.next',
  '.nuxt',
  '.output',
  '.cache',
  'coverage',
  '__pycache__',
  'target',
  'vendor',
  '.venv',
  'venv',
]);

const IGNORED_EXT_RE =
  /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|zip|tar|gz|bz2|7z|rar|pdf|exe|dll|so|dylib|bin|wasm|class|jar|pyc|pyo|lock|map)$/i;

export interface GithubRepoSlimMaterial {
  defaultBranch: string | null;
  readme: string | null;
  treePaths: string[];
  manifestName: string | null;
  manifestContent: string | null;
}

interface GithubContentResponse {
  content?: string;
  encoding?: string;
  size?: number;
}

interface GithubTreeResponse {
  tree?: Array<{
    path?: string;
    type?: string;
  }>;
  truncated?: boolean;
}

interface GithubRepoInfoResponse {
  default_branch?: string;
}

function buildGithubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'personal-hub-bot/1.0',
  };
  if (config.githubToken) {
    headers.Authorization = `Bearer ${config.githubToken}`;
  }
  return headers;
}

function decodeBase64Content(encoded: string | undefined, encoding: string | undefined): string | null {
  if (!encoded || encoding !== 'base64') return null;
  try {
    return Buffer.from(encoded.replace(/\s+/g, ''), 'base64').toString('utf8');
  } catch {
    return null;
  }
}

/**
 * 清洗 README：移除 HTML 注释、徽章图片与冗长赞助/贡献者段落，保留核心说明。
 */
export function cleanReadmeText(raw: string, maxChars = MAX_README_CHARS): string {
  let text = raw
    // HTML comments
    .replace(/<!--[\s\S]*?-->/g, '')
    // Linked badge images [![alt](img)](url)
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '')
    // Plain markdown images ![alt](img)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // HTML img/picture tags
    .replace(/<picture[\s\S]*?<\/picture>/gi, '')
    .replace(/<img\b[^>]*>/gi, '')
    // Truncate long sponsors/contributors/license boilerplate sections
    .replace(
      /\n#{1,3}\s+(?:sponsors?|backers?|contributors?|acknowledgements?|star history|donate|donations?|license|支持与赞助|致谢|贡献者)\b[\s\S]*/i,
      '',
    )
    // Collapse excessive blank lines
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (text.length > maxChars) {
    text = text.slice(0, maxChars).trimEnd();
  }
  return text;
}

function shouldIgnoreTreePath(rawPath: string): boolean {
  const parts = rawPath.split('/');
  if (parts.length > 2) return true;
  if (parts.some((p) => IGNORED_DIRS.has(p))) return true;
  const base = parts[parts.length - 1] ?? '';
  if (
    base === 'package-lock.json' ||
    base === 'pnpm-lock.yaml' ||
    base === 'yarn.lock' ||
    base === 'Cargo.lock' ||
    base === 'poetry.lock' ||
    base === 'uv.lock' ||
    base === 'go.sum'
  ) {
    return true;
  }
  if (IGNORED_EXT_RE.test(base)) return true;
  return false;
}

export function filterShallowTreePaths(
  entries: Array<{ path?: string; type?: string }>,
  maxPaths = MAX_TREE_PATHS,
): string[] {
  const result: string[] = [];
  for (const entry of entries) {
    const p = entry.path?.trim();
    if (!p || shouldIgnoreTreePath(p)) continue;
    const label = entry.type === 'tree' ? `${p}/` : p;
    result.push(label);
    if (result.length >= maxPaths) break;
  }
  return result;
}

function compactManifestText(name: string, raw: string): string {
  const trimmed = raw.trim();
  if (name === 'package.json' && trimmed.length > MAX_MANIFEST_CHARS) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const subset: Record<string, unknown> = {};
      for (const key of [
        'name',
        'description',
        'type',
        'scripts',
        'dependencies',
        'devDependencies',
        'peerDependencies',
      ]) {
        if (key in parsed) subset[key] = parsed[key];
      }
      const compact = JSON.stringify(subset, null, 2);
      return compact.length > MAX_MANIFEST_CHARS
        ? compact.slice(0, MAX_MANIFEST_CHARS)
        : compact;
    } catch {
      // Fallback to truncation
    }
  }
  return trimmed.length > MAX_MANIFEST_CHARS
    ? trimmed.slice(0, MAX_MANIFEST_CHARS)
    : trimmed;
}

export async function fetchGithubRepoSlimMaterial(
  repoFullName: string,
  knownDefaultBranch: string | null,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; retryDelayMs?: number } = {},
): Promise<GithubRepoSlimMaterial> {
  const [owner, repo] = repoFullName.split('/');
  if (!owner || !repo) {
    throw new Error(`非法的仓库名: ${repoFullName}`);
  }

  const headers = buildGithubHeaders();
  const baseFetchOpts = {
    headers,
    timeoutMs: options.timeoutMs ?? 12_000,
    maxBytes: 1024 * 1024,
    retries: 1,
    retryDelayMs: options.retryDelayMs ?? 600,
    fetchImpl: options.fetchImpl,
  };

  let defaultBranch = knownDefaultBranch?.trim() || null;
  if (!defaultBranch) {
    try {
      const repoRes = await fetchTextWithLimit(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
        baseFetchOpts,
      );
      const repoInfo = JSON.parse(repoRes.text) as GithubRepoInfoResponse;
      defaultBranch = repoInfo.default_branch?.trim() || 'main';
    } catch (err) {
      if (err instanceof HttpStatusError && err.status === 404) {
        throw err;
      }
      defaultBranch = 'main';
    }
  }

  // 1 & 2. README 与浅层目录树并行拉取，大幅缩短等待耗时
  const [readmeResult, treeResult] = await Promise.all([
    (async (): Promise<string | null> => {
      try {
        const readmeRes = await fetchTextWithLimit(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/readme`,
          baseFetchOpts,
        );
        const readmeJson = JSON.parse(readmeRes.text) as GithubContentResponse;
        const decoded = decodeBase64Content(readmeJson.content, readmeJson.encoding);
        if (decoded) {
          const cleaned = cleanReadmeText(decoded);
          return cleaned || null;
        }
        return null;
      } catch (err) {
        if (!(err instanceof HttpStatusError && err.status === 404)) {
          console.warn(`[ai:github] README fetch failed for ${repoFullName}:`, err);
        }
        return null;
      }
    })(),
    (async (): Promise<Array<{ path?: string; type?: string }>> => {
      try {
        const treeRes = await fetchTextWithLimit(
          `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
          { ...baseFetchOpts, maxBytes: 2 * 1024 * 1024 },
        );
        const treeJson = JSON.parse(treeRes.text) as GithubTreeResponse;
        return Array.isArray(treeJson.tree) ? treeJson.tree : [];
      } catch (err) {
        if (!(err instanceof HttpStatusError && err.status === 404)) {
          console.warn(`[ai:github] Tree fetch failed for ${repoFullName}:`, err);
        }
        return [];
      }
    })(),
  ]);

  const readme = readmeResult;
  const rawEntries = treeResult;
  const treePaths = filterShallowTreePaths(rawEntries);

  // 3. One dependency manifest from repo root
  let manifestName: string | null = null;
  let manifestContent: string | null = null;
  const rootFiles = new Set(
    rawEntries
      .filter((e) => e.type === 'blob' && e.path && !e.path.includes('/'))
      .map((e) => e.path!),
  );
  const targetManifest = MANIFEST_PRIORITY.find((name) => rootFiles.has(name));

  if (targetManifest) {
    try {
      const manifestRes = await fetchTextWithLimit(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeURIComponent(targetManifest)}?ref=${encodeURIComponent(defaultBranch)}`,
        { ...baseFetchOpts, maxBytes: 256 * 1024 },
      );
      const manifestJson = JSON.parse(manifestRes.text) as GithubContentResponse;
      if ((manifestJson.size ?? 0) <= MAX_MANIFEST_BYTES) {
        const decoded = decodeBase64Content(
          manifestJson.content,
          manifestJson.encoding,
        );
        if (decoded) {
          manifestName = targetManifest;
          manifestContent = compactManifestText(targetManifest, decoded);
        }
      }
    } catch (err) {
      if (!(err instanceof HttpStatusError && err.status === 404)) {
        console.warn(
          `[ai:github] Manifest (${targetManifest}) fetch failed for ${repoFullName}:`,
          err,
        );
      }
    }
  }

  return {
    defaultBranch,
    readme,
    treePaths,
    manifestName,
    manifestContent,
  };
}
