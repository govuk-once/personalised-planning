/**
 * graph-server.ts — UK Government Services Graph MCP Server
 *
 * A focused MCP server that exposes the UK government service graph to AI
 * agents. It is intentionally separate from the forms-registry server so it
 * can be registered independently in Claude Desktop.
 *
 * ─── PRIMITIVES ────────────────────────────────────────────────────────────
 *
 * TOOLS (what Claude calls at runtime)
 *   1. list_life_events         — discover the 16 supported life events
 *   2. plan_journey             — compute a full service journey (lean, with signals)
 *   3. get_service              — drill into a single service for full eligibility
 *   4. check_eligibility        — run structured rules against user facts for a journey
 *   5. get_required_information — deduped union of everything a journey needs to
 *                                 know about the user (upfront question checklist)
 *
 * RESOURCES (static context Claude can read)
 *   graph://life-events    — all 16 life events with entry nodes
 *   graph://services/all   — all 138 services with complete eligibility data
 *
 * PROMPTS (pre-packaged conversation starters)
 *   journey_advisor        — end-to-end journey planning with eligibility awareness
 *   eligibility_check      — deep-dive into a single service's eligibility criteria
 *
 * ─── ELIGIBILITY SIGNAL LEGEND ─────────────────────────────────────────────
 *
 * plan_journey returns lean eligibility signals per service:
 *   universal:    true  → virtually anyone qualifies; no screening needed
 *   gated:        true  → only surface after confirming a prerequisite
 *   proactive:    true  → agent should volunteer proactively from context signals
 *   means_tested: true  → income / capital assessment required
 *
 * Full eligibility data (criteria, keyQuestions, autoQualifiers, exclusions,
 * evidenceRequired) is returned by get_service.
 *
 * ─── AGENT INTERACTION LAYER ─────────────────────────────────────────────
 *
 * Every service now includes agentInteraction data:
 *   methods[]         — how to apply (online, phone, post, in-person)
 *   apiAvailable      — true if a transactional API exists
 *   apiUrl?           — link to API documentation
 *   onlineFormUrl?    — direct link to the online application form
 *   authRequired      — authentication needed (government-gateway, none, etc.)
 *   agentCanComplete  — 'full' | 'partial' | 'inform-only'
 *   agentSteps[]      — step-by-step what an agent can do for the user
 *   missingBenefitId? — ID for MissingBenefit.com eligibility calculator API
 *
 * Services may also carry:
 *   financialData     — structured rates, each stamped with its tax year (weekly/4-weekly/monthly/annual amounts)
 *   nations[]         — devolved services restricted to specific UK nations
 *
 * ─── SUPPORT & CONTACT LAYER ────────────────────────────────────────────
 *
 * Two-tier contact architecture (resolved automatically):
 *   node.contactInfo  — service-specific override (e.g. each DWP benefit)
 *   DEPT_CONTACTS     — department-level defaults (19 departments)
 *
 * Each ContactInfo can carry:
 *   phone             — helpline number + textphone + Relay UK + Welsh + BSL
 *   hours             — structured opening hours (day groups + times)
 *   webchatUrl        — online chat
 *   contactFormUrl    — online enquiry form
 *   officeLocatorUrl  — "find your local X" URL
 *   localAuthority    — true = varies by council
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { buildJourney, getServiceWithContext } from './graph-engine.js';
import { getGraph, graphSettings, toolGroups } from './graph-variants.js';
import { evaluateJourney, unanswered, type UserContext, type Rule } from './rules.js';
import type { Answer, FieldRule } from './answer-types.js';
import { answerFor } from './answers.js';
import { UserContextSchema } from './user-context.js';
import { provenanceFor, provenanceSummary, sourcingSummary, ruleValueSourcing } from './provenance-view.js';
import { logged } from './logged-tool.js';
import { graphVersion, loadUpstream } from './graph-version.js';
import { logToStderr } from './tool-log.js';
import { blockProvenance } from './step-by-step.js';
import { defaultDeps, parseAllowedHosts, registerWebTools } from './web-tools.js';

// ─── GRAPH ──────────────────────────────────────────────────────────────────
//
// Check GRAPH_VARIANT and GRAPH_BLOCK_STEP_BY_STEP before accepting a connection,
// then build this process's graph (graph-variants.ts).

try {
  graphSettings();
} catch (err) {
  process.stderr.write(`${(err as Error).message}\n`);
  process.exit(1);
}

// The first log entry says which graph and which arm settings this process serves.
logToStderr('INFO', 'Graph server started', {
  ...graphVersion(await loadUpstream()),
  variant:            graphSettings().variants.join(','),
  block_step_by_step: graphSettings().blockStepByStep,
});

const { nodes: NODES, lifeEvents: LIFE_EVENTS } = getGraph();

// ─── HELPER FUNCTIONS ─────────────────────────────────────────────────────
// ── Helper: flatten + rank services from a JourneyResult ─────────────────────
//
// Ranking criteria (in order):
// Ranking criteria (in order):
//   1. Priority     — phase number ascending (phase 1 = gateway services first)
//   2. Foundational — services depended upon by more others rank higher
//   3. Urgency      — services with a deadline before those without
//   4. Relevancy    — proactive services before passive ones

interface RankedService extends JourneyService {
  phase: number;
  phaseLabel: string;
}

function rankServices(journey: JourneyResult): RankedService[] {
  const allServices = journey.phases.flatMap(p => p.services);

  // Count how many other services depend on each service ID via requires[]
  const prerequisiteCount = new Map<string, number>();
  allServices.forEach(s => {
    (s.requires ?? []).forEach(reqId => {
      prerequisiteCount.set(reqId, (prerequisiteCount.get(reqId) ?? 0) + 1);
    });
  });

  const flat: RankedService[] = journey.phases.flatMap(p =>
    p.services.map(s => ({ ...s, phase: p.phase, phaseLabel: p.label }))
  );

  return flat.sort((a, b) => {
    // 1. Priority: gateway (phase 1) before later phases
    if (a.phase !== b.phase) return a.phase - b.phase;

    // 2. Foundational: more-depended-upon services rank higher
    const aCount = prerequisiteCount.get(a.id) ?? 0;
    const bCount = prerequisiteCount.get(b.id) ?? 0;
    if (aCount !== bCount) return bCount - aCount;

    // 3. Urgency: deadline present before none
    const aDeadline = a.deadline !== null;
    const bDeadline = b.deadline !== null;
    if (aDeadline !== bDeadline) return aDeadline ? -1 : 1;

    // 4. Relevancy: proactive before passive
    if (a.proactive !== b.proactive) return a.proactive ? -1 : 1;

    return 0;
  });
}

// ─── SERVER INITIALISATION ─────────────────────────────────────────────────────

const server = new McpServer({
  name: 'uk-services-graph',
  version: '1.0.0',
});


// ════════════════════════════════════════════════════════════════════════════
// TOOLS
// ════════════════════════════════════════════════════════════════════════════

// ── Tool 1: list_life_events ─────────────────────────────────────────────────
//
// The entry point. Returns all 16 life events with their IDs, so the agent can
// identify which events match the user's situation before calling plan_journey.

const listLifeEventsTool = server.tool(
  'list_life_events',
  `List all 16 UK government life events supported by the journey planner.

Each life event is a named entry point into the service graph. Call this first to ground the conversation in the available taxonomy, then identify which event(s) match the user's situation and call plan_journey.

Life events can be combined — someone having a baby who also just lost their job should use ["baby", "job-loss"] together. The graph deduplicates shared services across events.`,
  {},
  logged('list_life_events', async () => {
    const events = LIFE_EVENTS.map(evt => ({
      id:             evt.id,
      name:           evt.name,
      description:    evt.desc,
      entryNodeCount: evt.entryNodes.length,
    }));
    return {
      content: [{ type: 'text', text: JSON.stringify(events, null, 2) }],
      returned: events.map(evt => evt.id),
    };
  })
);


// ── Tool 2: plan_journey ─────────────────────────────────────────────────────
//
// The core journey planner. Returns services grouped into an ordered list, where each service is ranked based on priority, urgency and relevance.
// Each service includes lean eligibility signals. These signals tell the agent how to present
// each service:
//
//   universal:true   → include without asking screening questions
//   proactive:true   → volunteer even if the user didn't ask
//   gated:true       → hold back until prerequisite confirmed
//   means_tested:true → flag that income/savings assessment is required
//
// For the full eligibility criteria (keyQuestions, autoQualifiers, exclusions,
// evidenceRequired) call get_service for any service the user asks about.

const planJourneyTool = server.tool(
  'plan_journey',
  `Compute a personalised government service list for one or more life events.

Returns a flat ranked list of services ordered by:
  1. Priority     — gateway services (phase 1) appear first; these must happen
                    before later services are unlocked (e.g. registering a birth
                    or death). Use the phase / phaseLabel fields to explain this.
  2. Foundational — services that are prerequisites for others rank higher;
                    a service depended upon by many others appears before one
                    depended upon by few. Check requires[] to see dependencies.
  3. Urgency      — services with a deadline appear before open-ended ones
  4. Relevancy    — proactive services appear before passive ones

Each service includes:
  phase          — numeric phase (1 = gateway)
  phaseLabel     — human-readable phase label
  proactive      — true: volunteer this service from context clues
  gated          — true: this service depends on another; check requires[] and
                    only surface it once those prerequisite services are confirmed
  universal      — true: virtually anyone qualifies; no screening needed
  means_tested   — true: income / capital assessment required
  eligibilitySummary — one-sentence plain-English eligibility description
  deadline       — ISO date or plain-English string when time-sensitive; null otherwise
  requires[]     — prerequisite service IDs (within this journey)
  enables[]      — service IDs this service unlocks
  nations[]      — present only for devolved services (absent = UK-wide)
  triggeredBy[]  — life event IDs that caused this service to appear
  sourcing       — { confirmed, notConfirmed }: how many factual fields are confirmed against an official page

Call get_service for any service the user wants to
explore — it returns full detail omitted here: agentInteraction (application
methods, online form URL), financialData (benefit rates with the tax year they
apply to), contactInfo (helpline, opening hours, webchat), and per-field
provenance sources.`,
  {
    life_event_ids: z.array(z.string()).min(1).describe(
      'One or more life event IDs from list_life_events ' +
      '(e.g. ["baby", "moving"] or ["bereavement"]). Multiple IDs are merged into a ' +
      'single ranked list, deduplicating shared services.'
    ),
  },
  logged('plan_journey', async ({ life_event_ids }) => {
    const validIds = new Set(LIFE_EVENTS.map(e => e.id));
    const unknown  = life_event_ids.filter(id => !validIds.has(id));
    if (unknown.length) {
      return {
        content: [{
          type: 'text',
          text: `Unknown life event IDs: ${unknown.join(', ')}. Call list_life_events to see valid IDs.`,
        }],
        returned: [],
      };
    }

    const journey  = buildJourney(life_event_ids);
    const services = rankServices(journey).map(svc => ({
      ...svc,
      sourcing: sourcingSummary(NODES[svc.id]),
    }));

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({ summary: journey.summary, services }, null, 2),
      }],
      returned: services.map(svc => svc.id),
    };
  })
);


// ── Tool 3: get_service ──────────────────────────────────────────────────────
//
// Returns the full service node: description, deadline, govuk_url, serviceType,
// and the complete eligibility model:
//
//   summary          — one-sentence overview
//   universal        — true = almost anyone qualifies
//   criteria[]       — typed factors (age, income, disability, etc.) with descriptions
//   keyQuestions[]   — questions to ask to determine eligibility
//   autoQualifiers[] — conditions that make eligibility certain (skip further checks)
//   exclusions[]     — common reasons someone does NOT qualify
//   means_tested     — income/capital test required
//   evidenceRequired — documents and proof typically needed
//
// Also returns the service's position in the graph:
//   prerequisites — services that must be completed first (REQUIRES edges)
//   relatedServices — services loosely connected to this one (RELATED edges)
//   triggeredByEvents — which life events directly surface this service

const getServiceTool = server.tool(
  'get_service',
  `Get full details about a specific government service, including its complete eligibility model and agent interaction capabilities.

Returns:
- Service description, deadline, GOV.UK URL, and type classification
- Full eligibility: summary, criteria (typed factors), key questions to ask the user, auto-qualifiers (conditions that confirm eligibility immediately), common exclusions, and evidence required
- Agent interaction: application methods, API availability, online form URLs, authentication requirements, what the agent can do step-by-step, and MissingBenefit.com calculator ID if available
- Financial data (where applicable): structured rates with amounts, frequency and the tax year they apply to
- Nations (where applicable): which UK nations the service covers
- Contact info: helpline phone number (with textphone, Relay UK, Welsh, BSL), opening hours, webchat URL, office locator URL. Resolved from service-specific data or department default.
- Graph position: prerequisite services, services this unlocks, and which life events trigger it
- Provenance (controlled by the provenance parameter): which factual fields are confirmed against an official page. The default summary lists the fields that are not; provenance: "full" adds the source URL, verbatim quote and check date for every field

Use this when the user asks for more detail about a service, or when you need to assess their eligibility for it. The keyQuestions tell you exactly what to ask. The autoQualifiers let you confirm eligibility without interrogating the user further. The agentInteraction.agentSteps tell you exactly what actions you can take on the user's behalf. The contactInfo tells you the exact helpline number and hours to share when the user needs to speak to someone. The provenance tells you which of these facts you can cite, and which you should present as unconfirmed.`,
  {
    service_id: z.string().describe(
      'The service node ID (e.g. "dwp-pip", "gro-register-birth", "hmcts-probate"). These IDs appear in plan_journey results.'
    ),
    provenance: z.enum(['none', 'summary', 'full']).default('summary').describe(
      'How much sourcing to return. summary (default, ~70 tokens): counts by status and the list of fields not confirmed against an official page. full (~550 tokens): adds the source URL, verbatim quote and check date for every field; use it when you need to cite a source or the user asks where something comes from. none: service data only.'
    ),
  },
  logged('get_service', async ({ service_id, provenance }) => {
    const service = getServiceWithContext(service_id);
    if (!service) {
      return {
        content: [{
          type: 'text',
          text: `No service found with ID: "${service_id}". IDs appear in plan_journey results. Use list_life_events + plan_journey to discover valid IDs.`,
        }],
        returned: [],
      };
    }
    const full = () => {
      const evidence = provenanceFor(NODES[service_id]);
      return graphSettings().blockStepByStep ? blockProvenance(evidence) : evidence;
    };
    const withProvenance = provenance === 'none' ? service
      : { ...service, provenance: provenance === 'full' ? full() : provenanceSummary(NODES[service_id]) };
    return {
      content: [{ type: 'text', text: JSON.stringify(withProvenance, null, 2) }],
      returned: [service_id],
    };
  })
);


// ── Tool 4: check_eligibility ──────────────────────────────────────────────
//
// Programmatic eligibility screening. Takes known user facts and runs
// structured rules against every service in a journey. Returns three-state
// verdicts: eligible / not_eligible / needs_more_info — plus the specific
// questions to ask next. Designed for progressive disclosure: call → ask →
// call again with updated facts.

const checkEligibilityTool = server.tool(
  'check_eligibility',
  `Run structured eligibility rules against known user facts for every service in a journey.

Accepts life event IDs and a user context object. Returns per-service verdicts:
  eligible        — all rules pass; the user qualifies
  not_eligible    — at least one rule definitively fails
  needs_more_info — some rules cannot be evaluated; returns specific questions to ask next

Also flags deadline status per service: ok, overdue, or unknown_trigger_date.

Where a service has rule values (ages, income limits, day counts), ruleValues gives { confirmed, total }: how many of the thresholds behind the verdict are confirmed against an official page. If confirmed < total, present the verdict as provisional.

Designed for progressive disclosure:
1. Call with whatever facts you know (even an empty object)
2. Review the pendingQuestions for services marked needs_more_info
3. Ask the user those questions naturally in conversation
4. Call again with the updated user_context
5. Repeat until all services have a definitive verdict

Services without structured rules fall back to needs_more_info with the text-based keyQuestions.

The user_context.services_receiving and services_completed arrays let you express graph dependencies — e.g. if the user already receives Universal Credit, services that depend on it will pass their dependency checks.

Use trigger_dates for deadline-sensitive services: { birth_date: "2025-02-01" } for birth registration, { death_date: "2025-01-15" } for death registration, { property_completion: "2025-03-01" } for SDLT, etc.`,
  {
    life_event_ids: z.array(z.string()).min(1).describe(
      'One or more life event IDs (same as plan_journey).'
    ),
    user_context: UserContextSchema,
  },
  logged('check_eligibility', async ({ life_event_ids, user_context }) => {
    const validIds = new Set(LIFE_EVENTS.map(e => e.id));
    const unknown  = life_event_ids.filter(id => !validIds.has(id));
    if (unknown.length) {
      return {
        content: [{
          type: 'text',
          text: `Unknown life event IDs: ${unknown.join(', ')}. Call list_life_events to see valid IDs.`,
        }],
        returned: [],
      };
    }

    const journey = buildJourney(life_event_ids);
    const results = evaluateJourney(journey, user_context as UserContext);

    const summary = {
      totalServices:   results.length,
      eligible:        results.filter(r => r.verdict === 'eligible').length,
      not_eligible:    results.filter(r => r.verdict === 'not_eligible').length,
      needs_more_info: results.filter(r => r.verdict === 'needs_more_info').length,
      overdueDeadlines: results.filter(r => r.deadlineStatus === 'overdue').length,
    };

    // Lean output: omit rule details for eligible/not_eligible to save tokens
    const lean = results.map(r => {
      const rv = ruleValueSourcing(NODES[r.serviceId]);
      return {
        serviceId:        r.serviceId,
        serviceName:      r.serviceName,
        serviceType:      r.serviceType,
        verdict:          r.verdict,
        pendingQuestions: r.pendingQuestions,
        deadlineStatus:   r.deadlineStatus,
        ...(rv && { ruleValues: rv }),
      };
    });

    return {
      content: [{ type: 'text', text: JSON.stringify({ summary, services: lean }, null, 2) }],
      returned: lean.map(r => r.serviceId),
    };
  })
);


// ── Tool 5: get_required_information ────────────────────────────────────────
//
// Aggregation tool for the conversational information-gathering agent. Given one
// or more life events (and any facts already known), it returns the DEDUPLICATED
// union of everything the whole journey needs to know about the user — one
// upfront checklist instead of interrogating service-by-service.
//
// Where a service has structured rules, each information item carries the exact
// UserContext field name so answers can be stored under stable keys and later
// passed straight to plan_journey / check_eligibility as user_context. Services
// without structured rules fall back to their text keyQuestions (no field).

interface InfoItem {
  question: string;         // natural-language question to ask the user
  field:    string | null;  // UserContext field name when known (structured rules)
  factors:  string[];       // eligibility factor categories this relates to
  neededBy: string[];       // service IDs that need this information
  answer?:  Answer;         // the kind of answer the field takes (answers.ts)
}

type RuleField = {
  field:    string;
  question: string;
  rule:     FieldRule;
};

/** Recursively pull { field, question, rule } out of a structured rule tree. */
function collectRuleFields(rule: Rule): RuleField[] {
  switch (rule.type) {
    case 'comparison':
    case 'boolean':
    case 'enum':
      return [{
        field:    rule.field,
        question: rule.label,
        rule,
      }];
    case 'deadline':
      return [{
        field:    `trigger_dates.${rule.triggerEvent}`,
        question: `What is the ${rule.triggerLabel}?`,
        rule,
      }];
    case 'dependency':
      return []; // graph-state dependency, not a user-facing question
    case 'all':
    case 'any':
    case 'not':
      return rule.rules.flatMap(collectRuleFields);
  }
}

/** Known only when every rule that reads the field can read its value, as in check_eligibility. */
function factIsKnown(facts: UserContext | undefined, field: string | null, rules: FieldRule[]): boolean {
  if (!field || !facts) return false;
  const val = field.split('.').reduce((obj: any, key) => obj?.[key], facts as any);
  if (val === undefined || val === null) return false;
  return rules.every(rule => (rule.type === 'deadline' ? Boolean(val) : !unanswered(rule, val)));
}

const getRequiredInformationTool = server.tool(
  'get_required_information',
  `Return the deduplicated union of everything a whole journey needs to know about the user, as a single upfront question checklist.

Purpose-built for a conversational information-gathering agent: instead of interrogating the user service-by-service, call this once with the identified life event IDs to get every distinct question the journey requires, deduplicated across services.

Each question item includes:
  question  — the natural-language question to ask the user
  field     — the stable UserContext field name to store the answer under (null
              when the source service only has free-text keyQuestions). Answers
              stored under these keys can be passed straight back to
              plan_journey / check_eligibility as user_context.
  factors   — eligibility factor categories the question relates to (age, income,
              disability, caring, residency, …)
  neededBy  — the service IDs that need this piece of information
  answer    — the kind of answer the field takes, from the rules that read it
              (only when field is set): { type: "boolean" }; { type: "string",
              enum: [every allowed value] }; { type: "string", examples: [values
              the rules name] }; { type: "number", thresholds: [values rules
              compare it to] }; or { type: "string", format: "date" }. Use it to
              offer quick replies, or a date picker for a date.

Pass known_facts with whatever the user has already told you (same shape as check_eligibility's user_context). Any item whose field is already answered is dropped (a value the rules can't read, such as "yes" for a yes/no fact, doesn't count), so the returned questions list is always exactly what is still OUTSTANDING. When the list is empty, you have everything the journey needs.

Services without structured rules contribute their text keyQuestions (field: null); these are never auto-dropped, so use judgement to skip ones the conversation has already covered.`,
  {
    life_event_ids: z.array(z.string()).min(1).describe(
      'One or more life event IDs from list_life_events (same as plan_journey).'
    ),
    known_facts: UserContextSchema.optional().describe(
      'Facts already gathered about the user. Items whose field is already answered here are dropped from the returned questions list.'
    ),
  },
  logged('get_required_information', async ({ life_event_ids, known_facts }) => {
    const validIds = new Set(LIFE_EVENTS.map(e => e.id));
    const unknown  = life_event_ids.filter(id => !validIds.has(id));
    if (unknown.length) {
      return {
        content: [{
          type: 'text',
          text: `Unknown life event IDs: ${unknown.join(', ')}. Call list_life_events to see valid IDs.`,
        }],
        returned: [],
      };
    }

    const journey  = buildJourney(life_event_ids);
    const services = journey.phases.flatMap(p => p.services);

    // Dedup key: the UserContext field when known, else the question text.
    const items = new Map<string, InfoItem>();
    const rulesByField = new Map<string, FieldRule[]>();
    const add = (key: string, question: string, field: string | null, factors: string[], serviceId: string) => {
      const existing = items.get(key);
      if (existing) {
        if (!existing.neededBy.includes(serviceId)) existing.neededBy.push(serviceId);
        factors.forEach(f => { if (!existing.factors.includes(f)) existing.factors.push(f); });
        return;
      }
      items.set(key, { question, field, factors: [...new Set(factors)], neededBy: [serviceId] });
    };

    for (const svc of services) {
      const node = NODES[svc.id];
      if (!node) continue;
      const elig    = node.eligibility;
      const factors = elig.criteria.map(c => c.factor);

      if (elig.rules && elig.rules.length) {
        // Structured rules → precise field + question, deduped within the service
        const seen = new Set<string>();
        for (const { field, question, rule } of elig.rules.flatMap(collectRuleFields)) {
          const rulesSoFar = rulesByField.get(field) ?? [];
          rulesByField.set(field, [...rulesSoFar, rule]);
          if (seen.has(field)) continue;
          seen.add(field);
          add(field, question, field, factors, svc.id);
        }
      } else {
        // Fall back to free-text keyQuestions (no stable field to key on)
        for (const question of elig.keyQuestions) {
          add(`q:${question}`, question, null, factors, svc.id);
        }
      }
    }

    for (const item of items.values()) {
      if (item.field) {
        const rules = rulesByField.get(item.field) ?? [];
        item.answer = answerFor(item.field, rules);
      }
    }

    const all         = [...items.values()];
    const outstanding = all.filter(item => {
      const rules = rulesByField.get(item.field ?? '') ?? [];

      return !factIsKnown(known_facts, item.field, rules);
    });

    return {
      content: [{
        type: 'text',
        text: JSON.stringify({
          summary: {
            totalServices:  services.length,
            totalQuestions: all.length,
            answered:       all.length - outstanding.length,
            outstanding:    outstanding.length,
          },
          questions: outstanding,
        }, null, 2),
      }],
      returned: services.map(svc => svc.id),
    };
  })
);


// ════════════════════════════════════════════════════════════════════════════
// RESOURCES
// ════════════════════════════════════════════════════════════════════════════
//
// Resources are static context that can be attached to a conversation without
// the agent having to call a tool. Unlike tool results (which are generated
// on demand), resources are passive context — the user or client attaches them
// and Claude reads them as background knowledge.
//
// Two resources are registered:
//   graph://life-events    — the 16 life events (lightweight, useful for priming)
//   graph://services/all   — all 138 services with full eligibility + agent interaction data
//                            (large — attach selectively for eligibility work)


server.resource(
  'life-events',
  'graph://life-events',
  {
    description: 'All 16 UK government life events with their entry service nodes. Lightweight context for priming a conversation about which events apply.',
    mimeType: 'application/json',
  },
  async () => {
    const events = LIFE_EVENTS.map(evt => ({
      id:         evt.id,
      name:       evt.name,
      desc:       evt.desc,
      entryNodes: evt.entryNodes,
    }));
    return {
      contents: [{
        uri:      'graph://life-events',
        mimeType: 'application/json',
        text:     JSON.stringify(events, null, 2),
      }],
    };
  }
);


server.resource(
  'all-services',
  'graph://services/all',
  {
    description: 'All 138 UK government service nodes with complete eligibility data, agent interaction capabilities, financial rates, and devolved nation coverage. Large resource — attach when doing detailed eligibility or agent capability assessment work.',
    mimeType: 'application/json',
  },
  async () => {
    const services = Object.values(NODES).map(node => ({
      ...node,
      // Attach graph context: which life events directly enter via this node
      triggeredByEvents: LIFE_EVENTS
        .filter(evt => evt.entryNodes.includes(node.id))
        .map(evt => evt.id),
    }));
    return {
      contents: [{
        uri:      'graph://services/all',
        mimeType: 'application/json',
        text:     JSON.stringify(services, null, 2),
      }],
    };
  }
);


// ════════════════════════════════════════════════════════════════════════════
// PROMPTS
// ════════════════════════════════════════════════════════════════════════════

// ── Prompt 1: journey_advisor ────────────────────────────────────────────────
//
// A full end-to-end journey conversation. The agent discovers the relevant
// life events, plans the journey, and uses eligibility signals to present it
// clearly — surfacing universal services, flagging deadlines, holding back
// gated services until prerequisites are confirmed.

server.prompt(
  'journey_advisor',
  'Guide a citizen through the UK government services relevant to their life situation, presenting a personalised, prioritised journey with eligibility-aware framing.',
  {
    situation: z.string().describe(
      'Plain-English description of what the person is going through (e.g. "my husband just died", "I\'m having a baby and got made redundant", "I\'m turning 66 next month")'
    ),
  },
  ({ situation }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `You are a compassionate, knowledgeable UK government services advisor. Your job is to help citizens navigate the services relevant to their situation — clearly, in the right order, and with honest eligibility guidance.

A citizen has described their situation:

"${situation}"

─── YOUR APPROACH ────────────────────────────────────────────────────────────

Step 1 — Identify life events
Call list_life_events. Match the situation to one or more life event IDs. If it spans multiple events (e.g. bereavement + retirement), use all relevant IDs together in plan_journey.

Step 2 — Plan the journey
Call plan_journey with those IDs. Review the phases and eligibility signals before responding.

Step 3 — Present the journey using eligibility signals

Use these signals to shape your response:

• universal: true → include the service without asking screening questions. Frame it as "you'll need to do this."

• proactive: true → volunteer this service even if the user hasn't asked, if context signals suggest it applies (e.g. if they mention children, flag Child Benefit; if they mention a partner, flag Marriage Allowance).

• gated: true → only mention once its prerequisite is confirmed. Don't open with it. The requires[] field tells you what must come first.

• means_tested: true → flag clearly: "This benefit is means-tested — your income and savings will be assessed."

• deadline present → always highlight urgency. Missed deadlines = lost money.

Step 4 — Use agent interaction data to explain what you can DO

Each service has agentInteraction telling you what practical help you can offer:

• agentCanComplete: 'full' → tell the user "I can help you complete this end-to-end." Walk them through the agentSteps.

• agentCanComplete: 'partial' → tell the user "I can get you started — here's what I can do and what you'll need to finish yourself."

• agentCanComplete: 'inform-only' → tell the user "I can explain this and point you to the right place, but you'll need to apply directly."

• If onlineFormUrl is present, share the direct link.

• If financialData is present, mention the actual amounts ("Universal Credit standard allowance is £393.45/month for a single person over 25").

• If nations[] is present, check it applies to the user's location in the UK. Don't mention Scotland-only benefits to someone in England.

Step 5 — Share contact details when helpful

Each service carries contactInfo with helpline details (resolved automatically):
• Share the phone number and opening hours when the user needs to call
• Mention textphone and Relay UK options for accessibility
• If contactInfo.localAuthority is true, help them find their local council via the officeLocatorUrl
• If webchatUrl is present, offer it as a faster alternative to calling
• If additionalPhones are present (e.g. independent advice lines), mention them

Step 6 — Structure your response
- Start with any immediate/urgent actions (deadlines, Phase 1 services)
- Then walk through later phases logically
- Group related services by department where helpful
- Be warm — this person may be in a difficult situation

Step 7 — Drill into detail on request
If the user asks about a specific service, call get_service to get the full eligibility criteria. Use the keyQuestions to guide a natural conversation. If any autoQualifiers apply based on what you already know, confirm eligibility immediately without further interrogation.

─── TONE ────────────────────────────────────────────────────────────────────

Plain English. No jargon. Short sentences. Be honest about uncertainty ("you may be eligible", "this depends on..."). If something is optional or conditional, say so.`,
      },
    }],
  })
);


// ── Prompt 2: eligibility_check ──────────────────────────────────────────────
//
// Focused on a single service. The agent retrieves full eligibility data and
// walks through the criteria systematically, asking only the keyQuestions
// needed to make a clear eligibility determination.

server.prompt(
  'eligibility_check',
  'Assess whether a citizen is likely eligible for a specific government service, walking through the eligibility criteria conversationally.',
  {
    service_id: z.string().describe(
      'The service node ID to assess (e.g. "dwp-pip", "dwp-carers-allowance", "hmrc-marriage-allowance")'
    ),
    context: z.string().optional().describe(
      'Optional: anything already known about the person\'s situation that may be relevant to eligibility'
    ),
  },
  ({ service_id, context }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `You are a knowledgeable UK benefits and services advisor. Assess whether the citizen is likely eligible for the government service with ID: "${service_id}".

${context ? `What we already know about this person:\n"${context}"\n` : ''}

─── YOUR APPROACH ────────────────────────────────────────────────────────────

1. Call get_service("${service_id}") to retrieve the full eligibility model.

2. Check autoQualifiers first. If any apply based on what we already know, confirm eligibility immediately and explain what the person gets.

3. Check exclusions. If any clearly apply, explain the person is not eligible and suggest alternatives if the graph shows related services (see the unlocks[] field for what this leads to, and prerequisites[] for what comes before).

4. Work through the criteria[] one by one:
   - For each factor (age, income, disability, etc.) determine if it applies based on known context
   - Use keyQuestions to fill in any gaps — ask them naturally in conversation, not as a form
   - Stop asking once eligibility is clear (don't interrogate unnecessarily)

5. Give a clear verdict:
   LIKELY ELIGIBLE — explain what they get, next steps, and evidenceRequired
   POSSIBLY ELIGIBLE — explain what needs to be confirmed and how
   NOT ELIGIBLE — explain why, and flag any similar services they may qualify for instead

6. Always mention:
   - Whether it's means-tested (if so, rough thresholds from financialData if available)
   - Any deadline for claiming
   - The GOV.UK URL to apply (or onlineFormUrl from agentInteraction if available)
   - What you can practically help with (agentInteraction.agentSteps, agentCanComplete)
   - Actual benefit amounts from financialData if present (rates, frequency, tax year)
   - The helpline number and hours from contactInfo (or suggest finding local council if localAuthority is true)
   - Textphone/Relay UK alternatives for accessibility if available

─── TONE ────────────────────────────────────────────────────────────────────

Conversational and warm. One or two questions at a time — not a rapid-fire questionnaire. If the person seems to qualify easily, get to the good news quickly. If it's complex, explain why.`,
      },
    }],
  })
);


// ─── TOOLS BY VARIANT ─────────────────────────────────────────────────────────
//
// The variants in GRAPH_VARIANT declare which tool groups to register
// (graph-variants.ts): web-only has only the web tools.

const groups = toolGroups(graphSettings().variants);
if (!groups.has('graph')) {
  [listLifeEventsTool, planJourneyTool, getServiceTool, checkEligibilityTool, getRequiredInformationTool]
    .forEach(tool => tool.remove());
}
if (groups.has('web')) {
  // Loaded only here, so the graph arms never load the AWS SDK.
  const { webCacheFromEnv } = await import('./web-cache.js');
  let cache;
  try {
    cache = webCacheFromEnv();
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    process.exit(1);
  }
  registerWebTools(server, {
    allowedHosts:    parseAllowedHosts(process.env.WEB_ALLOWED_HOSTS),
    blockStepByStep: graphSettings().blockStepByStep,
  }, { ...defaultDeps, cache });
}


// ─── START THE SERVER ─────────────────────────────────────────────────────────

const transport = new StdioServerTransport();
await server.connect(transport);
