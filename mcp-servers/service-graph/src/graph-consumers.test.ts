// Every graph consumer reads the selected variant (spec: graph-variants, "Every graph
// consumer uses the selected variant"). A test variant replaces one service's
// eligibility, and both journey building and eligibility evaluation must show it.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildJourney, getServiceWithContext } from './graph-engine.js';
import { evaluateJourney } from './rules.js';
import { VARIANTS, resetGraphForTests, type Graph } from './graph-variants.js';

const SERVICE = 'dvsa-driving-test';
const SUMMARY = 'Test variant: only people aged 99 or over.';

VARIANTS['test-eligibility'] = {
  description: 'test: replace the driving test eligibility with an age rule',
  apply: (g: Graph) => {
    const eligibility = g.nodes[SERVICE].eligibility;
    eligibility.summary = SUMMARY;
    eligibility.rules = [
      { type: 'comparison', field: 'age', operator: '>=', value: 99, label: 'Aged 99 or over' },
    ];
    return g;
  },
};

function useVariant(name: string | undefined): void {
  if (name === undefined) delete process.env.GRAPH_VARIANT;
  else process.env.GRAPH_VARIANT = name;
  resetGraphForTests();
}

function drivingTest(variant: string | undefined) {
  useVariant(variant);
  const journey = buildJourney(['driving']);
  const service = journey.phases.flatMap(p => p.services).find(s => s.id === SERVICE);
  const verdict = evaluateJourney(journey, { age: 30 }).find(r => r.serviceId === SERVICE);
  return { service, verdict, detail: getServiceWithContext(SERVICE) };
}

afterEach(() => useVariant(undefined));

test('plan_journey reflects the variant', () => {
  assert.notEqual(drivingTest(undefined).service?.eligibilitySummary, SUMMARY);
  assert.equal(drivingTest('test-eligibility').service?.eligibilitySummary, SUMMARY);
});

test('check_eligibility reflects the variant', () => {
  assert.notEqual(drivingTest(undefined).verdict?.verdict, 'not_eligible');
  assert.equal(drivingTest('test-eligibility').verdict?.verdict, 'not_eligible');
});

test('get_service reflects the variant', () => {
  assert.equal(drivingTest('test-eligibility').detail?.eligibility.summary, SUMMARY);
});

test('baseline is unaffected after the variant has run', () => {
  drivingTest('test-eligibility');
  assert.notEqual(drivingTest('baseline').service?.eligibilitySummary, SUMMARY);
});
