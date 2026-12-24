/**
 * list_step_by_steps.ts — Write the list of GOV.UK step-by-step pages
 *
 * Pages through the GOV.UK Search API for every step-by-step navigation page
 * and writes their paths to data/step-by-step-paths.json, which step-by-step
 * blocking reads (GRAPH_BLOCK_STEP_BY_STEP). Run it with:
 *
 *   npm run list-step-by-steps
 */

import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEARCH_URL = 'https://www.gov.uk/api/search.json';
const PAGE_SIZE = 100;
const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data', 'step-by-step-paths.json');

interface SearchPage {
  total:   number;
  results: { link: string }[];
}

async function page(start: number): Promise<SearchPage> {
  const url = new URL(SEARCH_URL);
  url.searchParams.set('filter_content_store_document_type', 'step_by_step_nav');
  url.searchParams.set('fields', 'link');
  url.searchParams.set('count', String(PAGE_SIZE));
  url.searchParams.set('start', String(start));

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Search API returned ${response.status} for ${url}`);
  return (await response.json()) as SearchPage;
}

const links: string[] = [];
let total = Infinity;
while (links.length < total) {
  const { total: pageTotal, results } = await page(links.length);
  total = pageTotal;
  if (results.length === 0) break;
  links.push(...results.map(r => r.link));
}

if (links.length !== total) throw new Error(`Expected ${total} step-by-steps, got ${links.length}`);

const paths = [...new Set(links)].sort();
writeFileSync(OUTPUT, `${JSON.stringify({ generated_at: new Date().toISOString(), paths }, null, 2)}\n`);
console.log(`Wrote ${paths.length} step-by-step paths to ${OUTPUT}`);
