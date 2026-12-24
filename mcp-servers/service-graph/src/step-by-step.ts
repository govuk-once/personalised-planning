/**
 * step-by-step.ts — Withhold GOV.UK step-by-step pages (GRAPH_BLOCK_STEP_BY_STEP)
 *
 * The blocked arms test whether the planner can rebuild a journey without the
 * step-by-step page that already describes it. The paths come from
 * data/step-by-step-paths.json (npm run list-step-by-steps), bundled into the
 * build. Paths are compared after normalising: lower case, no trailing slash,
 * no query string or fragment, and only on www.gov.uk or gov.uk.
 *
 * For the graph tools, blockGraph() runs last in getGraph(), so every tool sees
 * the same graph: services whose page is a step-by-step are dropped, with their
 * edges, and any other link to one is removed. blockProvenance() does the same
 * for the provenance get_service returns, which doesn't come from the graph.
 */

import stepByStepJson from '../data/step-by-step-paths.json' with { type: 'json' };
import type { Graph } from './graph-variants.js';
import type { ServiceProvenance } from './provenance-view.js';

const GOVUK_HOSTS = new Set(['www.gov.uk', 'gov.uk']);
const WITHHELD = '(link withheld)';

export const STEP_BY_STEP_PATHS: ReadonlySet<string> = new Set(
  stepByStepJson.paths.map(path => normalisePath(path)).filter((p): p is string => p !== null),
);

/** The normalised GOV.UK path of a URL or path, or null if it isn't on GOV.UK. */
export function normalisePath(urlOrPath: string): string | null {
  let url: URL;
  try {
    url = new URL(urlOrPath.trim(), 'https://www.gov.uk');
  } catch {
    return null;
  }
  if (!GOVUK_HOSTS.has(url.hostname.toLowerCase())) return null;

  return url.pathname.toLowerCase().replace(/\/+$/, '') || '/';
}

export function isStepByStep(urlOrPath: string, paths: ReadonlySet<string> = STEP_BY_STEP_PATHS): boolean {
  const path = normalisePath(urlOrPath);
  return path !== null && paths.has(path);
}

const URL_IN_TEXT = /https?:\/\/[^\s"'<>)\]]+/gi;

/**
 * A string with blocked links taken out: undefined if the string is itself a
 * blocked link, otherwise the text with each blocked link replaced.
 */
function scrub(value: string, paths: ReadonlySet<string>): string | undefined {
  if (/^https?:\/\/\S+$/i.test(value.trim()) || value.startsWith('/')) {
    return isStepByStep(value, paths) ? undefined : value;
  }
  return value.replace(URL_IN_TEXT, url => (isStepByStep(url, paths) ? WITHHELD : url));
}

/** Remove blocked links anywhere in a JSON-like value, in place. */
function scrubDeep(value: unknown, paths: ReadonlySet<string>): unknown {
  if (typeof value === 'string') return scrub(value, paths);
  if (Array.isArray(value)) {
    const kept = value.map(item => scrubDeep(item, paths)).filter(item => item !== undefined);
    value.splice(0, value.length, ...kept);
    return value;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const next = scrubDeep(item, paths);
      if (next === undefined) delete (value as Record<string, unknown>)[key];
      else (value as Record<string, unknown>)[key] = next;
    }
  }
  return value;
}

/** The graph without step-by-step pages. Changes the graph it's given, and returns it. */
export function blockGraph(graph: Graph, paths: ReadonlySet<string> = STEP_BY_STEP_PATHS): Graph {
  const dropped = new Set(
    Object.values(graph.nodes).filter(node => isStepByStep(node.govuk_url, paths)).map(node => node.id),
  );

  for (const id of dropped) delete graph.nodes[id];
  graph.edges = graph.edges.filter(e => !dropped.has(e.from) && !dropped.has(e.to));
  for (const event of graph.lifeEvents) {
    event.entryNodes = event.entryNodes.filter(id => !dropped.has(id));
  }

  scrubDeep(graph.nodes, paths);
  scrubDeep(graph.lifeEvents, paths);
  scrubDeep(graph.deptContacts, paths);
  return graph;
}

/** Provenance without step-by-step sources, or the quotes taken from them. */
export function blockProvenance(
  provenance: ServiceProvenance,
  paths: ReadonlySet<string> = STEP_BY_STEP_PATHS,
): ServiceProvenance {
  const fields = Object.fromEntries(
    Object.entries(provenance.fields).map(([path, evidence]) => {
      const { source, quote, moreQuotes, ...rest } = evidence;
      const sourceBlocked = source !== undefined && isStepByStep(source, paths);
      const keptQuotes = moreQuotes?.filter(q => !isStepByStep(q.url, paths));
      return [path, {
        ...rest,
        ...(sourceBlocked ? {} : { source, quote }),
        ...(keptQuotes?.length ? { moreQuotes: keptQuotes } : {}),
        ...(sourceBlocked ? { note: 'Source withheld: it is a step-by-step page.' } : {}),
      }];
    }),
  );
  return { ...provenance, fields: JSON.parse(JSON.stringify(fields)) };
}
