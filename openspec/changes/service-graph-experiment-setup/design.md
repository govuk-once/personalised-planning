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
- **The planner throws its tool results away.** `PlannerAgentRunner.run` has a `return_trace`
  option and an `_extract_tool_trace` helper (added in `bcecb2f`) that nothing calls.
  `run_planner` returns only `plan`, `agent_help` and `timestamp`. The helper has gaps:
  - it drops `toolUseId` and `status`;
  - it skips results with no text;
  - it would include the call to Strands' structured-output tool;
  - it has no timings.

  `PlannerObservabilityHooks` already gets an event before and after every tool call, and
  token usage is read from `result.metrics`, but only for a log line.
- **Every `user_context` key becomes a prompt line** (`_build_prompt`), so a control flag
  can't live there. The backend builds its own planner payload (`backend/src/turns.ts`), so
  it never sends a new top-level field.
- **One generation feeds both scoring routes.** `metrics.harness generate` writes a
  `plan-generations` file; `metrics.harness score` gives Route 2 (relevance, consistency) and
  `run_app.py --from-plans` then `truth.py score` gives Route 1 (precision, recall, F1,
  blocked steps). `harness score` copies the generate config into results, minus the ARN.
  `generate` rewrites one JSON plans file atomically after every profile, and `score`, the
  dashboard and `run_app.py --from-plans` each load it whole.

## Goals / Non-Goals

**Goals:**

- Every arm differs from the champion it is compared with only by its variant, tool set or
  prompt; one image and one Lambda bundle serve all arms.
- Adding a new arm in a later experiment is: register a variant (or prompt), run the deploy
  script, add two entries to `agentcore.json`.
- Comparison is reproducible from files on disk, with no planner calls.
- Every stored run carries enough to score faithfulness, the budget and leakage later, with
  no further planner calls. What's recorded is what the model actually received.

**Non-Goals:**

- Building R-CHAT. Only its empty column and the access request are in scope.
- Any experiment's own variants (E1's `graph-plus-web` arm A1, E3's edge removal and so on). This change provides the
  `baseline` and `web-only` variants and the mechanism; experiments add theirs.
- Moving the existing hand-made production gateway and Lambda into `agentcore.json`.
- CI for deploying arms. Arms are deployed by hand by whoever runs the experiment.
- The faithfulness metric itself, and any parsing of tool results into facts. That's a
  separate change, which builds on the loader in decision 13.
- Capturing the model's text between tool calls.

## Decisions

### 1. One graph accessor, built once per process

`graph-variants.ts` exports a registry `{ name → (graph) => graph }` and a `getGraph()` that,
on first call, reads `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`, validates them, deep-copies
the source graph (`structuredClone`) and applies the variants. `GRAPH_VARIANT` is an ordered,
comma-separated list, applied left to right, so a champion's adopted variants and a
challenger's run together (decision 14). `graph-engine.ts`, `rules.ts`
and `graph-server.ts` call `getGraph()` instead of importing `graph-data.js`.
`graph-engine.ts` moves its adjacency build into a function memoised on first use.

Validation also runs eagerly at server startup, so a bad name fails before the server accepts
a connection rather than on the first tool call.

`getGraph()` is meant to be contributed upstream, so syncs carry it (decision 14). The
experiment variants themselves stay in this repo.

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

This log is for checking the server's behaviour. It isn't the source of the full results
used for scoring, which come from the planner (decision 10).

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
`sg-exp-<arm>` (the `nodejs22.x` runtime running a Node 20 bundle, 512 MB, 120 seconds, the
production graph Lambda's role) and sets its environment. It creates the Lambda's log group
itself, with 30-day retention, and prints the Lambda ARN. `setup_shared.sh` gives the shared
role two inline policies once: the cache table, and writing to `/aws/lambda/sg-exp-*`, as
the production role could only log to its own function's group.

Each arm then gets, in `agentcore.json`:

- a gateway `sg-exp-<arm>` with one `lambdaFunctionArn` target named
  `govuk-graph-lambda-target`, `toolSchemaFile` pointing at
  `agentcore/tool-schemas/<graph|web>.json`, `boundRuntime` naming its runtime and
  `discoveryPrefix: GRAPH_GATEWAY`. The graph schema is exported from the production gateway
  (`pp-main-service-graph`, the one the `planner-agent` secret's `GRAPH_GATEWAY_URL` names) by
  `export_live_schema.sh` and checked in. It must match what `export_tool_schemas.ts`
  generates from `graph-server.ts`, and on 22 December 2026 it did exactly;
- a runtime `planner<Arm>` (e.g. `plannerBaselineWeb`, `plannerBaselineGraph`) that copies
  the `planner` runtime's build and env vars, adds `SYSTEM_PROMPT_PATH`, and has
  `additionalPolicies: ["../agentcore/policies/planner-secret-read.json"]`.

A bound gateway gives its URL to its own runtime alone, as `GRAPH_GATEWAY_URL`, so one
`agentcore deploy` creates both; the planner's `load_secrets_into_env` doesn't overwrite a
variable that is already set, so the secret's production URL is ignored. An unbound gateway
would inject `AGENTCORE_GATEWAY_*` variables into every runtime, `planner` and
`conversation` included. This needs AgentCore CLI 1.7.0 and `@aws/agentcore-cdk` 1.7.0:
1.0.x rejects `boundRuntime`, and gives two gateways with the same target name the same
output name. The planner reads the `planner-agent` secret at startup and exits if it can't,
and a new runtime gets a new role, hence the policy file; without it the runtime's creation
fails ("The runtime process exited unexpectedly") and the stack rolls back. `planner` and
`conversation` were given the same permission by hand.

R-SG also runs as an arm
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

`metrics/compare.py <experiment> --challenger <dir> --champion <dir>` takes the challenger
and the current champion as stored arm runs. It loads per-profile scores from each arm's
Route 1 and Route 2 results, its stored run statistics (decision 12), and the stored
baselines. It pairs results by profile ID.

- **Bootstrap.** A paired bootstrap with 10,000 resamples and a fixed seed, which is
  recorded. Profiles are resampled **within each life event**, and the pooled statistic is
  the unweighted mean of the life events' statistics, so the two life events count equally.
  Each life event is also reported alone. Results are given weighted by profile weight and
  unweighted. A `--single-event` option judges on one life event, with no pooling (E6).
- **Noise floor.** For each measure, the 95th percentile of the absolute bootstrapped
  difference between the champion's two runs (A/A). With more runs, the largest pairwise
  value is used. It's computed pooled and for each life event, and recomputed for each new
  champion.
- **Smallest detectable effect.** From the A/A runs' bootstrap standard error, at 80% power
  and the 95% level, shown next to each margin.
- **Stack and margins.** `data/experiments/stacks.json` maps each experiment to its stack's
  primary measure, guardrails, budget flag and life events. `data/experiments/margins.json`
  holds the margins and a `locked_at` date. Locking writes its SHA-256 to
  `margins.lock`. `compare.py` refuses to give a pass or fail without a matching lock, and
  writes the hash into its output.
- **Rules.**
  - **Coverage and Right for this person:** superiority on the primary measure, pooled
    (beyond the noise floor, with the interval excluding zero); the no-harm check on each
    life event (not worse than the margin); non-inferiority on each guardrail, pooled (the
    worst end of the 95% interval is within the margin); and the budget.
  - **Simplification:** non-inferiority on F1 and relevance, pooled; the no-harm check on
    each life event; non-inferiority on each guardrail.
  - **Every pass** then runs the drift check: each guardrail is checked for non-inferiority
    against R-SG.
- **Budget.** Median tokens per plan, and 95th-percentile response time, compared with
  R-SG's, using the limits in `stacks.json` (decision 8 in the experiments doc). Both come
  from the stored run statistics.
- **Output.** A Markdown table, printed and saved next to the challenger's results, and a
  JSON file. The table has rows for the pooled result and for each life event, and columns
  for the challenger, the champion, R-SG, R-WEB and R-CHAT. Every failed rule is named.

Baseline layout:
`data/experiments/baselines/<eval set>/<R-SG|R-WEB|R-CHAT>/<run-N>[-blocked]/` holding the
plans file, both results files, and `meta.json` (image digest, model ID, prompt hash, plan
schema version, web cache run ID). `compare.py` refuses to pair an arm with a baseline whose
`model_id`, prompt hash for the shared prompt, or plan schema version differs.

**Blocked versus unblocked.** Adoption is judged on the blocked run where one exists, because
the unblocked run can be inflated by leakage. The unblocked run is reported alongside it, as
the experiments doc's "for every stack" rules require.

R-WEB runs twice blocked but only once unblocked. Its results are reported, not
decisive, and the unblocked run is there to estimate the size of the leakage early.
One run shows whether leakage is large; a second would only show how much that
estimate varies. Each R-WEB run on having a baby takes about 10 hours, so the
saving is real. Leakage is measured properly at E1, the first step that gives the
champion GOV.UK access, where A1 runs blocked and unblocked.

**Champions are arms.** A merged winner is deployed as an arm with its own label, and its
two runs are stored like a baseline, under `data/experiments/champions/<step>-<arm>/`.
`compare.py` treats it the same way as the baselines.

### 10. Tool results are captured in the planner, not the graph server

The tool results come from the agent's own message history, inside the planner runtime.

- **Alternative:** log full results in the graph server's `tool-log.ts`, then join them to
  runs through trace IDs and CloudWatch.
- **Why not:**
  - It records what the server sent, not what the model received. These differ when the
    gateway reshapes a result, or a call fails before it reaches the Lambda.
  - It misses tools on other servers.
  - A CloudWatch log event is capped at 256 KB, and the `plan_journey` result is large.
  - Every run would need joining through log queries.
- **The planner side** gets every tool from every MCP server, already joined to the plan.

### 11. Opt in with a top-level payload flag

`include_tool_results: true`, at the top level of the payload, checked with `is True`.

- **Alternative: always return the results.** This would add tens of KB to every production
  reply.
- **Alternative: an environment variable on the runtime.** This would make the arm runtimes
  differ from production.
- **Alternative: a key in `user_context`.** It would leak into the prompt.

The arm runtimes use the same image as production, and only the harness sends the flag.

### 12. Content from message history, timings from hooks

- **Content.** A new side-effect-free module, `agent/app/tool_results.py`, walks
  `agent.messages` and pairs `toolUse` blocks with their `toolResult` blocks by
  `toolUseId`, in call order. It skips the structured-output tool, using the name from the
  spec Strands generates for `ResultPayload`.
  - Text items are joined with `\n`, and JSON items are serialised.
  - Image and document items become a `[<type> omitted]` placeholder.
  - Nothing is truncated or parsed.
- **Timings.** The existing hook records a start and end time for each `toolUseId`, and the
  runner merges these in. A call with no timing gets `null`.
- **Run statistics.** `run_stats` comes from `result.metrics` (input, output, total,
  cache-read and cache-write tokens, cycles and duration), the tool calls per tool, and the
  model ID.
- **No-plan paths.** The structured-output-failure and no-structured-output paths also
  return the trace and stats when asked. A crash still re-raises.
- **Alternative: build the record in `AfterToolCallEvent`.** The hook's result can be
  discarded on a retry, so it isn't guaranteed to be what the model saw.

Each entry has the following shape:

```json
{"index": 0, "tool_use_id": "...", "tool_name": "plan_journey", "input": {...},
 "status": "success", "result": "...", "result_chars": 118342, "duration_ms": 842}
```

### 13. The harness stores results in one file per generation, with a loader

- **Layout.** For `-o .../plans.json`, each generation's results go to
  `.../plans.tool-results/<session_id>.json`, which holds `{session_id, tool_results,
  run_stats}`. The file is written to a temporary file and renamed, before the generation is
  added to the plans file.
- **The plan entry** gains:
  - `tool_results_file`: relative to the plans file;
  - `run_stats`;
  - `tool_call_count`;
  - `tool_result_chars`;
  - `response_time_s`: the successful `call_api` only, with no retries or backoff.
- **Version.** `_PLANS_VERSION` stays at 1, because every new field is additive.
- **Old runtimes.** A reply without `tool_results`, from a runtime deployed before this
  change, is saved, marked, counted in `config`, and warned about once per run.
- **Loader.** `metrics/tool_results.py` provides `load_tool_results(plans_path, generation)`.
  It returns `None` for generations with no results, and raises an error naming the path if
  a recorded file is missing. Faithfulness, recall by source (E1) and E4's Step 0 use only
  this loader.
- **Alternative: store the results inline in the plans file.** A full run is about 168
  generations × 100–250 KB, and the plans file is rewritten after every profile and loaded
  whole by every reader.
- **Alternative: one JSONL file per run.** It's harder to keep consistent across resumes and
  retries.

### 14. Upstream owns the graph; this repo adds variants and records the version

The graph is maintained in an upstream repo and copied in as whole files: `cc9f9dc` and
`c1f981f` each replaced `graph-data.ts` and `graph-server.ts`, and `617b58f` then edited
`graph-data.ts` here, which the next sync would drop. Changes to the copy would be lost the
same way. So:

- **Edits to upstream files go upstream.** Several parts of this change edit files that a
  sync overwrites (at least `graph-server.ts`, and possibly `graph-engine.ts`, `rules.ts` and
  `lambda-handler.ts`; task 1.2 settles which):
  - the switch to the accessor (`getGraph()`) and the variant registry (decision 1);
  - blocking in the graph tools (decision 4);
  - registering tools by variant, so the web tools can be added (decision 5);
  - the per-call `logToolCall` calls (decision 3);
  - the startup version line.

  Together these are proposed upstream as one pull request, and until it merges they're a
  local patch. Files only this repo has (`web-tools.ts`, the experiment variants,
  `UPSTREAM.json`) stay here.
- **Experiment variants stay here.** `no-related`, `rule-v1`, `structured-rules`, `tasks`,
  `actors` and similar live in `src/experiments/` and register with the registry. They don't
  need upstream to accept them to run.
- **Winners go upstream as data.** When a challenger wins, its data (E2's nodes, E4's rules,
  E5's tasks, E6's actors) is proposed upstream as a pull request. Until upstream merges and
  we sync, the champion is *an upstream commit plus an ordered list of variants*, and each
  challenger's variant is appended to that list. After the sync, the variant is dropped from
  the list, and a snapshot test checks that the synced champion gives the same tool output as
  before. If syncs are frozen for the programme, adopted variants stay in the list until it
  ends. We never edit `graph-data.ts` in this repo.
- **`UPSTREAM.json`** sits next to the copied files and holds `repo`, `commit` (or `null`),
  `closest_commit`, `synced_at`, the list of files that come from upstream, the files changed
  here since, and `graph_data_sha256`. Every sync rewrites it. The **graph version** used
  everywhere is `graph_data_sha256`, not the commit, because the current copy has no known
  commit. It's
  imported as JSON, so esbuild bundles it into `graph-server.mjs` and the Lambda's child
  process has it without any environment variable. The server logs it at startup. The harness stores
  it in `config.arm`, and `meta.json` stores it with each baseline and champion.
- **A sync check.** After every sync, the graph server's full test suite runs, plus an
  import test that fails if any graph consumer reads the graph data directly rather than
  through the accessor. The suite already covers the local patch: the variant, blocking,
  tool-registration and logging tests (tasks 1.6, 1.8, 2.2 and 3.6) fail if a sync drops it.
  A last test fails if the graph data file's hash differs from the one in `UPSTREAM.json`,
  which catches an edit or sync that didn't update it. Without these, a sync that dropped the
  local patch would make every arm serve the baseline, and nothing would fail.
- **A sync is a change outside the experiment.** It follows the experiments doc's rule:
  freeze syncs for the length of the programme, or rerun the champion (twice) and the
  baselines before the next challenger.
- **The current copy has no upstream commit, and syncs are frozen.** Task 1.2 found that no
  upstream commit matches the synced `graph-data.ts` (the closest, `efabc96`, differs by
  about 15,000 lines), and that this repo has changed upstream's files since: `rules.ts`
  (216 lines), `graph-server.ts` (105), `lambda-handler.ts` (42), `graph-data.ts` (the
  bereavement rule) and `provenance-view.ts`. A fresh sync would overwrite product features
  (answer types, re-asking when a rule can't read an answer, tracing) and change the graph
  production uses. So:
  - the experiments run on the graph as it is now, keyed by its hash;
  - syncs are frozen for the length of the programme, as the ratchet allows;
  - re-syncing is a separate change: propose the local code upstream, sync from a named
    commit, then rerun the champion and baselines.

*Alternatives considered for the current copy:* sync from upstream `main` now and merge the
local edits back (a large merge that changes production's graph), or upstream the local code
first and then sync (cleanest, but the experiments would wait on upstream review). Both are
left to the re-sync change.

*Alternative:* keep every change local and apply overlays on top of the copy. It avoids
depending on upstream, but it leaves two diverging versions of the graph, and every winner
would need maintaining here forever. We can contribute upstream, so this is only the fallback
if a pull request is refused.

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
- [AgentCore's response size limit, which hasn't been checked against a large trace] → Task
  5.10 measures the largest reply on a heavy having a baby profile against the documented
  limit before the baselines run. If it's too close, compress the trace rather than drop
  parts of it.
  The documented limits (AgentCore quotas page, checked 14 December 2026): a request or
  response payload of at most 100 MB, and 15 minutes for a synchronous request; neither can be
  raised. A gateway tool call's payload is capped at 6 MB, as is a synchronous Lambda reply.
  A full trace of 100–250 KB is well under the first; the second matters only if one tool
  result grows past 6 MB.
  Measured on 21 December 2026 (task 5.10), three generations per arm and profile, as
  agent time per generation and the size of its stored tool results:

  | Arm | Profile | Agent time | Tool calls | Tool results | Tokens |
  |---|---|---|---|---|---|
  | R-SG | driving P001 | 45–76 s | 4–7 | 21–72 KB | 60k–122k |
  | R-WEB | driving P001 | 91–125 s | 20–23 | 63–79 KB | 176k–251k |
  | R-SG | having a baby P321 | 110–193 s | 7–9 | 119–132 KB | 229k–253k |
  | R-WEB | having a baby P321 | 282–294 s | 33–40 | 126–160 KB | 482k–968k |

  The largest reply's tool results, 160 KB, are far under both size limits. Time was the
  problem: the harness then waited 300 seconds, and 4 of R-WEB's 7 attempts on P321 ran past
  that and were retried, so only its fastest runs were kept. That would bias R-WEB towards
  runs that searched least. `harness generate` now waits 900 seconds by default
  (`--timeout`, recorded in the plans file as `config.timeout_s`), inside the 15-minute
  limit. Re-run with it on 22 December 2026, R-WEB on P321 kept all three generations on
  the first attempt: 275, 311 and 347 s, 36–49 tool calls, 125–166 KB of tool results and
  365k–889k tokens. Two of the three would have been dropped at 300 seconds. P321 is the heaviest profile in the archived having a baby set, with a
  hand-written situation, as the v2 set has no profiles file yet.
- [Strands internals change on an upgrade, such as block keys or the structured-output
  tool's name] → Unit tests on a recorded message list, including one that fails if a
  `ResultPayload` call appears.
- [A sync overwrites the local hook, so every arm serves the baseline] → Syncs are frozen,
  and if one happens anyway the sync check (decision 14), the startup log line, and
  `compare.py` refusing to pair runs on different graph versions catch it.
- [The graph drifts further from upstream during the programme] → Accepted. The re-sync
  change deals with it afterwards, and the list of local edits in `UPSTREAM.json` says what
  it has to carry.
- [Upstream is slow to merge the hook, or refuses it] → Carry it as a local patch with the
  sync check. If it's refused, fall back to applying variants on top of the copy.
- [Disk use: tens of MB per full run] → Kept in `data/` like the existing plans and results
  files. The README notes the size.
- [Runs made before tool-result capture can't be backfilled] → Capture lands and is
  deployed before the baselines (Migration Plan, step 2).
- [Margins locked too early, or changed later] → The margins are locked after the A/A runs
  and before step 1, hashed, and checked by `compare.py`.
- [Pooling hides harm to one life event] → The no-harm check on each life event, and each
  life event reported on its own.

## Migration Plan

1. Land graph server changes with defaults equal to today; redeploying the production Lambda
   with them must give identical tool output (checked by the baseline-equivalence test).
2. Land the planner's `SYSTEM_PROMPT_PATH` and tool-result capture, with their defaults
   unchanged, and land the harness's tool-result storage. Production replies are unchanged,
   because only the harness sends the flag.
3. Create the cache table and deploy `sg-exp-baseline` and `sg-exp-baseline-web`, then their
   gateways and runtimes. Check that both return tool results, and how big their replies are.
4. Run the baselines, with tool results stored, and store the results.
5. Lock the margins (decision 7 in the experiments doc) before the first challenger runs.

Rollback: every change is behind a setting whose default is today's behaviour. An arm is
removed by `teardown_arm.sh`: `agentcore remove` for the runtime (which removes its bound
gateway), `agentcore build` and `agentcore deploy`, then deleting the Lambda and its log
group. The production `planner` and `conversation`
runtimes are never edited.

## Open Questions

- Cost ceiling and number of baseline repeats (experiments doc decision 1). The design takes
  two and supports more without change.
- Exact IAM for the arm Lambdas' role: reuse the hand-made role and add the cache table
  policy, or create a new one. Either fits the script.
- Should `run_app.py`'s own flow also keep tool results? The experiments don't need it,
  because they generate through the harness. `call_api` gains the option, so it can be
  switched on later.
- The margins and budget values themselves (experiments doc decisions 7 and 8). The design
  only needs them to be in `margins.json` and `stacks.json` before step 1.
