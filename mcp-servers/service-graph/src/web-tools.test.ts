// R-WEB tools (spec: web-baseline-tools). fetch is mocked throughout; no test touches the network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATUS_CODES } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanHtml,
  fetchGovukPage,
  hostAllowed,
  parseAllowedHosts,
  searchGovuk,
  searchRequestUrl,
  type WebDeps,
  type WebSettings,
} from './web-tools.js';

const fixture = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'apply-first-provisional-driving-licence.html'),
  'utf8',
);

const OPEN: WebSettings = { allowedHosts: parseAllowedHosts(undefined), blockStepByStep: false };
const BLOCKED: WebSettings = { ...OPEN, blockStepByStep: true };

type Reply = { status?: number; body?: string; location?: string };

/** A fetch that answers from a list of replies and records what it was asked. */
function mockFetch(replies: Reply[] | ((url: string, init?: RequestInit) => Promise<Reply>)) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const queue = Array.isArray(replies) ? [...replies] : null;
  const deps: WebDeps = {
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      const reply = queue ? queue.shift() ?? { status: 500 } : await (replies as Function)(url, init);
      return new Response(reply.body ?? '', {
        status: reply.status ?? 200,
        statusText: STATUS_CODES[reply.status ?? 200],
        headers: reply.location ? { location: reply.location } : {},
      });
    }) as typeof fetch,
    sleep: async () => {},
    now: () => new Date('2026-12-10T12:00:00Z'),
  };
  return { deps, calls };
}

function searchBody(n: number, extra: { link: string; title?: string }[] = []) {
  const results = [
    ...extra.map(r => ({ title: r.title ?? 'Step by step', description: 'd', link: r.link })),
    ...Array.from({ length: n }, (_, i) => ({ title: `Title ${i + 1}`, description: `Desc ${i + 1}`, link: `/page-${i + 1}` })),
  ];
  return JSON.stringify({ results });
}

// ─── search_govuk ───────────────────────────────────────────────────────────

test('search: up to 5 numbered results with title, description and full link', async () => {
  const { deps, calls } = mockFetch([{ body: searchBody(7) }]);
  const result = await searchGovuk('provisional driving licence', OPEN, deps);

  assert.equal(calls[0].url, 'https://www.gov.uk/api/search.json?q=provisional%20driving%20licence&count=5');
  assert.equal(
    result.text.split('\n\n')[0],
    '1. Title 1\n   Desc 1\n   https://www.gov.uk/page-1',
  );
  assert.equal(result.text.split('\n\n').length, 5);
  assert.deepEqual(result.returned, [1, 2, 3, 4, 5].map(i => `https://www.gov.uk/page-${i}`));
});

test('search: no results', async () => {
  const { deps } = mockFetch([{ body: JSON.stringify({ results: [] }) }]);
  assert.equal((await searchGovuk('x', OPEN, deps)).text, 'No results found.');
});

test('search: an API error after retries is reported, not an empty list', async () => {
  const { deps, calls } = mockFetch(Array(5).fill({ status: 429 }));
  const result = await searchGovuk('x', OPEN, deps);
  assert.equal(result.text, 'Search error: HTTP 429');
  assert.equal(calls.length, 5, 'five attempts on 429');

  const down = mockFetch([{ status: 503 }]);
  assert.equal((await searchGovuk('x', OPEN, down.deps)).text, 'Search error: HTTP 503');
  assert.equal(down.calls.length, 1, 'no retry on other errors');
});

test('search: a 429 backs off and then succeeds', async () => {
  const waits: number[] = [];
  const { deps } = mockFetch([{ status: 429 }, { status: 429 }, { body: searchBody(1) }]);
  deps.sleep = async ms => { waits.push(ms); };
  assert.match((await searchGovuk('x', OPEN, deps)).text, /^1\. Title 1/);
  assert.deepEqual(waits, [500, 1000]);
});

test('search: a network failure is reported', async () => {
  const { deps } = mockFetch(async () => { throw new Error('socket hang up'); });
  assert.equal((await searchGovuk('x', OPEN, deps)).text, 'Search error: socket hang up');
});

// ─── fetch_govuk_page ───────────────────────────────────────────────────────

test('fetch: a saved GOV.UK page is cleaned like the POC', async () => {
  const { deps, calls } = mockFetch([{ body: fixture }]);
  const url = 'https://www.gov.uk/apply-first-provisional-driving-licence';
  const result = await fetchGovukPage(url, OPEN, deps);

  assert.equal(calls[0].init?.redirect, 'manual');
  assert.deepEqual(result.returned, [url]);
  assert.equal(result.text, cleanHtml(fixture));
  assert.ok(result.text.length <= 6000);
  assert.match(result.text, /provisional driving licence/i);
  assert.doesNotMatch(result.text, /<[a-z][^>]*>|<\/script>|\s{2,}/i);
});

test('fetch: cleaning strips scripts, styles and tags, decodes entities, collapses space, cuts to 6,000', () => {
  const html = '<style>p{}</style><script>var a = "<b>";</script><p>Fish &amp; chips&nbsp;&lt;3&gt;</p>\n\n<div>x</div>';
  assert.equal(cleanHtml(html), 'Fish & chips <3> x');
  assert.equal(cleanHtml(`<p>${'a '.repeat(5000)}</p>`).length, 6000);
});

test('fetch: a slow page times out', async () => {
  const { deps } = mockFetch((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
  }));
  deps.fetchTimeoutMs = 50;
  const result = await fetchGovukPage('https://www.gov.uk/slow', OPEN, deps);
  assert.equal(result.text, 'Fetch error: the page did not respond within 10 seconds.');
  assert.deepEqual(result.returned, []);
});

test('fetch: HTTP errors are reported as the POC did', async () => {
  const { deps } = mockFetch([{ status: 404 }]);
  assert.equal((await fetchGovukPage('https://www.gov.uk/nope', OPEN, deps)).text, 'HTTP 404: Not Found');
});

// ─── allowed hosts ──────────────────────────────────────────────────────────

test('hosts: the default list, exact hosts and wildcards', () => {
  assert.deepEqual(parseAllowedHosts(undefined), ['gov.uk', '*.gov.uk', 'nidirect.gov.uk']);
  assert.deepEqual(parseAllowedHosts(' www.gov.uk , *.nhs.uk '), ['www.gov.uk', '*.nhs.uk']);
  const hosts = parseAllowedHosts(undefined);
  assert.equal(hostAllowed('www.gov.uk', hosts), true);
  assert.equal(hostAllowed('gov.uk', hosts), true);
  assert.equal(hostAllowed('WWW.GOV.UK', hosts), true);
  assert.equal(hostAllowed('www.nidirect.gov.uk', hosts), true);
  assert.equal(hostAllowed('gov.uk.example.com', hosts), false);
  assert.equal(hostAllowed('evilgov.uk', hosts), false);
  assert.equal(hostAllowed('nhs.uk', parseAllowedHosts('*.nhs.uk')), false, 'a wildcard is subdomains only');
});

test('fetch: an allowed host is fetched', async () => {
  const { deps, calls } = mockFetch([{ body: '<p>ok</p>' }]);
  const result = await fetchGovukPage('https://www.gov.uk/apply-first-provisional-driving-licence', OPEN, deps);
  assert.equal(result.text, 'ok');
  assert.equal(calls.length, 1);
});

test('fetch: a look-alike host is refused without a request', async () => {
  const { deps, calls } = mockFetch([{ body: 'x' }]);
  for (const url of ['https://gov.uk.example.com/page', 'https://example.com/?gov.uk', 'file:///etc/gov.uk', 'not a url']) {
    assert.equal((await fetchGovukPage(url, OPEN, deps)).text, 'Error: Only GOV.UK URLs are permitted.', url);
  }
  assert.equal(calls.length, 0);
});

test('fetch: a redirect off the allowlist is not followed', async () => {
  const { deps, calls } = mockFetch([{ status: 302, location: 'https://example.com/elsewhere' }, { body: 'x' }]);
  const result = await fetchGovukPage('https://www.gov.uk/moved', OPEN, deps);
  assert.equal(result.text, 'Error: Only GOV.UK URLs are permitted. (redirected to https://example.com/elsewhere)');
  assert.equal(calls.length, 1);
});

test('fetch: a redirect within the allowlist is followed and re-checked each hop', async () => {
  const { deps, calls } = mockFetch([
    { status: 301, location: '/next' },
    { status: 302, location: 'https://www.nidirect.gov.uk/final' },
    { body: '<p>done</p>' },
  ]);
  const result = await fetchGovukPage('https://www.gov.uk/start', OPEN, deps);
  assert.equal(result.text, 'done');
  assert.deepEqual(calls.map(c => c.url), ['https://www.gov.uk/start', 'https://www.gov.uk/next', 'https://www.nidirect.gov.uk/final']);
  assert.deepEqual(result.returned, ['https://www.nidirect.gov.uk/final']);
});

// ─── step-by-step blocking ──────────────────────────────────────────────────

test('blocked: fetching a step-by-step page is refused without a request', async () => {
  const { deps, calls } = mockFetch([{ body: 'x' }]);
  const result = await fetchGovukPage('https://www.gov.uk/Learn-To-Drive-A-Car/', BLOCKED, deps);
  assert.match(result.text, /unavailable/);
  assert.equal(calls.length, 0);
  assert.equal((await fetchGovukPage('https://www.gov.uk/learn-to-drive-a-car', OPEN, deps)).text, 'x');
});

test('blocked: a redirect to a step-by-step page is refused', async () => {
  const { deps } = mockFetch([{ status: 302, location: '/learn-to-drive-a-car' }]);
  assert.match((await fetchGovukPage('https://www.gov.uk/driving', BLOCKED, deps)).text, /unavailable/);
});

test('blocked: search asks the API to leave step-by-steps out, and drops any it returns', async () => {
  assert.equal(
    searchRequestUrl('learn to drive', BLOCKED),
    'https://www.gov.uk/api/search.json?q=learn%20to%20drive&count=5&reject_content_store_document_type=step_by_step_nav',
  );
  assert.equal(searchRequestUrl('learn to drive', OPEN).includes('reject_'), false);

  const { deps } = mockFetch([{ body: searchBody(5, [{ link: '/learn-to-drive-a-car' }]) }]);
  const result = await searchGovuk('learn to drive', BLOCKED, deps);
  assert.equal(result.returned.includes('https://www.gov.uk/learn-to-drive-a-car'), false);
  assert.equal(result.returned.length, 5);
});
