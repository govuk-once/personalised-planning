# Design

## Context

See proposal.md for why. The P0 section of
`scripts/evaluation/plan-generation/docs/experiments/service_graph_experiments.md` is the
method; this document covers how to build it given the code as it is today.

What the code does now, and constrains the approach:

- **The graph is read at import time in three places.** `graph-engine.ts` builds its
  adjacency maps (`ADJ_OUT`, `ADJ_IN`) at module load from `NODES` and `EDGES`;
  `graph-server.ts` imports `LIFE_EVENTS` and `NODES`; `rules.ts` imports `NODES` for
  `evaluateJourney`. The P0 doc names only the first two. `dump-graph.ts` also imports it but
  is an offline tool and should keep reading the source graph.
- **The Lambda runs the server as a child process.** `lambda-handler.ts` uses
  `StdioServerAdapterRequestHandler` to spawn `dist/graph-server.mjs` on every invocation.
  Anything held in memory dies with each call, and environment variables reach the child only
  if they are passed through: MCP stdio clients normally pass a small safe subset of the
  parent's environment, not all of it.
- **Logging already exists but is thin.** `tool-log.ts` writes JSON lines with the trace ID;
  `lambda-handler.ts` logs the tool, arguments, answer size and duration, but not what was
  returned.
- **Gateways are not in `agentcore.json`.** `agentCoreGateways` is empty; the live gateway and
  Lambda were made by hand. A `lambdaFunctionArn` target takes a `toolSchemaFile`, not inline
  schemas. Gateway names allow `[0-9a-zA-Z-]`; runtime names allow `[a-zA-Z0-9_]`, max 48.
  Runtime `envVars` are literal strings: there is no placeholder that injects a gateway's URL.
- **The planner connects to the gateway without auth** (`streamable_http_client(GRAPH_MCP_URL)`
  with no headers), so arm gateways use `authorizerType: NONE`, like the live one.
- **The prompt is fixed.** `planner_agent.py:39` reads `./system_prompt.md` at import.
- **One generation feeds both scoring routes.** `metrics.harness generate` writes a
  `plan-generations` file; `metrics.harness score` gives Route 2 (relevance, consistency) and
  `run_app.py --from-plans` then `truth.py score` gives Route 1 (precision, recall, F1,
  blocked steps). `harness score` copies the generate config into results, minus the ARN.

## Goals / Non-Goals

**Goals:**

- Every arm differs from R-SG only by its variant, tool set or prompt; one image and one
  Lambda bundle serve all arms.
- Adding a new arm in a later experiment is: register a variant (or prompt), run the deploy
  script, add two entries to `agentcore.json`.
- Comparison is reproducible from files on disk, with no planner calls.

**Non-Goals:**

- Building R-CHAT. Only its empty column and the access request are in scope.
- Any experiment's own variants (E1's `graph-plus-web` arm A1, E3's edge removal and so on). This change provides the
  `baseline` and `web-only` variants and the mechanism; experiments add theirs.
- Moving the existing hand-made production gateway and Lambda into `agentcore.json`.
- CI for deploying arms. Arms are deployed by hand by whoever runs the experiment.

## Decisions

### 1. One graph accessor, built once per process

`graph-variants.ts` exports a registry `{ name → (graph) => graph }` and a `getGraph()` that,
on first call, reads `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`, validates them, deep-copies
the source graph (`structuredClone`) and applies the variant. `graph-engine.ts`, `rules.ts`
and `graph-server.ts` call `getGraph()` instead of importing `graph-data.js`.
`graph-engine.ts` moves its adjacency build into a function memoised on first use.

Validation also runs eagerly at server startup, so a bad name fails before the server accepts
a connection rather than on the first tool call.

*Alternatives:* a build-time variant (one bundle per arm) — rejected, it breaks "one bundle,
many arms" and makes arms differ by more than one thing. Passing the graph as a parameter
through every function — cleaner but a much larger diff across code that experiments will
then also touch.

### 2. Pass arm settings explicitly to the child process

`lambda-handler.ts` passes `env` in `serverParams` with `GRAPH_VARIANT`,
`GRAPH_BLOCK_STEP_BY_STEP`, `WEB_ALLOWED_HOSTS`, `WEB_CACHE_TABLE`, `WEB_CACHE_RUN_ID`,
`_X_AMZN_TRACE_ID` and the AWS credential variables, merged over the default safe
environment. A startup log line from the child records the variant and blocking flag it
actually got, so a mis-wired arm is visible in the first log entry.

*Why it matters:* without this, every arm Lambda would silently serve `baseline`, and every
experiment would compare R-SG with itself.

### 3. Logging returned items inside the server, not the handler

The handler sees only the serialised MCP result. Each tool in `graph-server.ts` (and
`web-tools.ts`) already knows which service IDs or URLs it returned, so it logs them through a
`logToolCall(tool, args, returned)` helper in `tool-log.ts`, which adds variant, blocking flag
and trace ID. The handler keeps its existing timing and error line. The child writes logs to
stderr, since stdout carries the MCP protocol.

*Alternative:* parsing the result JSON in the handler — fragile, and tied to each tool's
output shape.

### 4. Step-by-step blocking from one path list

`scripts/list_step_by_steps.ts` (in the graph server package) calls the Search API with
`filter_content_store_document_type=step_by_step_nav` and writes
`data/step-by-step-paths.json` (`{ generated_at, paths: [...] }`). Both graph and web tools
read it. Graph tools drop any service whose URL path is on the list, and strip such URLs from
related links; the web fetch tool refuses them; search adds
`reject_content_store_document_type=step_by_step_nav`. Paths are compared after normalising
(lower case, no trailing slash, no query string).

### 5. R-WEB tools copy the POC, except the host check

`web-tools.ts` copies `handleWebSearch` and `handleWebFetch` behaviour from the POC
(`scripts/run-experiment.ts`): top-5 Search API results; HTML fetch, 10-second timeout,
script/style/tag stripping, entity decoding, whitespace collapsing, 6,000-character cut. The
one change is parsing the URL and matching `hostname` against `WEB_ALLOWED_HOSTS`, checked
again on every redirect hop (`redirect: 'manual'`). HTML rather than the Content API follows
decision 3 in the experiments doc as proposed; this is recorded as an assumption.

Tool registration is conditional: `web-only` registers only the two web tools; `baseline`
registers only graph tools. E1's A1 (`graph-plus-web`, with a wider `WEB_ALLOWED_HOSTS`) will
register both, which the registry supports by letting a variant declare its tool set.

### 6. Web cache in DynamoDB, keyed by run ID

Because each Lambda invocation is a fresh process, the cache must be external. One DynamoDB
table (`sg-exp-web-cache`, partition key `run_id`, sort key `request` = tool + normalised
query or URL, a TTL attribute) holds `{ body, status, retrieved_at }`. The run ID comes from
the Lambda's `WEB_CACHE_RUN_ID`, which the deploy script sets with `--run-id` before a run and
the harness records. Concurrent first fetches of the same URL may both download; the first
write wins (conditional put) and both read back the winner, so plans still see the same body.
Requests back off exponentially on 429, up to 5 attempts.

*Alternatives:* S3 — workable but slower for many small items. Passing the run ID through the
planner as a tool argument — rejected, it would change the planner's tool schemas and prompt
for one arm only.

### 7. Deploy script for Lambdas, `agentcore.json` for gateways and runtimes

`scripts/experiments/deploy_arm.sh <arm> --variant <v> [--blocked] [--allowed-hosts ...]
[--run-id <id>]` runs `npm run package` once per invocation, then creates or updates
`sg-exp-<arm>` (Node 20, 512 MB, same role as today's Lambda; web arms get the cache table
policy) and sets its environment. It prints the Lambda ARN.

Each arm then gets, in `agentcore.json`:

- a gateway `sg-exp-<arm>` with one `lambdaFunctionArn` target named
  `govuk-graph-lambda-target`, `toolSchemaFile` pointing at
  `agentcore/tool-schemas/<graph|web>.json`. The graph schema is exported from the live
  gateway target once (`aws bedrock-agentcore-control get-gateway-target`) and checked in;
- a runtime `plannerExp<Arm>` (e.g. `plannerBaselineWeb`, `plannerBaselineGraph`) that copies
  the `planner` runtime's build and env vars and adds `GRAPH_GATEWAY_URL` and
  `SYSTEM_PROMPT_PATH`.

Because a runtime cannot reference a gateway's URL, deploying an arm is two passes: deploy
with the gateway, read its URL from `agentcore status`, set it in the runtime's env vars,
deploy again. The script prints the exact steps. R-SG also runs as an arm
(`plannerBaselineGraph` on Lambda `sg-exp-baseline`) rather than against the production
planner, so its image digest, Lambda and logs are pinned and not changed by unrelated
production deploys.

*Alternative:* a `lambda`-type target with `compute`, letting AgentCore own the Lambda — would
remove the script, but its managed-code config expects a Python-style handler layout and we
would lose control of the bundle and environment. Revisit if it supports Node bundles cleanly.

### 8. Arm metadata flows through the plans file

`harness generate --arm <label>` reads the arm's settings from a small arms file,
`data/experiments/arms.json` (`{ arm: { runtime_arn, variant, blocked, prompt_path,
image_digest, model_id } }`), written by hand after deploy, and stores them under
`config.arm`. `--arm` then supplies the runtime ARN, so `--agent-runtime-arn` is not needed.
`_resume_from` adds `arm` to the fields it checks. `harness score` already copies the config;
`run_app.py --from-plans` is changed to copy `config.arm` into its output too.

*Note:* `harness.py` currently defines `_resume_from` twice (around lines 75 and 114); the
second definition wins. Tidy that while touching it.

### 9. `compare.py` reads scored files, does no scoring

`metrics/compare.py <experiment> --eval-set <set> --arms <dir>...` loads per-profile scores
from each arm's Route 1 and Route 2 results and from the stored baselines, pairs by profile
ID, and runs a paired bootstrap (10,000 resamples of profiles, fixed seed, recorded),
weighted by profile weight and unweighted. Noise floor per measure = the 95th percentile of
the absolute bootstrapped A/A difference between the two R-SG repeats; with more repeats, the
largest pairwise value. Output is a Markdown table (printed and saved next to the arm's
results) and a JSON file.

Baseline layout:
`data/experiments/baselines/<eval set>/<R-SG|R-WEB|R-CHAT>/<run-N>[-blocked]/` holding the
plans file, both results files, and `meta.json` (image digest, model ID, prompt hash, plan
schema version, web cache run ID). `compare.py` refuses to pair an arm with a baseline whose
`model_id`, prompt hash for the shared prompt, or plan schema version differs.

**Blocked versus unblocked.** Adoption is judged on the blocked run where one exists, because
the unblocked run can be inflated by leakage; the unblocked run is reported alongside. This
is an assumption the P0 doc does not state explicitly.

## Risks / Trade-offs

- [Arm settings don't reach the child process, so every arm serves the baseline] → Decision 2,
  plus a deploy-time smoke test that lists tools on each arm's gateway and checks the logged
  variant.
- [Live GOV.UK content drifts between R-WEB repeats and later arms] → Per-run cache with
  retrieval times; R-WEB run twice; drift shows up in the noise floor rather than being hidden.
- [Two repeats give a weak noise estimate] → It's the stated minimum; `compare.py` accepts more
  repeats as soon as decision 1 (cost) allows.
- [Idle runtimes and Lambdas cost money] → Each arm has a documented teardown; the arms file
  lists everything deployed, so leftovers are easy to find.
- [Renaming a runtime or gateway destroys it] → Names are fixed in this design and listed in
  tasks; the R-SG and R-WEB names must not change once baselines are stored.
- [Exported tool schema drifts from `graph-server.ts`] → The smoke test compares the gateway's
  tool list with the server's registered tools.
- [GOV.UK rate-limits the Search API] → Back-off on 429, cache, and plans generated with the
  harness's existing concurrency limits.
- [R-SG deployed as an arm is not quite production] → It uses the same image, model and
  Lambda bundle; the difference is only that it is pinned. That is the point.

## Migration Plan

1. Land graph server changes with defaults equal to today; redeploying the production Lambda
   with them must give identical tool output (checked by the baseline-equivalence test).
2. Land planner `SYSTEM_PROMPT_PATH` with the default unchanged.
3. Create the cache table and deploy `sg-exp-baseline` and `sg-exp-baseline-web`, then their
   gateways and runtimes.
4. Run baselines; store results.

Rollback: every change is behind a setting whose default is today's behaviour. Arms are
removed with `agentcore remove` for the runtime and gateway, deleting the Lambda, then
`agentcore build` and `agentcore deploy`. The production `planner` and `conversation`
runtimes are never edited.

## Open Questions

- Cost ceiling and number of baseline repeats (experiments doc decision 1). The design takes
  two and supports more without change.
- Exact IAM for the arm Lambdas' role: reuse the hand-made role and add the cache table
  policy, or create a new one. Either fits the script.
