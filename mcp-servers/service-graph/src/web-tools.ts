/**
 * web-tools.ts — GOV.UK search and page fetch, for the R-WEB baseline arm
 *
 * These reproduce the original service graph POC's no-graph control
 * (handleWebSearch and handleWebFetch in the upstream repo's
 * scripts/run-experiment.ts), so R-WEB measures the same thing. Two changes:
 *
 *   - Fetching checks the URL's actual hostname against WEB_ALLOWED_HOSTS, on
 *     every redirect hop, rather than looking for "gov.uk" anywhere in the URL.
 *   - With GRAPH_BLOCK_STEP_BY_STEP=true, fetch refuses step-by-step pages and
 *     search leaves them out.
 *
 * Responses can be cached per run (web-cache.ts), and requests back off and
 * retry on HTTP 429. This repo only: upstream has no web tools.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { logged } from './logged-tool.js';
import { isStepByStep } from './step-by-step.js';

export const DEFAULT_ALLOWED_HOSTS = 'gov.uk,*.gov.uk,nidirect.gov.uk';

const SEARCH_URL = 'https://www.gov.uk/api/search.json';
const USER_AGENT = 'Mozilla/5.0 (research/evaluation bot)';
const SEARCH_TIMEOUT_MS = 8_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_CHARS = 6_000;
const MAX_REDIRECTS = 5;
const MAX_ATTEMPTS = 5;
const BACKOFF_MS = 500;

/** A response as the tools see it, and as the cache stores it. */
export interface WebResponse {
  status:       number;
  body:         string;
  retrieved_at: string;
}

/** Per-run response cache (web-cache.ts). `request` is the tool name plus the normalised query or URL. */
export interface WebCache {
  get(request: string): Promise<WebResponse | undefined>;
  /** Store the response unless one is already stored, and return whichever is stored. */
  putIfAbsent(request: string, response: WebResponse): Promise<WebResponse>;
}

export interface WebSettings {
  allowedHosts:    string[];
  blockStepByStep: boolean;
}

export interface WebDeps {
  fetch: typeof fetch;
  cache?: WebCache;
  sleep: (ms: number) => Promise<void>;
  now:   () => Date;
  fetchTimeoutMs?: number;  // tests only; FETCH_TIMEOUT_MS otherwise
}

export const defaultDeps: WebDeps = {
  fetch: (...args) => fetch(...args),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  now:   () => new Date(),
};

/** What a tool gives the planner, and the URLs it returned, for the log. */
export interface WebResult {
  text:     string;
  returned: string[];
}

// ─── HOSTS ──────────────────────────────────────────────────────────────────

export function parseAllowedHosts(value: string | undefined): string[] {
  return (value?.trim() || DEFAULT_ALLOWED_HOSTS)
    .split(',')
    .map(host => host.trim().toLowerCase())
    .filter(Boolean);
}

/** Exact hosts, and "*.example.com" for any subdomain of example.com (not example.com itself). */
export function hostAllowed(hostname: string, allowed: string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowed.some(entry =>
    entry.startsWith('*.') ? host.endsWith(entry.slice(1)) && host.length > entry.length - 1 : host === entry,
  );
}

// ─── REQUESTS ───────────────────────────────────────────────────────────────

class HttpError extends Error {
  constructor(readonly status: number, readonly statusText: string) {
    super(`HTTP ${status}${statusText ? `: ${statusText}` : ''}`);
  }
}

/** fetch, retried with exponential back-off while the server answers 429. */
async function fetchWithBackoff(url: string, init: RequestInit, deps: WebDeps): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const response = await deps.fetch(url, init);
    if (response.status !== 429 || attempt === MAX_ATTEMPTS) return response;
    await deps.sleep(BACKOFF_MS * 2 ** (attempt - 1));
  }
}

/** A response from the cache, or downloaded and then cached. Only successful responses are cached. */
async function cached(request: string, download: () => Promise<Omit<WebResponse, 'retrieved_at'>>, deps: WebDeps): Promise<WebResponse> {
  const hit = await deps.cache?.get(request);
  if (hit) return hit;

  const response = { ...(await download()), retrieved_at: deps.now().toISOString() };
  if (!deps.cache || response.status < 200 || response.status >= 300) return response;
  return deps.cache.putIfAbsent(request, response);
}

// ─── search_govuk ───────────────────────────────────────────────────────────

interface SearchResult { title: string; description: string; link: string }

export function searchRequestUrl(query: string, settings: WebSettings): string {
  const url = `${SEARCH_URL}?q=${encodeURIComponent(query)}&count=5`;
  return settings.blockStepByStep ? `${url}&reject_content_store_document_type=step_by_step_nav` : url;
}

export async function searchGovuk(query: string, settings: WebSettings, deps: WebDeps = defaultDeps): Promise<WebResult> {
  try {
    const url = searchRequestUrl(query, settings);
    const request = `search_govuk ${query.trim().toLowerCase().replace(/\s+/g, ' ')}${settings.blockStepByStep ? ' blocked' : ''}`;
    const response = await cached(request, async () => {
      const res = await fetchWithBackoff(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      }, deps);
      return { status: res.status, body: res.ok ? await res.text() : '' };
    }, deps);

    if (response.status < 200 || response.status >= 300) {
      return { text: `Search error: HTTP ${response.status}`, returned: [] };
    }
    const data = JSON.parse(response.body) as { results?: SearchResult[] };
    const results = (data.results ?? [])
      .filter(r => !(settings.blockStepByStep && isStepByStep(r.link)))
      .slice(0, 5);
    if (!results.length) return { text: 'No results found.', returned: [] };

    const links = results.map(r => `https://www.gov.uk${r.link}`);
    return {
      text: results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.description}\n   ${links[i]}`).join('\n\n'),
      returned: links,
    };
  } catch (e: unknown) {
    return { text: `Search error: ${e instanceof Error ? e.message : String(e)}`, returned: [] };
  }
}

// ─── fetch_govuk_page ───────────────────────────────────────────────────────

/** Page text as the POC cleaned it. */
export function cleanHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CHARS);
}

/** Why a URL can't be fetched, or null if it can. */
function refusal(url: URL, settings: WebSettings): string | null {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Error: Only GOV.UK URLs are permitted.';
  if (!hostAllowed(url.hostname, settings.allowedHosts)) return 'Error: Only GOV.UK URLs are permitted.';
  if (settings.blockStepByStep && isStepByStep(url.href)) {
    return 'Error: This page is unavailable. Step-by-step pages are blocked in this run.';
  }
  return null;
}

/** Normalised URL for the cache key: lower-case host, no fragment. */
function cacheKey(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = '';
  return `fetch_govuk_page ${copy.href}`;
}

export async function fetchGovukPage(rawUrl: string, settings: WebSettings, deps: WebDeps = defaultDeps): Promise<WebResult> {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return { text: 'Error: Only GOV.UK URLs are permitted.', returned: [] };
  }
  const refused = refusal(url, settings);
  if (refused) return { text: refused, returned: [] };

  try {
    const signal = AbortSignal.timeout(deps.fetchTimeoutMs ?? FETCH_TIMEOUT_MS);
    let finalUrl = url;
    const response = await cached(cacheKey(url), async () => {
      for (let hop = 0; ; hop++) {
        const res = await fetchWithBackoff(finalUrl.href, {
          headers: { 'User-Agent': USER_AGENT },
          redirect: 'manual',
          signal,
        }, deps);

        const location = res.headers.get('location');
        if (res.status >= 300 && res.status < 400 && location) {
          if (hop === MAX_REDIRECTS) throw new Error('too many redirects');
          finalUrl = new URL(location, finalUrl);
          const offList = refusal(finalUrl, settings);
          if (offList) throw new RefusedRedirect(offList, finalUrl.href);
          continue;
        }
        if (!res.ok) throw new HttpError(res.status, res.statusText);
        return { status: res.status, body: cleanHtml(await res.text()) };
      }
    }, deps);

    return { text: response.body, returned: [finalUrl.href] };
  } catch (e: unknown) {
    if (e instanceof RefusedRedirect) return { text: `${e.message} (redirected to ${e.target})`, returned: [] };
    if (e instanceof HttpError) return { text: `HTTP ${e.status}: ${e.statusText}`, returned: [] };
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      return { text: `Fetch error: the page did not respond within ${FETCH_TIMEOUT_MS / 1000} seconds.`, returned: [] };
    }
    return { text: `Fetch error: ${e instanceof Error ? e.message : String(e)}`, returned: [] };
  }
}

class RefusedRedirect extends Error {
  constructor(message: string, readonly target: string) {
    super(message);
  }
}

// ─── REGISTRATION ───────────────────────────────────────────────────────────


/** Register search_govuk and fetch_govuk_page, with the POC control's descriptions. */
export function registerWebTools(server: McpServer, settings: WebSettings, deps: WebDeps = defaultDeps): void {
  const reply = ({ text, returned }: WebResult) => ({ content: [{ type: 'text' as const, text }], returned });

  server.tool(
    'search_govuk',
    'Search GOV.UK for information about government services. Returns page titles, descriptions, and URLs.',
    { query: z.string().describe('Search query (will be scoped to GOV.UK).') },
    logged('search_govuk', async ({ query }: { query: string }) => reply(await searchGovuk(query, settings, deps))),
  );

  server.tool(
    'fetch_govuk_page',
    'Fetch the content of a GOV.UK page.',
    { url: z.string().describe('The GOV.UK URL to fetch.') },
    logged('fetch_govuk_page', async ({ url }: { url: string }) => reply(await fetchGovukPage(url, settings, deps))),
  );
}
