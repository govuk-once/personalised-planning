# Tasks

## 1. Graph variants in the graph server

- [ ] 1.1 Add a `test` script to `mcp-servers/service-graph/package.json` using `node --test` with `tsx` (`node --import tsx --test 'src/**/*.test.ts'`); verify `npm test` runs and reports zero tests
- [ ] 1.2 Add a baseline snapshot test that calls each graph tool's underlying function (`list_life_events`, `plan_journey` for driving and having a baby, `get_service`, `check_eligibility`, `get_required_information`) and stores the output as a fixture; verify it passes on the current code before any refactor
- [ ] 1.3 Create `src/graph-variants.ts` with the variant registry, `baseline` (identity) and `web-only` entries, `getGraph()` (deep copy + apply, memoised) and settings validation for `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`; verify unit tests cover default, named, unknown-name and invalid-blocking-value cases, and that applying a variant leaves `graph-data.ts` objects unchanged
- [ ] 1.4 Switch `graph-engine.ts` (memoising the adjacency build), `rules.ts` and `graph-server.ts` from `graph-data.js` to `getGraph()`, and call validation at server startup; leave `dump-graph.ts` on the source graph; verify the 1.2 snapshot test still passes and `grep "from './graph-data.js'"` shows only type imports and `dump-graph.ts`
- [ ] 1.5 Add a test variant that changes one service's eligibility rule and verify `check_eligibility` and `plan_journey` both reflect it (spec: every graph consumer uses the selected variant)
- [ ] 1.6 Pass arm settings to the child process in `lambda-handler.ts` (`env` in `serverParams`, merged over the default environment) and log the variant and blocking flag the child received at startup; verify by running the built handler locally with `GRAPH_VARIANT=web-only` and checking the startup log line
- [ ] 1.7 Add `logToolCall` to `tool-log.ts` (writes to stderr) and call it from every tool with the returned service IDs or URLs, variant, blocking flag and trace ID; log failures with the error; verify a test captures one entry per call with those fields
- [ ] 1.8 Document `GRAPH_VARIANT`, `GRAPH_BLOCK_STEP_BY_STEP`, how to add a variant, and the new log fields in `mcp-servers/service-graph/README.md`; verify the README's local run command works with `GRAPH_VARIANT=baseline`

## 2. Step-by-step blocking

- [ ] 2.1 Add `scripts/list_step_by_steps.ts` that pages through the Search API with `filter_content_store_document_type=step_by_step_nav` and writes `data/step-by-step-paths.json` with `generated_at`; run it and verify the file lists the current step-by-steps (about 42) including `/learn-to-drive-a-car`
- [ ] 2.2 Add a path-normalising matcher and apply blocking in graph tools (drop services and related links whose URL path is listed) when `GRAPH_BLOCK_STEP_BY_STEP=true`; verify tests show a listed URL is withheld when blocked and output equals the 1.2 snapshot when unblocked
- [ ] 2.3 Add an npm script for 2.1 and a README note on when to regenerate the list; verify the script runs from the documented command

## 3. R-WEB tools

- [ ] 3.1 Create `src/web-tools.ts` with `search_govuk` (top 5, numbered title/description/link) copied from the POC's `handleWebSearch`; verify a test with a mocked `fetch` checks the output format and error handling
- [ ] 3.2 Add `fetch_govuk_page` copied from the POC's `handleWebFetch` (10 s timeout, strip scripts/styles/tags, decode entities, collapse whitespace, 6,000 chars); verify tests on a saved GOV.UK HTML fixture and a timeout case
- [ ] 3.3 Add the `WEB_ALLOWED_HOSTS` hostname check (exact and `*.` wildcard, default `gov.uk,*.gov.uk,nidirect.gov.uk`) with manual redirect handling that re-checks each hop; verify tests refuse `gov.uk.example.com` and an off-list redirect, and allow `www.gov.uk`
- [ ] 3.4 Apply step-by-step blocking to both web tools (fetch refuses listed paths; search adds `reject_content_store_document_type=step_by_step_nav`); verify tests for blocked fetch and the search query parameter
- [ ] 3.5 Add the DynamoDB cache (`WEB_CACHE_TABLE`, `WEB_CACHE_RUN_ID`; key `run_id` + normalised request; conditional put; `retrieved_at`; TTL) and 429 back-off up to 5 attempts; verify tests with a stubbed client show one download for two identical requests in a run and a fresh download for a new run ID
- [ ] 3.6 Register tools by variant: `web-only` exposes only the two web tools, `baseline` only graph tools; verify a test lists tools from a server started under each variant
- [ ] 3.7 Document the web tools, their settings and the cache table in the graph server README; verify the documented local `GRAPH_VARIANT=web-only npm run mcp` lists exactly the two tools

## 4. Per-arm planner prompts

- [ ] 4.1 Add `pytest` tests under `tests/agent/` for prompt loading, with `agent/app` importable as in the README (`PYTHONPATH`); verify `uv run pytest tests/ -v` collects them
- [ ] 4.2 Read the prompt from `SYSTEM_PROMPT_PATH` (default `./system_prompt.md`) in `agent/app/planner_agent.py` and fail at startup naming a missing path; verify tests for default, override and missing file
- [ ] 4.3 Write `agent/app/prompts/baseline-web.md`: `system_prompt.md` with the graph-tool section replaced by the POC's control instruction and an instruction to cite specific GOV.UK URLs, plan format and style rules unchanged; verify a local run with `MCP_MODE=local`, `GRAPH_VARIANT=web-only` and this prompt returns a plan that validates as `ResultPayload` with `gov_service_url` on each task
- [ ] 4.4 Confirm `agent/Dockerfile` copies `app/prompts/` into the image; verify with `docker build` and `ls /app/app/prompts` in the image
- [ ] 4.5 Document `SYSTEM_PROMPT_PATH` and the prompts folder in the agent section of the README or `AGENTS.md` key environment variables; verify the doc names the default

## 5. Arm deployment

- [ ] 5.1 Export the live gateway target's tool schemas to `agentcore/tool-schemas/graph.json` and write `agentcore/tool-schemas/web.json` for the two web tools; verify the graph schema's tool names match `graph-server.ts` registrations
- [ ] 5.2 Create the `sg-exp-web-cache` DynamoDB table (on-demand, TTL on) and the arm Lambda role policy (reuse the existing Lambda role, add the table); verify with `aws dynamodb describe-table`
- [ ] 5.3 Write `scripts/experiments/deploy_arm.sh` (`<arm> --variant --blocked --allowed-hosts --run-id`) that packages once and creates or updates `sg-exp-<arm>` with its environment and prints its ARN; verify running it twice for `baseline` updates one Lambda, and `aws lambda get-function-configuration` shows the settings
- [ ] 5.4 Deploy Lambdas `sg-exp-baseline` (variant `baseline`) and `sg-exp-baseline-web` (variant `web-only`); verify each with a direct `aws lambda invoke` of `list_life_events` / `search_govuk` and the logged variant
- [ ] 5.5 Add gateways `sg-exp-baseline` and `sg-exp-baseline-web` to `agentcore/agentcore.json` (`authorizerType: NONE`, one `lambdaFunctionArn` target named `govuk-graph-lambda-target`), checked against `agentcore/.llm-context/agentcore.ts`; verify `agentcore build` succeeds
- [ ] 5.6 Add runtimes `plannerBaselineGraph` and `plannerBaselineWeb` copying the `planner` runtime's build and env vars plus `SYSTEM_PROMPT_PATH`; `agentcore deploy`, read gateway URLs from `agentcore status`, set `GRAPH_GATEWAY_URL`, deploy again; verify the `planner` and `conversation` runtime ARNs are unchanged and each new runtime returns a plan for one driving profile
- [ ] 5.7 Add a smoke test script `scripts/experiments/smoke_arm.sh <arm>` that lists the gateway's tools, compares them with the expected set for the variant, and checks the Lambda's startup log for the variant; verify it passes for both arms and fails when pointed at the wrong variant
- [ ] 5.8 Create `scripts/evaluation/plan-generation/data/experiments/arms.json` with both arms (runtime ARN, variant, blocked, prompt path, image digest, model ID)
- [ ] 5.9 Write `scripts/experiments/README.md` covering deploy, the two-pass gateway URL step, smoke test, run ID per run, and teardown (`agentcore remove` runtime and gateway, delete Lambda, build, deploy); verify by deploying and tearing down a throwaway arm `sg-exp-scratch` following only the README

## 6. Arm labelling in the evaluation tooling

- [ ] 6.1 Add `pytest` tests under `tests/evaluation/` for the plan-generation scripts with the package importable; verify they are collected
- [ ] 6.2 Add `--arm` to `metrics.harness generate`: look up `arms.json`, supply the runtime ARN, and store the arm settings under `config.arm`; remove the duplicate `_resume_from`, and refuse resume with a different arm; verify tests for labelled, unlabelled and mismatched-resume cases
- [ ] 6.3 Carry `config.arm` through `harness score` results and `run_app.py --from-plans` output; verify a test generates a small labelled plans fixture and checks both outputs contain the arm
- [ ] 6.4 Update the plan-generation README's harness section with `--arm` and `arms.json`; verify the documented command runs

## 7. Comparison tool

- [ ] 7.1 Define the baseline directory layout and `meta.json` fields, with a loader that refuses to pair on differing model ID, prompt hash or plan schema version; verify tests with fixture baselines
- [ ] 7.2 Implement per-profile pairing and a paired bootstrap (10,000 resamples, fixed recorded seed), weighted and unweighted, over Route 1 (precision, recall, F1, blocked steps) and Route 2 (relevance, consistency) measures; verify tests on synthetic data with a known difference recover it within the interval and report left-out profiles
- [ ] 7.3 Implement the noise floor from R-SG repeats and the adoption rule (superiority and non-inferiority with a pre-set margin), judging on blocked runs where present; verify tests for pass, fail-with-regression naming the measure, non-inferiority, and refusal with one repeat
- [ ] 7.4 Implement table output (Markdown and JSON) with arm, R-SG, R-WEB and an empty R-CHAT column, blocked/unblocked rows labelled; verify a snapshot test of the table from fixtures
- [ ] 7.5 Document `compare.py` and the baselines layout in the plan-generation README; verify the documented command runs on the fixtures

## 8. Run the reference baselines

- [ ] 8.1 For each run, set a fresh `--run-id` on `sg-exp-baseline-web`, then generate R-SG twice and R-WEB twice blocked and twice unblocked on driving (car core v6.2, all profiles) with `-G 3`; verify each plans file has `config.arm` and no failures above the harness's retry limit
- [ ] 8.2 Repeat 8.1 on having a baby (v2, top 38 profiles)
- [ ] 8.3 Score every run by both routes and store under `data/experiments/baselines/<eval set>/<R-SG|R-WEB>/<run-N>[-blocked]/` with `meta.json`; verify `compare.py` loads them all without errors
- [ ] 8.4 Produce the noise floor table for both evaluation sets and an A/A `compare.py` run of R-SG against itself; verify it reports a pass/fail of "no difference" and a noise floor for every measure, and add the table to the experiments doc's P0 section

## 9. Integration checks and handover

- [ ] 9.1 Run `compare.py` with R-WEB as a pretend arm against R-SG on both evaluation sets; verify the table has every column, R-CHAT empty, and a pass or fail line
- [ ] 9.2 Run `uv run ruff check .`, `uv run pytest tests/ -v`, and `npm test` in the graph server; verify all pass
- [ ] 9.3 Request access to the GOV.UK Chat vector store from the GOV.UK Chat team (owner, query API, auth, embedding model, network route, snapshot pinning); verify the request is logged in the experiments doc's decisions table with a date
- [ ] 9.4 Tick the P0 "Done when" list in the experiments doc and record the noise floors and any assumptions taken (HTML fetch, adoption on blocked runs, two repeats); verify every box is ticked or has a stated reason

## Workflow follow-up

- Leave `plannerBaselineGraph` and `plannerBaselineWeb` deployed only while experiments need fresh baselines; tear them down with the `scripts/experiments/README.md` steps otherwise.
- Archive the change after review.
