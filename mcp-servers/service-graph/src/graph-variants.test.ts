import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { NODES, EDGES, LIFE_EVENTS } from './graph-data.js';
import {
  VARIANTS,
  applyVariants,
  getGraph,
  graphSettings,
  readGraphSettings,
  resetGraphForTests,
  sourceGraph,
  toolGroups,
  type Graph,
} from './graph-variants.js';

// Two throwaway variants, added for these tests and removed afterwards.
function withTestVariants(run: () => void): void {
  VARIANTS['test-drop-edges'] = {
    description: 'test: remove every edge',
    apply: (g: Graph) => ({ ...g, edges: [] }),
  };
  VARIANTS['test-mark'] = {
    description: 'test: record how many edges it saw',
    apply: (g: Graph) => {
      g.lifeEvents[0].name = `edges seen: ${g.edges.length}`;
      return g;
    },
  };
  try {
    run();
  } finally {
    delete VARIANTS['test-drop-edges'];
    delete VARIANTS['test-mark'];
  }
}

afterEach(() => {
  resetGraphForTests();
  delete process.env.GRAPH_VARIANT;
  delete process.env.GRAPH_BLOCK_STEP_BY_STEP;
});

test('default settings are baseline, unblocked', () => {
  assert.deepEqual(readGraphSettings({}), { variants: ['baseline'], blockStepByStep: false });
  assert.deepEqual(readGraphSettings({ GRAPH_VARIANT: '' }).variants, ['baseline']);
});

test('default graph equals the source graph', () => {
  const g = getGraph();
  assert.deepEqual(g.nodes, NODES);
  assert.deepEqual(g.edges, EDGES);
  assert.deepEqual(g.lifeEvents, LIFE_EVENTS);
  assert.notEqual(g.nodes, NODES, 'getGraph() must return a copy');
});

test('getGraph() is memoised', () => {
  assert.equal(getGraph(), getGraph());
});

test('a named variant is read from GRAPH_VARIANT', () => {
  process.env.GRAPH_VARIANT = 'web-only';
  assert.deepEqual(graphSettings().variants, ['web-only']);
  assert.deepEqual([...toolGroups(graphSettings().variants)], ['web']);
});

test('a two-variant list is applied in order', () => {
  withTestVariants(() => {
    const dropThenMark = applyVariants(['test-drop-edges', 'test-mark']);
    assert.equal(dropThenMark.edges.length, 0);
    assert.equal(dropThenMark.lifeEvents[0].name, 'edges seen: 0');

    const markThenDrop = applyVariants(['test-mark', 'test-drop-edges']);
    assert.equal(markThenDrop.lifeEvents[0].name, `edges seen: ${EDGES.length}`);

    assert.deepEqual(
      readGraphSettings({ GRAPH_VARIANT: ' test-drop-edges , test-mark ' }).variants,
      ['test-drop-edges', 'test-mark'],
    );
  });
});

test('applying variants leaves graph-data.ts objects unchanged', () => {
  withTestVariants(() => {
    const before = structuredClone({ NODES, EDGES, LIFE_EVENTS });
    const source = sourceGraph();
    applyVariants(['test-drop-edges', 'test-mark'], source);
    assert.deepEqual({ NODES, EDGES, LIFE_EVENTS }, before);
    assert.deepEqual(source.edges, EDGES, 'the graph passed in is not changed either');
    assert.deepEqual(applyVariants(['baseline']).edges, EDGES);
  });
});

test('tool set is the union of the listed variants', () => {
  assert.deepEqual([...toolGroups(['baseline'])], ['graph']);
  assert.deepEqual([...toolGroups(['baseline', 'web-only'])].sort(), ['graph', 'web']);
});

test('an unknown variant stops startup, naming it and the valid names', () => {
  assert.throws(
    () => readGraphSettings({ GRAPH_VARIANT: 'basline' }),
    (err: Error) =>
      err.message.includes('"basline"') &&
      err.message.includes('baseline') &&
      err.message.includes('web-only'),
  );
});

test('an unknown name in a list stops startup, naming it', () => {
  assert.throws(
    () => readGraphSettings({ GRAPH_VARIANT: 'baseline,nope' }),
    (err: Error) => err.message.includes('"nope"') && !err.message.includes('"baseline"'),
  );
});

test('blocking flag accepts true and false only', () => {
  assert.equal(readGraphSettings({ GRAPH_BLOCK_STEP_BY_STEP: 'true' }).blockStepByStep, true);
  assert.equal(readGraphSettings({ GRAPH_BLOCK_STEP_BY_STEP: 'false' }).blockStepByStep, false);
  assert.throws(
    () => readGraphSettings({ GRAPH_BLOCK_STEP_BY_STEP: 'yes' }),
    (err: Error) => err.message.includes('"yes"') && err.message.includes('true, false'),
  );
});
