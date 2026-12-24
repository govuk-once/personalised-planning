/**
 * graph-variants.ts — The one way to read the service graph
 *
 * Every graph consumer calls getGraph() instead of importing graph-data.js. The
 * graph it returns is a copy of the source graph with the variants named in
 * GRAPH_VARIANT applied in order, so one server build can serve several
 * experiment arms. The source graph in graph-data.ts is never changed.
 *
 *   GRAPH_VARIANT             comma-separated variant names, applied left to
 *                             right (default "baseline")
 *   GRAPH_BLOCK_STEP_BY_STEP  "true" or "false" (default "false"); "true" withholds
 *                             GOV.UK step-by-step pages (step-by-step.ts)
 *
 * A variant can transform the graph, declare which tool groups the server
 * registers, or both. The tool set is the union of the listed variants' groups;
 * a variant that declares none registers the graph tools.
 *
 * To add a variant, add an entry to VARIANTS with a description and an apply()
 * that returns the changed graph. apply() gets its own copy, so it can change
 * the graph in place and return it.
 */

import { NODES, EDGES, LIFE_EVENTS, DEPT_CONTACTS } from './graph-data.js';
import { blockGraph } from './step-by-step.js';

export interface Graph {
  nodes:        typeof NODES;
  edges:        typeof EDGES;
  lifeEvents:   typeof LIFE_EVENTS;
  deptContacts: typeof DEPT_CONTACTS;
}

export type ToolGroup = 'graph' | 'web';

export interface Variant {
  description: string;
  tools?:      ToolGroup[];
  apply?:      (graph: Graph) => Graph;
}

export const VARIANTS: Record<string, Variant> = {
  baseline: {
    description: 'The graph exactly as defined in graph-data.ts, served by the graph tools.',
  },
  'web-only': {
    description: 'No graph tools; only the GOV.UK web search and fetch tools (R-WEB).',
    tools: ['web'],
  },
};

export interface GraphSettings {
  variants:        string[];
  blockStepByStep: boolean;
}

const BLOCKING_VALUES = ['true', 'false'];

/** Read and check GRAPH_VARIANT and GRAPH_BLOCK_STEP_BY_STEP. Throws on a bad value. */
export function readGraphSettings(env: NodeJS.ProcessEnv = process.env): GraphSettings {
  const raw = env.GRAPH_VARIANT?.trim() || 'baseline';
  const variants = raw.split(',').map(name => name.trim());

  const unknown = variants.filter(name => !Object.hasOwn(VARIANTS, name));
  if (unknown.length) {
    const names = unknown.map(name => `"${name}"`).join(', ');
    const valid = Object.keys(VARIANTS).join(', ');
    throw new Error(`Unknown GRAPH_VARIANT ${names}. Valid variants: ${valid}.`);
  }

  const blocking = env.GRAPH_BLOCK_STEP_BY_STEP?.trim() ?? 'false';
  if (!BLOCKING_VALUES.includes(blocking)) {
    throw new Error(
      `Invalid GRAPH_BLOCK_STEP_BY_STEP "${blocking}". Accepted values: ${BLOCKING_VALUES.join(', ')}.`,
    );
  }

  return { variants, blockStepByStep: blocking === 'true' };
}

/** A fresh copy of the source graph. */
export function sourceGraph(): Graph {
  return structuredClone({
    nodes:        NODES,
    edges:        EDGES,
    lifeEvents:   LIFE_EVENTS,
    deptContacts: DEPT_CONTACTS,
  });
}

/** Apply the named variants, in order, to a copy of the given graph. */
export function applyVariants(names: string[], graph: Graph = sourceGraph()): Graph {
  let result = structuredClone(graph);
  for (const name of names) {
    const apply = VARIANTS[name]?.apply;
    if (apply) result = apply(result);
  }
  return result;
}

/** The tool groups the named variants register. */
export function toolGroups(names: string[]): Set<ToolGroup> {
  return new Set(names.flatMap(name => VARIANTS[name]?.tools ?? ['graph']));
}

let settings: GraphSettings | undefined;
let graph: Graph | undefined;

/** The settings for this process, read and checked once. */
export function graphSettings(): GraphSettings {
  settings ??= readGraphSettings();
  return settings;
}

/** The graph for this process, built on first use. Step-by-step blocking runs last. */
export function getGraph(): Graph {
  if (!graph) {
    const { variants, blockStepByStep } = graphSettings();
    const varied = applyVariants(variants);
    graph = blockStepByStep ? blockGraph(varied) : varied;
  }
  return graph;
}

/** Forget the memoised settings and graph. For tests only. */
export function resetGraphForTests(): void {
  settings = undefined;
  graph = undefined;
}
