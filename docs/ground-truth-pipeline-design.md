# Running the life-event-task-list skill as an automated job

Status: draft for team discussion, 21 December 2026

## Why

The life-event-task-list skill builds the reference ("ground-truth") task list that plans are scored against. Today it runs by hand in a local Claude Code session:
- a run takes an hour or two;
- someone has to be there to answer its questions;
- the outputs stay on one laptop, because `data/ground-truth/` is gitignored.

To build lists for more life events, we want a pipeline. A confirmed scope sheet and a page store go in. A checked long list, shortlist and expert-review workbook come out, with nobody sitting with the session.

## Proposed approach in brief

- **Where it runs:** an AgentCore runtime, `groundtruth`, next to `planner` and `conversation`.
- **How we get there:** in phases. A local container comes first, then a runtime made by hand as a spike, then the AgentCore CLI.
- **Runner:** headless Claude Code (`claude -p`) to start with, moving to the Claude Agent SDK when we need cost tracking, structured progress and a retry when the checks fail.
- **Page store:** built offline with `src/utils/build_subgraph.py`, which needs BigQuery and so Google Cloud credentials, then uploaded to S3.
- **Scope:** people answer the scope questions beforehand, and the scope sheet is an input.

## The pipeline

```
 PEOPLE / OFFLINE                         AWS (eu-west-2)
 ────────────────                         ───────────────
 0. Confirm scope sheet  ─┐
    Build page store      ├─► S3 inputs/ ──► 1. start_run.py ──► 2. AgentCore runtime "groundtruth"
    (+ manifest)         ─┘                    (invoke, returns      a. download inputs
                                                run id at once)      b. Claude Code runs the skill
                                                                        (main agent + 3 subagents)
                                                                     c. deterministic gates:
                                                                        check_lists.py, build review.xlsx
                                                                     d. write manifest, upload outputs
                                                                            │
 5. Experts fill review.xlsx ◄── 4. notify ◄── 3. S3 outputs/<life-event>/<run-id>/
            │
            └─► 6. "apply review" run (same runtime) ──► new version in S3 ──► 7. promote to eval data
```

### Stage 0: prepare the inputs (people, offline)

- **Scope sheet.** `scope-sheet.md`, with every decision in section 7 answered and dated. The skill already supports this: given a scope sheet, it copies it and skips drafting one.
- **Page store.** Built with `src/utils/build_subgraph.py`. Its output path and start page are hard-coded constants today, so the script needs a couple of arguments. Upload it with a `manifest.json` giving:
  - the extract date
  - the page count
  - the start browse page
  - a SHA-256 hash

  The manifest fixes the "extract date unconfirmed" problem from the learning-to-drive run.
- **Run config** (`run.json`):
  - the life event
  - the S3 keys of the scope sheet and page store
  - the model ids
  - the number of independent runs (2 or 3)
  - an optional upstream list

### Stage 1: start a run

- A small `start_run.py` uploads the inputs to `s3://<bucket>/inputs/<run-id>/` and calls `invoke_agent_runtime` with `{run_id, s3_prefix}`. It can reuse the boto3 `bedrock-agentcore` client code in `scripts/evaluation/plan-generation/run_app.py`.
- The runtime replies straight away with `{run_id, status: "started"}`, rather than holding the HTTP call open for the hour or two the run takes.

### Stage 2: the `groundtruth` runtime

**Container.** A new `agent/Dockerfile.groundtruth`:
- **Base:** the same as the existing Dockerfiles: `python:3.12-slim`, a non-root `agentuser`, `PYTHONPATH=/app`, port 8080.
- **Claude Code:** Node plus the Claude Code CLI (later the Agent SDK), following the recipe in `docs/agent/agentcore_deployment.md` §3:
  - install `nodejs npm`
  - make the `claude` binary executable
  - run as non-root
  - set `CLAUDE_CODE_USE_BEDROCK=1`
  - use a Container build
  - add a `.dockerignore`
- **The skill**, copied in at `/app/.claude/skills/life-event-task-list/`.

**Entrypoint.** `BedrockAgentCoreApp` with `@app.entrypoint`, as in `agent/app/main.py`.
- It starts the work as an AgentCore async task, so the session reports itself busy and isn't stopped as idle, then returns.
- It reuses `shared/secrets_manager.load_secrets_into_env`, `shared/log_utils.StructuredLogger` and the OTEL setup.

**Agent call, phases 1 and 2.** Headless Claude Code, run in `/work/<run-id>`:

```
claude -p "/life-event-task-list <life event>" \
  --model <opus id> \
  --allowedTools Read,Write,Edit,Glob,Grep,Bash,Task \
  --disallowedTools WebFetch,WebSearch,AskUserQuestion \
  --output-format json
```

- It's the same harness as the manual runs, so the skill runs unchanged.
- The JSON output gives a final result and token usage for the manifest.

**Agent call, phase 3 onwards.** The Claude Agent SDK's `query()`, with:
- the same tools and limits as above
- `setting_sources=["project"]`, so the skill is found
- a `max_turns` cap
- Opus 5.5 as the main model, and Sonnet 5.5 for the subagents through `ANTHROPIC_DEFAULT_SONNET_MODEL`
- permissions bypassed, which is acceptable because the container is the sandbox

The SDK adds structured progress messages and session resume.

**Progress.** The runtime writes `status.json` to S3 at each skill step, so people can follow a run without reading logs. The steps are: scope copied, runs started, runs back, merged, checks passed.

### Stage 2c: checks in code, not left to the agent

1. **Checks.** Run `check_lists.py <folder>` after the agent finishes.
   - If it fails, resume the session once with the errors.
   - If it still fails, mark the run `failed_checks` and upload what exists anyway.
2. **Workbook.** Build `review.xlsx` with `make_review_xlsx.py`, which would move into the skill's `scripts/`.
3. **Manifest.** Write `run-manifest.json`, recording:
   - the skill version (git commit)
   - the model ids
   - the page store hash
   - start and end times
   - token usage and cost
   - row counts (kept, left out, folded)
   - the check result

### Stages 3 and 4: publish and notify

- **Publish.** Upload the whole folder to `s3://<bucket>/outputs/<life-event>/<run-id>/`. That includes the scope sheet, `runs/`, `longlist.json`, `shortlist.json`, `review.md`, `review.xlsx`, the build scripts and the manifest.
- **Notify.** Start with an SNS email carrying the counts and a link.

### Stages 5 to 7: review and promotion

- **5. Review.** Experts fill in `review.xlsx`, as in the current trial with learning to drive.
- **6. Apply review.** The same runtime runs in an `apply_review` mode. It takes the previous run's outputs and the filled workbook, then follows the skill's step 9:
  - flip marks, recording `decided_by: reviewer`
  - never renumber rows
  - rebuild the lists
  - rerun the checks

  The result is a new version next to the old one, never an overwrite.
- **7. Promote.** An approved version is copied to where `truth.py` scoring reads reference lists (`scripts/evaluation/plan-generation/data/examples_*`).

## Changes the skill needs to run without a person

These are small, and could be one "Running without a person" section in `SKILL.md`:
- **Version it in the repo.** Move the skill to `.claude/skills/life-event-task-list/`. Today it lives only in `~/.claude/skills/` and an older zip in `temp/`, so neither the image nor the manifest can say which version ran.
- **Read inputs from `run.json`** instead of asking for the page source (step 1) and waiting for scope answers (step 2).
- **Never ask; record instead.** Anything the skill would have asked goes into `review.md` §7 (open questions) or §8 (assumptions and limits), and the run carries on.
- **Keep the build scripts.** Write the merge and filter scripts into the output folder (for example `build/`). In the learning-to-drive run they went to `/tmp/ltd_build/`, so a later "apply review" run couldn't have rebuilt the list.
- **Finish with a summary file.** Write the step 9 handover to `summary.md` instead of a chat message.
- **Log automatic re-sends.** Sending a run round again, as happened with run-a, stays allowed, but it's recorded in `review.md` §8.

## Infrastructure changes (`agentcore/`, schema-first)

- **New runtime in `agentcore.json`:** `groundtruth`, with:
  - a Container build using `Dockerfile.groundtruth`
  - the HTTP protocol
  - env vars for `CLAUDE_CODE_USE_BEDROCK=1`, the model ids and the bucket name

  Then run `agentcore build` and `agentcore deploy`.
- **S3 bucket and grants** through the hook already in `agentcore/cdk/lib/cdk-stack.ts`, which has a commented example of granting a runtime access to a resource. We need to confirm this file is meant to be edited, given the "never edit generated CDK" rule in AGENTS.md.
- **IAM.** `bedrock:InvokeModel*` on the Opus 5.5 and Sonnet 5.5 EU inference profiles.
- **Network.** Start with `PUBLIC`, like the other runtimes. Later, a `VPC` with only Bedrock, S3 and CloudWatch endpoints would *enforce* "page store only, no web access". Today the skill only asks for it.

## Trade-offs

**Why Claude Code (`claude -p`, then the Agent SDK) rather than Strands**
- **For:** the skill depends on Claude Code features: skill loading, `Task` subagents with a model override, and file and shell tools. With the same harness it runs unchanged, so automated runs can be compared with the manual runs already reviewed.
- **Against:**
  - the image needs Node, the `claude` binary and a non-root user
  - the team has less experience with it
  - its telemetry is separate from the other agents'
- **Strands** would give one framework across all agents, but the skill would have to be ported and validated again.

**Why `claude -p` first and the SDK later**
- **`claude -p`** is one command, so it's the fastest way to try the idea.
- **The SDK** adds structured messages, token use and cost, hooks, and session resume. Resume is what the one-retry checks repair needs.

**Why a runtime made by hand before the CLI**
- **For:** it's fast. The console also exposes session lifetime settings that this repo's `agentcore.json` schema doesn't have.
- **Against:**
  - it breaks the schema-first rule in AGENTS.md
  - it can't be rebuilt from the repo
  - it needs tagging and cleaning up

  So it's only a spike. Once it works, it moves into `agentcore.json`.

**A later option:** move the orchestration into code. The code would start the three runs itself, then call a merge-and-filter agent. That's more predictable, but it changes how the skill works.

## Rollout in phases

1. **A local container against Bedrock.**
   - Build `Dockerfile.groundtruth` and `docker run` it with credentials from `gds-cli aws <profile> -e` and `CLAUDE_CODE_USE_BEDROCK=1`.
   - Mount the scope sheet, the page store and an output folder; there's no S3 yet. The container runs `claude -p`.
   - **This answers:** whether we can call Opus 5.5 and Sonnet 5.5 on Bedrock and with which ids, how long a run takes and what it costs, and whether the skill gets through a run without asking anything.
   - **Cost:** no new AWS resources.
2. **A spike runtime made by hand in the console.**
   - Push the same image to ECR (I believe AgentCore needs `linux/arm64` images), and create the runtime with a role, a bucket and env vars. Tag everything as a spike.
   - **This answers:** whether a 1 to 2 hour session stays alive, and which lifecycle settings it needs.
   - Delete it after phase 3.
3. **Schema-first deployment.**
   - Add the `groundtruth` runtime to `agentcore.json`, and the bucket and grants through `cdk-stack.ts`. Deploy with `agentcore deploy`.
   - Add `start_run.py`, status updates and notification.
   - Move the runner to the Agent SDK.
4. **The review loop:** the `apply_review` mode, and promoting a list to the eval data.

## Open questions

1. **Session lifetime.** `AgentEnvSpec` in `agentcore/.llm-context/agentcore.ts` has no field for idle timeout or maximum session length, so the runtime gets AgentCore's defaults. My understanding, not yet checked, is a 15-minute idle timeout and an 8-hour maximum. The async-task pattern should keep a 1 to 2 hour run alive, but we need to test it. If it doesn't hold, ECS Fargate is the fallback, with the same container and stages.
2. **Model access on Bedrock.** Locally, Claude Code goes through the licence portal, not Bedrock (`CLAUDE_CODE_USE_BEDROCK=0` in `.claude/settings.json`). We need to confirm that our AWS account has Opus 5.5 and Sonnet 5.5 enabled in eu-west-2, and find their exact ids.
3. **Cost and duration per run.** Unknown until we measure a run. The manifest records both, and a monthly budget alarm would be sensible.
4. **Stability.** Two runs on the same inputs will differ. Is it worth running one life event twice, to see how much the kept list moves?
5. **Promotion.** Who promotes a list to the eval data, and on what sign-off?
6. **Page store refresh.** Do we rebuild it for each run, or reuse one dated extract per life event until someone refreshes it?

## How we'd check it works

1. **Locally (phase 1).** Run the container with a tiny page store and the skill's `examples/tiny-retiring` scope. Check that:
   - the outputs land in the mounted folder
   - `claude -p` finishes without asking anything
   - the checks pass and the workbook builds
2. **Deployed, a short run.** Confirm the async task survives past 15 minutes and `status.json` keeps updating.
3. **Deployed, learning to drive.** Run it with the scope sheet and `driving_subgraph.json` used in the manual run.
   - The checks should pass and the workbook should build.
   - Compare the counts with the manual run (154 rows, 40 kept). They won't match exactly; large differences are a finding.
4. **Apply review.** Feed in a workbook with two or three flipped marks. Confirm that the new version:
   - has `decided_by: reviewer` on those rows
   - keeps the row ids unchanged
   - passes the checks
