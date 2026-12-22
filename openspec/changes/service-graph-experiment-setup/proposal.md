# Proposal

## Why

Every service graph experiment (E1 to E6) needs the same foundation before it can produce a
trustworthy result:

- a way to run a changed graph or toolset as its own deployed planner;
- a no-graph web baseline (R-WEB), to show whether the graph adds anything;
- a measured noise floor;
- each run's tool results, kept with its plans, so that faithfulness, the budget for tokens
  and response time, and leakage can be scored;
- a comparison that says whether a challenger beats the current champion, under the rules in
  the experiments doc.

None of this exists today:

- the graph server imports `graph-data.ts` directly;
- the graph Lambda and gateway were set up by hand;
- the planner always reads one prompt, and returns only the plan, not its tool results;
- the evaluation harness has no notion of an arm.

P0 in `scripts/evaluation/plan-generation/docs/experiments/service_graph_experiments.md` sets
out what's needed, and this change turns it into buildable work.

Tool-result capture has to be deployed before the A/A baseline runs. A run generated without
it can never be scored for faithfulness, so it would have to be run again.

## What Changes

- **Graph variants.** The graph server picks a transformed copy of the graph at startup, from
  a `GRAPH_VARIANT` setting. The default is `baseline`, and an unknown name stops startup.
  Every module that reads `NODES`, `EDGES` or `LIFE_EVENTS` uses the variant's output, not
  `graph-data.ts` directly. A `GRAPH_BLOCK_STEP_BY_STEP` setting makes every content tool
  refuse step-by-step content, for leakage-blocked runs.
- **Graph source and version.** The graph is maintained in an upstream repo and copied into
  this one in whole files (commits `cc9f9dc` and `c1f981f`). Upstream stays the owner of the
  graph. This change:
  - proposes upstream, as one pull request, every edit it makes to files a sync overwrites
    (the graph accessor and variant registry, blocking, registering tools by variant, and
    per-call logging), so that syncs carry them;
  - records in `UPSTREAM.json` where the copy came from and a hash of the graph data, and
    makes every run record that hash as its graph version. The current copy matches no
    upstream commit and has been changed here since, so syncs are frozen for the programme,
    and re-syncing is a separate change;
  - keeps experiment-specific variants (such as E3's `no-related`) and the R-WEB tools in
    this repo. `GRAPH_VARIANT` takes an ordered list, so a challenger can run on top of the
    champion's adopted variants until their data is merged upstream and synced;
  - checks after each sync that no graph consumer bypasses the accessor, so a sync can't
    silently turn every arm back into the baseline.
- **Tool-call logging in the graph server.** Every tool call records the tool, its arguments,
  the service IDs or URLs it returned, the variant, the blocked flag and the trace ID. This
  extends the existing `src/tool-log.ts` and `lambda-handler.ts` logging, which today records
  only the size of the answer. It's for checking the server's behaviour; the full results
  used for scoring come from tool-result capture, below.
- **Tool-result capture in the planner.** A new top-level payload field,
  `include_tool_results: true`, makes the planner add two things to its reply:
  - `tool_results`: every tool call in the order made, with its call ID, tool name, full
    arguments, status, the full result as the model received it, the result's size and the
    call's duration. The structured-output call is left out.
  - `run_stats`: token usage, agent cycles, agent duration, tool calls per tool, and the
    model ID.

  Without the flag, the reply is exactly what it is today. The backend never sends it. The
  unused `_extract_tool_trace` helper and `return_trace` option are fixed and wired through.
- **R-WEB tools.** `search_govuk` and `fetch_govuk_page`, copied from the original POC, with
  one deliberate change: a real hostname check against `WEB_ALLOWED_HOSTS`. With
  `GRAPH_VARIANT=web-only`, these are the only tools exposed. Responses are cached per run,
  and every retrieval is timestamped. A generated data file lists the step-by-step paths for
  blocked runs.
- **Per-arm prompts.** The planner reads its system prompt from `SYSTEM_PROMPT_PATH` (default
  `./system_prompt.md`), with arm prompts in `agent/app/prompts/<arm>.md`. This change adds
  `baseline-web.md`.
- **Arm deployment.** A script builds the graph Lambda once, and creates or updates one Lambda
  per arm with its settings. `agentcore.json` gains one gateway and one planner runtime per
  arm, starting with the R-SG and R-WEB arms. There's a documented teardown path for removing
  an arm.
- **Evaluation tooling: arms and tool results.**
  - `metrics.harness generate` takes an `--arm` label, and records it in the plans file
    config with the variant, blocked flag and prompt path.
  - `generate` always asks for tool results. It writes each generation's results to a file
    next to the plans file, and records in the plan entry a pointer to it, the run
    statistics, and the response time it measured.
  - A loader in `metrics/` gives later metrics (faithfulness, recall by source, E4's Step 0)
    the tool results for any stored generation.
- **Evaluation tooling: comparison.** A new `metrics/compare.py` judges a challenger against
  the current champion, using the rules in the experiments doc:
  - a paired bootstrap that pools the two life events, each counting equally, plus a no-harm
    check on each;
  - superiority on the stack's primary measure, beyond the noise floor;
  - non-inferiority on the stack's two or three guardrails, against margins locked before
    step 1;
  - the budget for tokens and response time, measured against R-SG;
  - the drift check against R-SG.

  It prints a table per experiment with columns for the arm, the champion, R-SG, R-WEB and an
  empty R-CHAT column. Baseline results are stored under
  `data/experiments/baselines/<eval set>/<baseline>/`, with the planner image digest and model
  ID, and reused.
- **Running the baselines.** R-SG and R-WEB are each run twice on driving (car core v6.2, all
  profiles) and on having a baby (v2, top 38), with R-WEB run twice blocked and once unblocked. Every
  run has its tool results stored. The noise floor and the smallest detectable effect are
  recorded, so that margins can be checked and locked (decision 7).
- **R-CHAT access** is requested from the GOV.UK Chat team. Building R-CHAT itself is out of
  scope for this change.
- **Evaluation sets** are driving and having a baby only. Ground truth for further life events
  is out of scope, but the evaluation set is a parameter of the baseline store and the
  comparison tool, so new sets can be added later without changing them.

Out of scope: the faithfulness metric itself, which is a separate change that builds on the
loader. Any change to the conversation agent is also out of scope.

No production behaviour changes. Every new setting and flag defaults to today's behaviour,
and the existing `planner` runtime's replies are unchanged.

## Capabilities

### New Capabilities

- `service-graph/graph-variants`: selecting a transformed graph at startup, step-by-step
  blocking across content tools, and per-call tool logging in the graph server.
- `service-graph/web-baseline-tools`: the GOV.UK search and page-fetch tools, their host
  allowlist, step-by-step blocking, per-run caching and the `web-only` tool set.
- `planner/tool-results`: on request, the planner returns every tool call it made, with full
  arguments and results, together with run statistics, without changing the default response.
- `experiments/arm-deployment`: running an experiment arm as its own Lambda, gateway and
  planner runtime, with its own prompt, and tearing it down.
- `evaluation/tool-result-storage`: plan generation for evaluation keeps each run's tool
  results and run statistics alongside its plan, in a form later metrics can load.
- `experiments/arm-comparison`: labelling generated plans by arm, storing and reusing
  reference baselines, measuring the noise floor, and judging a challenger against the
  current champion.

### Modified Capabilities

None. There are no existing specs in `openspec/specs/`.

## Impact

- **Upstream graph repo:** a pull request with every edit this change makes to files a sync
  overwrites, and possibly one for the bereavement rule from `617b58f`. This change doesn't
  depend on them merging, but a sync before they merge would overwrite the local edits, and
  the sync check would then fail.
- **Graph server** (`mcp-servers/service-graph/src`):
  - new `UPSTREAM.json`, `graph-variants.ts` and `web-tools.ts`, and a step-by-step paths
    data file;
  - `graph-engine.ts`, `graph-server.ts` and `rules.ts` switch from `graph-data.js` to the
    variant's output;
  - `tool-log.ts` and `lambda-handler.ts` log more fields;
  - the Lambda needs outbound HTTPS to www.gov.uk for web arms.
- **Planner** (`agent/app`):
  - `SYSTEM_PROMPT_PATH`, and a new `agent/app/prompts/` folder;
  - the `include_tool_results` flag in `main.py` and `planner_logic.py`;
  - tool-result and run-statistics collection in a new `tool_results.py`, with timings from
    the existing hooks in `planner_agent.py`.
- **Infrastructure:**
  - `agentcore/agentcore.json` gains gateways and runtimes;
  - a new `scripts/experiments/deploy_arm.sh`;
  - new per-arm Lambdas (`sg-exp-*`) and a cache store.

  Each deployed arm costs money while it exists.
- **Evaluation** (`scripts/evaluation/plan-generation`):
  - runs and baselines record the graph version, and `compare.py` refuses to pair runs
    made on different ones;
  - `run_app.call_api` can send the flag;
  - changes to `metrics/agent_calls.py` and `metrics/harness.py`;
  - new `metrics/tool_results.py` and `metrics/compare.py`;
  - a new `data/experiments/baselines/` tree, and a folder of tool results next to each plans
    file (tens of MB per full run).
- **People:**
  - decisions 1 (the cost ceiling and number of repeats) and 2 (who owns the Chat store) in
    the experiments doc need owners;
  - decision 3 is assumed as proposed (HTML fetch for R-WEB);
  - decision 7's margins are needed before step 1, not before the baselines.
