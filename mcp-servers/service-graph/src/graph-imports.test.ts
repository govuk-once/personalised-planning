// Sync check, part 1: only the graph accessor reads values from graph-data.ts, so every
// tool serves the selected variant. Part 2, the graph data hash, is in upstream.test.ts.
//
// Allowed: graph-variants.ts (the accessor), dump-graph.ts (dumps the source graph on
// purpose) and tests. Type-only imports are allowed everywhere.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = dirname(fileURLToPath(import.meta.url));
const ALLOWED = new Set(['graph-variants.ts', 'dump-graph.ts']);

/** True if the source imports or re-exports any value from graph-data.js. */
export function importsGraphValues(source: string): boolean {
  const statements = source.matchAll(
    /\b(import|export)\s+([^;]*?)\s+from\s+['"](?:\.{1,2}\/)+graph-data(?:\.js|\.ts)?['"]/g,
  );
  for (const [, , clause] of statements) {
    if (/^type\s/.test(clause)) continue;  // import type { … } / export type { … }
    const named = clause.match(/\{([^}]*)\}/);
    const outside = clause.replace(/\{[^}]*\}/, '').replace(/,/g, '').trim();
    if (outside) return true;  // default or namespace import, or export *
    const specifiers = (named?.[1] ?? '').split(',').map(s => s.trim()).filter(Boolean);
    if (specifiers.some(s => !s.startsWith('type '))) return true;
  }
  return /\bimport\s*\(\s*['"](?:\.{1,2}\/)+graph-data(?:\.js|\.ts)?['"]/.test(source);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sourceFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

test('only the accessor and dump-graph.ts import graph values', () => {
  const offenders = sourceFiles(src)
    .filter(path => !ALLOWED.has(relative(src, path)))
    .filter(path => importsGraphValues(readFileSync(path, 'utf8')))
    .map(path => relative(src, path));

  assert.deepEqual(offenders, [], 'read the graph through getGraph() in graph-variants.ts');
});

test('the check catches direct value imports', () => {
  assert.equal(importsGraphValues(`import { NODES } from './graph-data.js';`), true);
  assert.equal(importsGraphValues(`import { type ServiceNode, EDGES } from './graph-data.js';`), true);
  assert.equal(importsGraphValues(`import * as data from '../graph-data.js';`), true);
  assert.equal(importsGraphValues(`export { NODES } from './graph-data.js';`), true);
  assert.equal(importsGraphValues(`export * from './graph-data';`), true);
  assert.equal(importsGraphValues(`const d = await import('./graph-data.js');`), true);
  assert.equal(importsGraphValues(`import {\n  LIFE_EVENTS,\n} from "./graph-data.js";`), true);
});

test('the check allows type-only imports', () => {
  assert.equal(importsGraphValues(`import type { ServiceNode } from './graph-data.js';`), false);
  assert.equal(importsGraphValues(`import { type ServiceNode, type Nation } from './graph-data.js';`), false);
  assert.equal(importsGraphValues(`import { getGraph } from './graph-variants.js';`), false);
});
