# Proposal

## Why

Every service graph experiment (E1, E2, E3, E4 and later) needs the same foundation before it
can produce a trustworthy result: a way to run a changed graph or toolset as its own deployed
planner, a no-graph web baseline (R-WEB) to show whether the graph adds anything, a measured
noise floor, and a single comparison table that says whether an arm beats the current graph
(R-SG). None of this exists today. The graph server imports `graph-data.ts` directly, the
graph Lambda and gateway were set up by hand, the planner always reads one prompt, and the
evaluation harness has no notion of an arm. P0 in
`scripts/evaluation/plan-generation/docs/experiments/service_graph_experiments.md` sets out
what is needed; this change turns it into buildable work.

## What Changes

- **Graph variants.** The graph server picks a transformed copy of the graph at startup from a
  `GRAPH_VARIANT` setting (default `baseline`; unknown names stop startup). Every module that
  reads `NODES`, `EDGES` or `LIFE_EVENTS` uses the variant output, not `graph-data.ts`
  directly. A `GRAPH_BLOCK_STEP_BY_STEP` setting makes every content tool refuse step-by-step
  content for leakage-blocked runs.
- **Tool-call logging.** Every tool call records the tool, arguments, the service IDs or URLs
  returned, the variant, the blocked flag and the trace ID, so each plan can be matched to
  what the planner saw. Extends the existing `src/tool-log.ts` / `lambda-handler.ts` logging,
  which today records only the size of the answer.
- **R-WEB tools.** `search_govuk` and `fetch_govuk_page`, copied from the original POC, with
  one deliberate change: a real hostname check against `WEB_ALLOWED_HOSTS`. With
  `GRAPH_VARIANT=web-only` these are the only tools exposed. Responses are cached per run and
  every retrieval is timestamped. A generated data file lists step-by-step paths for blocked
  runs.
- **Per-arm prompts.** The planner reads its system prompt from `SYSTEM_PROMPT_PATH` (default
  `./system_prompt.md`), with arm prompts in `agent/app/prompts/<arm>.md`. Adds
  `baseline-web.md`.
- **Arm deployment.** A script builds the graph Lambda once and creates or updates one Lambda
  per arm with its settings. `agentcore.json` gains one gateway and one planner runtime per
  arm, starting with the R-WEB arm (`plannerBaselineWeb`). A documented teardown path removes
  an arm.
- **Evaluation tooling.** `metrics.harness generate` takes an `--arm` label and records it,
  plus variant, blocked flag and prompt path, in the plans file config. A new
  `metrics/compare.py` computes paired-bootstrap differences (weighted and unweighted), the
  per-measure noise floor from A/A runs, and prints a per-experiment table with columns for
  each arm, R-SG, R-WEB and an empty R-CHAT column, plus a pass or fail against R-SG.
  Baseline results are stored under `data/experiments/baselines/<eval set>/<baseline>/` with
  the planner image digest and model ID, and reused.
- **Running the baselines.** R-SG and R-WEB are each run twice on driving (car core v6.2, all
  profiles) and having a baby (v2, top 38), R-WEB both blocked and unblocked, and the noise
  floor is recorded.
- **R-CHAT access** is requested from the GOV.UK Chat team. Building R-CHAT itself is out of
  scope for this change.
- **Evaluation sets** are driving and having a baby only. Ground truth for further life events
  is out of scope, but the evaluation set is a parameter of the baseline store and
  comparison tool, so new sets can be added later without changing them.

No production behaviour changes: every new setting defaults to today's behaviour, and the
existing `planner` runtime is untouched.

## Capabilities

### New Capabilities

- `service-graph/graph-variants`: selecting a transformed graph at startup, step-by-step
  blocking across content tools, and per-call tool logging in the graph server.
- `service-graph/web-baseline-tools`: the GOV.UK search and page-fetch tools, their host
  allowlist, step-by-step blocking, per-run caching and the `web-only` tool set.
- `experiments/arm-deployment`: running an experiment arm as its own Lambda, gateway and
  planner runtime with its own prompt, and tearing it down.
- `experiments/arm-comparison`: labelling generated plans by arm, storing and reusing
  reference baselines, measuring the noise floor and judging an arm against R-SG.

### Modified Capabilities

None. There are no existing specs in `openspec/specs/`.

## Impact

- **Graph server** (`mcp-servers/service-graph/src`): new `graph-variants.ts`, `web-tools.ts`
  and a step-by-step paths data file; `graph-engine.ts`, `graph-server.ts` and `rules.ts`
  switch from `graph-data.js` to the variant output; `tool-log.ts` and `lambda-handler.ts`
  log more fields. The Lambda needs outbound HTTPS to www.gov.uk for web arms.
- **Planner** (`agent/app/planner_agent.py`): `SYSTEM_PROMPT_PATH`; new `agent/app/prompts/`.
- **Infrastructure**: `agentcore/agentcore.json` gains gateways and runtimes; new
  `scripts/experiments/deploy_arm.sh`; new per-arm Lambdas (`sg-exp-*`) and a cache store.
  Each deployed arm costs money while it exists.
- **Evaluation** (`scripts/evaluation/plan-generation/metrics`): `harness.py` changes;
  new `compare.py`; new `data/experiments/baselines/` tree.
- **People**: decisions 1 (cost ceiling, number of repeats) and 2 (Chat store ownership) in
  the experiments doc need owners; decision 3 is assumed as proposed (HTML fetch for R-WEB).
