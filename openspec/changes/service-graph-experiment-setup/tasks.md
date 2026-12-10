# Tasks

## 1. Graph variants, the upstream graph and its version

- [ ] 1.1 Add a `test` script to `mcp-servers/service-graph/package.json` using `node --test` with `tsx` (`node --import tsx --test 'src/**/*.test.ts'`); verify `npm test` runs and reports zero tests
- [ ] 1.2 Find which files the syncs `cc9f9dc` and `c1f981f` overwrote, and the upstream commit the current copy came from. If the commit can't be identified, check upstream has the bereavement rule from `617b58f` (open a pull request for it if not), then do a fresh sync from a named upstream commit. Write `src/UPSTREAM.json` (`repo`, `commit`, `synced_at`, `files`, hash of the graph data file) (design decision 14); verify the file names a real commit and lists every file a sync overwrites
- [ ] 1.3 Add a baseline snapshot test that calls each graph tool's underlying function (`list_life_events`, `plan_journey` for driving and having a baby, `get_service`, `check_eligibility`, `get_required_information`) and stores the output as a fixture; verify it passes on the synced code before any refactor
- [ ] 1.4 Create `src/graph-variants.ts` with the variant registry, `baseline` (identity) and `web-only` entries, `getGraph()` (deep copy, then apply the comma-separated `GRAPH_VARIANT` list in order, memoised) and settings validation for `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`; verify unit tests cover default, named, a two-variant list applied in order, unknown-name (alone and in a list) and invalid-blocking-value cases, and that applying variants leaves `graph-data.ts` objects unchanged
- [ ] 1.5 Switch `graph-engine.ts` (memoising the adjacency build), `rules.ts` and `graph-server.ts` from `graph-data.js` to `getGraph()`, and call validation at server startup; leave `dump-graph.ts` on the source graph; verify the 1.3 snapshot test still passes
- [ ] 1.6 Add a test variant that changes one service's eligibility rule and verify `check_eligibility` and `plan_journey` both reflect it (spec: every graph consumer uses the selected variant)
- [ ] 1.7 Pass arm settings to the child process in `lambda-handler.ts` (`env` in `serverParams`, merged over the default environment); verify by running the built handler locally with `GRAPH_VARIANT=web-only` and checking the startup log line from 1.9
- [ ] 1.8 Add `logToolCall` to `tool-log.ts` (writes to stderr) and call it from every tool with the returned service IDs or URLs, variant, blocking flag and trace ID; log failures with the error; verify a test captures one entry per call with those fields
- [ ] 1.9 Import `UPSTREAM.json` as JSON (so esbuild bundles it) and log its commit, or `unknown` if it's missing, with the variant list and blocking flag in the server's first log entry; verify tests for a present file and a missing one, and that the built `graph-server.mjs` logs the commit
- [ ] 1.10 Add the sync check: an import test that fails if any file other than the accessor module and `dump-graph.ts` imports `graph-data.js` for values, and a test that fails if the graph data file's hash differs from `UPSTREAM.json`; verify both pass now, the import test fails on a deliberate direct import, and the hash test fails after editing the data file
- [ ] 1.11 Open a pull request upstream with every edit this change makes to files a sync overwrites (from 1.4, 1.5, 1.8 and 1.9, plus blocking from 2.2 and tool registration by variant from 3.6, added as those land); verify it's open, linked from `mcp-servers/service-graph/README.md`, and that design.md decision 14 records upstream's response
- [ ] 1.12 Document `GRAPH_VARIANT` (including lists), `GRAPH_BLOCK_STEP_BY_STEP`, how to add a variant, `UPSTREAM.json` and the new log fields in `mcp-servers/service-graph/README.md`; verify the README's local run command works with `GRAPH_VARIANT=baseline`
- [ ] 1.13 Document the sync procedure in the same README: copy the files, rewrite `UPSTREAM.json`, run `npm test` (the full suite is the sync check), drop any variant whose data is now upstream and confirm the champion's snapshot is unchanged, then rerun the champion and baselines or keep syncs frozen; verify a dry run of the steps on a scratch branch passes

## 2. Step-by-step blocking

- [ ] 2.1 Add `scripts/list_step_by_steps.ts` that pages through the Search API with `filter_content_store_document_type=step_by_step_nav` and writes `data/step-by-step-paths.json` with `generated_at`; run it and verify the file lists the current step-by-steps (about 42) including `/learn-to-drive-a-car`
- [ ] 2.2 Add a path-normalising matcher and apply blocking in graph tools (drop services and related links whose URL path is listed) when `GRAPH_BLOCK_STEP_BY_STEP=true`; verify tests show a listed URL is withheld when blocked and output equals the 1.3 snapshot when unblocked
- [ ] 2.3 Add an npm script for 2.1 and a README note on when to regenerate the list; verify the script runs from the documented command

## 3. R-WEB tools

- [ ] 3.1 Create `src/web-tools.ts` with `search_govuk` (top 5, numbered title/description/link) copied from the POC's `handleWebSearch`; verify a test with a mocked `fetch` checks the output format and error handling
- [ ] 3.2 Add `fetch_govuk_page` copied from the POC's `handleWebFetch` (10 s timeout, strip scripts/styles/tags, decode entities, collapse whitespace, 6,000 chars); verify tests on a saved GOV.UK HTML fixture and a timeout case
- [ ] 3.3 Add the `WEB_ALLOWED_HOSTS` hostname check (exact and `*.` wildcard, default `gov.uk,*.gov.uk,nidirect.gov.uk`) with manual redirect handling that re-checks each hop; verify tests refuse `gov.uk.example.com` and an off-list redirect, and allow `www.gov.uk`
- [ ] 3.4 Apply step-by-step blocking to both web tools (fetch refuses listed paths; search adds `reject_content_store_document_type=step_by_step_nav`); verify tests for blocked fetch and the search query parameter
- [ ] 3.5 Add the DynamoDB cache (`WEB_CACHE_TABLE`, `WEB_CACHE_RUN_ID`; key `run_id` + normalised request; conditional put; `retrieved_at`; TTL) and 429 back-off up to 5 attempts; verify tests with a stubbed client show one download for two identical requests in a run and a fresh download for a new run ID
- [ ] 3.6 Register tools by variant: `web-only` exposes only the two web tools, `baseline` only graph tools; verify a test lists tools from a server started under each variant
- [ ] 3.7 Document the web tools, their settings and the cache table in the graph server README; verify the documented local `GRAPH_VARIANT=web-only npm run mcp` lists exactly the two tools

## 4. Planner: per-arm prompts and tool-result capture

- [ ] 4.1 Add `pytest` tests under `tests/agent/` for prompt loading, with `agent/app` importable as in the README (`PYTHONPATH`); verify `uv run pytest tests/ -v` collects them
- [ ] 4.2 Read the prompt from `SYSTEM_PROMPT_PATH` (default `./system_prompt.md`) in `agent/app/planner_agent.py` and fail at startup naming a missing path; verify tests for default, override and missing file
- [ ] 4.3 Write `agent/app/prompts/baseline-web.md`: `system_prompt.md` with the graph-tool section replaced by the POC's control instruction and an instruction to cite specific GOV.UK URLs, plan format and style rules unchanged; verify a local run with `MCP_MODE=local`, `GRAPH_VARIANT=web-only` and this prompt returns a plan that validates as `ResultPayload` with `gov_service_url` on each task
- [ ] 4.4 Confirm `agent/Dockerfile` copies `app/prompts/` into the image; verify with `docker build` and `ls /app/app/prompts` in the image
- [ ] 4.5 Document `SYSTEM_PROMPT_PATH` and the prompts folder in the agent section of the README or `AGENTS.md` key environment variables; verify the doc names the default
- [ ] 4.6 Create `agent/app/tool_results.py` (no import-time side effects) with `extract_tool_results(messages, exclude_tool)`, replacing `_extract_tool_trace`: pair `toolUse`/`toolResult` by `toolUseId` in call order; keep `tool_use_id`, `status` and full `input`; join text with `\n`, serialise JSON, `[<type> omitted]` for other content; always emit an entry; add `index` and `result_chars` (design decision 12); verify `tests/agent/test_tool_results.py` on a recorded message list covers ordering, an error result, JSON content, an image placeholder, an empty result, a 120,000-character result kept whole, and exclusion of the structured-output tool
- [ ] 4.7 Add `build_run_stats(usage, summary, model_id, tool_results)` to the same module, with nulls for missing values and `tool_calls_by_name` counted from the list; verify tests for full usage, missing keys and counts matching the list
- [ ] 4.8 Extend `PlannerObservabilityHooks` to record start and end times per `toolUseId` and expose `durations_ms()`, leaving its log lines unchanged; verify a test drives both callbacks with fake events and checks durations and that log calls are unchanged
- [ ] 4.9 In `PlannerAgentRunner.run`, replace `return_trace` with `include_tool_results`: when true, return `tool_results` (durations merged) and `run_stats` on the success, structured-output-failure and no-structured-output paths; take the structured-output tool name from the spec Strands generates for `ResultPayload`; log no full results; verify a test with a stubbed `Agent` checks each path's keys with the flag on and off
- [ ] 4.10 Read `include_tool_results` from the top-level payload in `main.py` and pass it through `run_planner`, accepting only `is True`, and copy the two keys into the reply only then; verify tests on `run_planner` with a stubbed runner for flag absent, `true`, `"yes"` and a key in `user_context` (only `true` adds the keys; the prompt is unchanged in every case), and a local `curl` to `/invocations` with and without the flag

## 5. Arm deployment

- [ ] 5.1 Export the live gateway target's tool schemas to `agentcore/tool-schemas/graph.json` and write `agentcore/tool-schemas/web.json` for the two web tools; verify the graph schema's tool names match `graph-server.ts` registrations
- [ ] 5.2 Create the `sg-exp-web-cache` DynamoDB table (on-demand, TTL on) and the arm Lambda role policy (reuse the existing Lambda role, add the table); verify with `aws dynamodb describe-table`
- [ ] 5.3 Write `scripts/experiments/deploy_arm.sh` (`<arm> --variant --blocked --allowed-hosts --run-id`) that packages once and creates or updates `sg-exp-<arm>` with its environment and prints its ARN; verify running it twice for `baseline` updates one Lambda, and `aws lambda get-function-configuration` shows the settings
- [ ] 5.4 Deploy Lambdas `sg-exp-baseline` (variant `baseline`) and `sg-exp-baseline-web` (variant `web-only`); verify each with a direct `aws lambda invoke` of `list_life_events` / `search_govuk` and the logged variant
- [ ] 5.5 Add gateways `sg-exp-baseline` and `sg-exp-baseline-web` to `agentcore/agentcore.json` (`authorizerType: NONE`, one `lambdaFunctionArn` target named `govuk-graph-lambda-target`), checked against `agentcore/.llm-context/agentcore.ts`; verify `agentcore build` succeeds
- [ ] 5.6 Add runtimes `plannerBaselineGraph` and `plannerBaselineWeb` copying the `planner` runtime's build and env vars plus `SYSTEM_PROMPT_PATH`; `agentcore deploy`, read gateway URLs from `agentcore status`, set `GRAPH_GATEWAY_URL`, deploy again; verify the `planner` and `conversation` runtime ARNs are unchanged, each new runtime returns a plan for one driving profile, and with `include_tool_results: true` the reply also has non-empty `tool_results` and `run_stats`
- [ ] 5.7 Add a smoke test script `scripts/experiments/smoke_arm.sh <arm>` that lists the gateway's tools, compares them with the expected set for the variant, and checks the Lambda's startup log for the variant; verify it passes for both arms and fails when pointed at the wrong variant
- [ ] 5.8 Create `scripts/evaluation/plan-generation/data/experiments/arms.json` with both arms (runtime ARN, variant, blocked, prompt path, image digest, model ID, upstream graph commit from `UPSTREAM.json`); verify the commit matches what each arm's Lambda logs at startup
- [ ] 5.9 Write `scripts/experiments/README.md` covering deploy, the two-pass gateway URL step, smoke test, run ID per run, and teardown (`agentcore remove` runtime and gateway, delete Lambda, build, deploy); verify by deploying and tearing down a throwaway arm `sg-exp-scratch` following only the README
- [ ] 5.10 Look up the documented response size limit for AgentCore `InvokeAgentRuntime` and note it in design.md under Risks, then invoke `plannerBaselineGraph` and `plannerBaselineWeb` with the flag on a heavy having-a-baby profile and a driving profile; verify both replies return within the client timeout and the largest is well under the limit, recording the figures

## 6. Evaluation tooling: arm labels and tool-result storage

- [ ] 6.1 Add `pytest` tests under `tests/evaluation/` for the plan-generation scripts with the package importable; verify they are collected
- [ ] 6.2 Add `--arm` to `metrics.harness generate`: look up `arms.json`, supply the runtime ARN, and store the arm settings under `config.arm`; remove the duplicate `_resume_from`, and refuse resume with a different arm; verify tests for labelled, unlabelled and mismatched-resume cases
- [ ] 6.3 Carry `config.arm` through `harness score` results and `run_app.py --from-plans` output; verify a test generates a small labelled plans fixture and checks both outputs contain the arm
- [ ] 6.4 Update the plan-generation README's harness section with `--arm` and `arms.json`; verify the documented command runs
- [ ] 6.5 Add `include_tool_results=False` to `run_app.call_api`, adding the top-level flag when true; verify a test with a fake client checks the payload with the option on and off, and `run_app.py`'s own output is unchanged
- [ ] 6.6 In `metrics/agent_calls.generate_one`, send the flag, time the successful call only as `response_time_s`, return `tool_results` and `run_stats` with the generation, and mark a reply without `tool_results`; verify tests for a reply with results, an old-runtime reply without them, and a transient failure then success (only the last attempt timed)
- [ ] 6.7 In `metrics/harness._cmd_generate`, write each generation's `<plans stem>.tool-results/<session_id>.json` atomically before adding it, and record `tool_results_file` (relative), `run_stats`, `tool_call_count`, `tool_result_chars` and `response_time_s` in the plan entry; count and warn once about generations without tool results (design decision 13); verify a test with a stubbed `generate_one` on 2 profiles at `-G 2` finds 4 files, the entry fields, paths that resolve after copying the folder, and the old-runtime warning and count
- [ ] 6.8 Add `metrics/tool_results.py` with `load_tool_results(plans_path, generation)`, returning results and stats, `None` when none are recorded, and an error naming a missing or unreadable path; verify tests for the three cases
- [ ] 6.9 Check existing consumers are unaffected: `harness score`, `run_app.py --from-plans`, resume of an existing plans file, and `dashboard.py`; verify scores match for the same plans with and without the new fields, and old generations are kept on resume
- [ ] 6.10 Update README Part 4 with the tool-results folder, the new plan-entry fields, the loader and a size note (tens of MB per full run), and replace the Limits line saying the hosted agent returns only the plan; verify the documented commands run

## 7. Comparison tool

- [ ] 7.1 Define the baseline and champion directory layouts (`data/experiments/baselines/…`, `data/experiments/champions/<step>-<arm>/`) and `meta.json` fields (including the upstream graph commit), with a loader that refuses to pair on differing model ID, prompt hash, plan schema version or upstream graph commit, and on a commit recorded as `unknown`; verify tests with fixture baselines and a fixture champion
- [ ] 7.2 Define `data/experiments/stacks.json` (per experiment: stack, primary measure, guardrails, budget flag and limits, life events) and `margins.json` with a lock step that writes `margins.lock` (SHA-256); verify tests that judging refuses without a lock or with a changed file, and that the output records the hash
- [ ] 7.3 Implement per-profile pairing and a paired bootstrap (10,000 resamples, fixed recorded seed) resampling within each life event, pooled with the two life events weighted equally and reported per life event, weighted and unweighted, over Route 1 (precision, recall, F1, blocked steps), Route 2 (relevance, irrelevant-step rate, contradicted steps, consistency) and budget measures (tokens, response time from stored `run_stats`); verify tests on synthetic data with a known difference recover it within the interval, that a large life event doesn't outweigh a small one, `--single-event`, and left-out profiles reported
- [ ] 7.4 Implement the noise floor from the champion's two runs and the smallest detectable effect (80% power, 95% level), pooled and per life event; verify tests that one run refuses to judge and that a margin below its detectable effect is flagged
- [ ] 7.5 Implement the adoption rules from the arm-comparison spec: Coverage and Right for this person (pooled superiority beyond the noise floor, per-life-event no-harm, guardrail non-inferiority, budget against R-SG); Simplification (non-inferiority on F1 and relevance, no-harm, guardrails, items removed reported); the drift check against R-SG on every pass; judged on blocked runs where present; verify one test per spec scenario, each naming every failed rule
- [ ] 7.6 Implement table output (Markdown and JSON) with challenger, champion, R-SG, R-WEB and an empty R-CHAT column, pooled and per-life-event rows, and blocked/unblocked rows labelled; verify a snapshot test of the table from fixtures
- [ ] 7.7 Document `compare.py`, `stacks.json`, `margins.json` and the baseline and champion layouts in the plan-generation README; verify the documented command runs on the fixtures

## 8. Run the reference baselines

- [ ] 8.1 For each run, set a fresh `--run-id` on `sg-exp-baseline-web`, then generate R-SG twice and R-WEB twice blocked and twice unblocked on driving (car core v6.2, all profiles) with `-G 3`; verify each plans file has `config.arm` (including the upstream graph commit, the same for every run), no failures above the harness's retry limit, and a tool-results file for every generation with no old-runtime warning
- [ ] 8.2 Repeat 8.1 on having a baby (v2, top 38 profiles)
- [ ] 8.3 Score every run by both routes and store under `data/experiments/baselines/<eval set>/<R-SG|R-WEB>/<run-N>[-blocked]/` with `meta.json`; verify `compare.py` loads them all without errors
- [ ] 8.4 Produce the noise floor and smallest-detectable-effect table, pooled and per life event, from an A/A `compare.py` run of R-SG against itself; verify it reports a noise floor and detectable effect for every measure, and add the table to the experiments doc's P0 section
- [ ] 8.5 Write `stacks.json` and `margins.json` from the experiments doc's decisions 7 and 8 as agreed by the team, check each margin against its detectable effect from 8.4, record any widened margin and why, then lock; verify `margins.lock` exists and `compare.py` accepts it

## 9. Integration checks and handover

- [ ] 9.1 Run `compare.py` with R-WEB as a pretend challenger and R-SG as champion, using the Coverage stack; verify the table has every column, pooled and per-life-event rows, R-CHAT empty, the margins hash, and a pass or fail line naming any failed rules
- [ ] 9.2 Run `uv run ruff check .`, `uv run pytest tests/ -v`, and `npm test` in the graph server; verify all pass
- [ ] 9.3 Request access to the GOV.UK Chat vector store from the GOV.UK Chat team (owner, query API, auth, embedding model, network route, snapshot pinning); verify the request is logged in the experiments doc's decisions table with a date
- [ ] 9.4 Tick the P0 "Done when" list in the experiments doc and record the noise floors and any assumptions taken (HTML fetch, adoption on blocked runs, two repeats); verify every box is ticked or has a stated reason

## Workflow follow-up

- Leave `plannerBaselineGraph` and `plannerBaselineWeb` deployed only while experiments need fresh baselines; tear them down with the `scripts/experiments/README.md` steps otherwise.
- The faithfulness metric is a separate change that builds on `load_tool_results`; it is needed before ratchet step 2.
- Archive the change after review.
