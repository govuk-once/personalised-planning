// Step-by-step blocking in the graph tools (spec: graph-variants, "Step-by-step blocking").

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildJourney, getServiceWithContext } from './graph-engine.js';
import { VARIANTS, getGraph, resetGraphForTests, type Graph } from './graph-variants.js';
import { STEP_BY_STEP_PATHS, blockProvenance, isStepByStep, normalisePath } from './step-by-step.js';
import type { ServiceProvenance } from './provenance-view.js';

const STEP_BY_STEP = 'https://www.gov.uk/learn-to-drive-a-car';

// The current graph links to no step-by-step page, so a test variant adds two links:
// one service's own page, and another service's online form.
VARIANTS['test-step-by-step-links'] = {
  description: 'test: point the driving test at a step-by-step page, and a form at another',
  apply: (g: Graph) => {
    g.nodes['dvsa-driving-test'].govuk_url = STEP_BY_STEP;
    const provisional = g.nodes['dvla-provisional-licence'];
    provisional.agentInteraction = {
      ...provisional.agentInteraction!,
      onlineFormUrl: 'https://www.gov.uk/learn-to-drive-a-car/?step=2',
    };
    provisional.desc = `${provisional.desc} See ${STEP_BY_STEP} for every step.`;
    return g;
  },
};

function run(blocked: boolean) {
  process.env.GRAPH_VARIANT = 'test-step-by-step-links';
  process.env.GRAPH_BLOCK_STEP_BY_STEP = String(blocked);
  resetGraphForTests();
  const journey = buildJourney(['driving']);
  return {
    ids: journey.phases.flatMap(p => p.services).map(s => s.id),
    journey,
    provisional: getServiceWithContext('dvla-provisional-licence'),
    drivingTest: getServiceWithContext('dvsa-driving-test'),
  };
}

afterEach(() => {
  delete process.env.GRAPH_VARIANT;
  delete process.env.GRAPH_BLOCK_STEP_BY_STEP;
  resetGraphForTests();
});

test('paths are normalised before matching', () => {
  assert.equal(normalisePath('https://www.gov.uk/Learn-To-Drive-A-Car/?x=1#top'), '/learn-to-drive-a-car');
  assert.equal(normalisePath('https://gov.uk/learn-to-drive-a-car'), '/learn-to-drive-a-car');
  assert.equal(normalisePath('/learn-to-drive-a-car/'), '/learn-to-drive-a-car');
  assert.equal(normalisePath('https://www.nidirect.gov.uk/learn-to-drive-a-car'), null);
  assert.equal(isStepByStep(STEP_BY_STEP), true);
  assert.equal(isStepByStep('https://www.gov.uk/learn-to-drive-a-car/book-test'), false, 'only the page itself');
  assert.equal(isStepByStep('https://www.gov.uk/book-driving-test'), false);
});

test('the bundled list has the step-by-steps', () => {
  assert.ok(STEP_BY_STEP_PATHS.size >= 30, `only ${STEP_BY_STEP_PATHS.size} paths`);
  assert.ok(STEP_BY_STEP_PATHS.has('/learn-to-drive-a-car'));
});

test('blocked: a service whose page is a step-by-step is withheld, with its links', () => {
  const { ids, journey, drivingTest } = run(true);
  assert.equal(ids.includes('dvsa-driving-test'), false);
  assert.equal(drivingTest, null);
  const services = journey.phases.flatMap(p => p.services);
  assert.equal(services.some(s => s.requires.includes('dvsa-driving-test') || s.enables.includes('dvsa-driving-test')), false);
  assert.equal(JSON.stringify(journey).includes('learn-to-drive-a-car'), false);
});

test('blocked: other links to a step-by-step are removed', () => {
  const { provisional } = run(true);
  assert.equal(provisional?.agentInteraction?.onlineFormUrl, undefined);
  assert.equal(provisional?.desc.includes(STEP_BY_STEP), false);
  assert.ok(provisional?.desc.includes('(link withheld)'));
  assert.equal(JSON.stringify(provisional).includes('learn-to-drive-a-car'), false);
});

test('unblocked: results match the same variant without the setting', () => {
  const unblocked = run(false);
  assert.ok(unblocked.ids.includes('dvsa-driving-test'));
  assert.equal(unblocked.provisional?.agentInteraction?.onlineFormUrl, 'https://www.gov.uk/learn-to-drive-a-car/?step=2');

  delete process.env.GRAPH_BLOCK_STEP_BY_STEP;
  resetGraphForTests();
  assert.deepEqual(buildJourney(['driving']), unblocked.journey);
});

test('blocking never changes the source graph or another variant', () => {
  run(true);
  delete process.env.GRAPH_VARIANT;
  delete process.env.GRAPH_BLOCK_STEP_BY_STEP;
  resetGraphForTests();
  assert.ok(getGraph().nodes['dvsa-driving-test']);
});

test('provenance from a step-by-step source is withheld with its quotes', () => {
  const provenance: ServiceProvenance = {
    guide: 'g',
    summary: { confirmed: 2, inferred: 0, unverified: 0, unsourced: 0 },
    fields: {
      a: { status: 'confirmed', source: STEP_BY_STEP, quote: 'from the step-by-step' },
      b: {
        status: 'confirmed',
        source: 'https://www.gov.uk/book-driving-test',
        quote: 'kept',
        moreQuotes: [{ quote: 'dropped', url: `${STEP_BY_STEP}/` }, { quote: 'kept too', url: 'https://www.gov.uk/x' }],
      },
    },
  };
  const blocked = blockProvenance(provenance);
  assert.equal(blocked.fields.a.source, undefined);
  assert.equal(blocked.fields.a.quote, undefined);
  assert.equal(blocked.fields.a.status, 'confirmed');
  assert.match(blocked.fields.a.note ?? '', /withheld/);
  assert.equal(blocked.fields.b.quote, 'kept');
  assert.deepEqual(blocked.fields.b.moreQuotes, [{ quote: 'kept too', url: 'https://www.gov.uk/x' }]);
});
