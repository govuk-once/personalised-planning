/**
 * graph-version.ts — Which graph this server is serving
 *
 * The graph version is the SHA-256 of graph-data.ts recorded in UPSTREAM.json
 * (written when the graph is synced from upstream; see the README). esbuild
 * bundles UPSTREAM.json into the build. If the file is missing the server still
 * starts, and reports the version as "unknown".
 */

export interface GraphVersion {
  graph_version:   string;  // "sha256:<hex>" or "unknown"
  upstream_commit: string;  // the upstream commit the graph was copied from, or "unknown"
}

interface Upstream {
  graph_data_sha256?: unknown;
  commit?:            unknown;
}

export function graphVersion(upstream: Upstream | undefined): GraphVersion {
  const hash = upstream?.graph_data_sha256;
  const commit = upstream?.commit;

  return {
    graph_version:   typeof hash === 'string' && hash ? `sha256:${hash}` : 'unknown',
    upstream_commit: typeof commit === 'string' && commit ? commit : 'unknown',
  };
}

/** UPSTREAM.json, or undefined if it is missing or unreadable. */
export async function loadUpstream(): Promise<Upstream | undefined> {
  try {
    return (await import('./UPSTREAM.json', { with: { type: 'json' } })).default;
  } catch {
    return undefined;
  }
}
