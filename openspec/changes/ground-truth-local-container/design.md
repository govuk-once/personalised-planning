# Design

## Context

See proposal.md for why, and `docs/ground-truth-pipeline-design.md` for the whole pipeline. This
document covers phase 1 only, given things as they are today:

- **The skill lives outside the repo.** The edited version is in `~/.claude/skills/life-event-task-list/`
  (`SKILL.md`, `reference/`, `scripts/check_lists.py`, `examples/tiny-retiring/`). An older,
  unedited copy is in `temp/life-event-task-list.zip`. Nothing records which version produced a
  list.
- **The skill stops to ask twice.** Step 1 asks how pages will be read ("Wait for the answer; do
  not fetch any page until you have it"). Step 2 waits for answers to the scope questions, unless
  a scope sheet is supplied, in which case it copies it and skips drafting.
- **Build scripts are written to scratch space.** In the learning-to-drive run the merge, filter
  and shortlist scripts went to `/tmp/ltd_build/`, so a later review run could not rebuild the list.
- **Local Claude Code is not on Bedrock.** `.claude/settings.json` sets `CLAUDE_CODE_USE_BEDROCK=0`,
  an `ANTHROPIC_BASE_URL` for the licence portal, and the default model aliases. If that file
  were copied into the image, its settings would be expected to override the container's.
- **The existing agent images** (`agent/Dockerfile`) use `python:3.12-slim-trixie`, a non-root
  `agentuser` (uid 1000) and `uv`. They have no Node. `docs/agent/agentcore_deployment.md` §3
  records how an earlier Claude SDK image added Node and ran the `claude` binary as non-root with
  `CLAUDE_CODE_USE_BEDROCK=1`.
- **Inputs and outputs are local and gitignored.** `data/driving_subgraph.json` (92 pages,
  extract date 2026-07-20, unconfirmed) and `data/ground-truth/learning-to-drive/` are covered by
  `data/**` in `.gitignore`.
- **The review workbook script** is `/tmp/review_xlsx/make_review_xlsx.py`. It reads a life-event
  folder, uses the majority rule for the Disagreements tab, and takes `--note ROW=TEXT`.

## Goals / Non-Goals

**Goals:**

- One command runs the skill end to end in a container against Bedrock, from a folder of inputs
  to a folder of checked outputs.
- The run is unattended: no question can block it.
- A run records enough to compare it with another run: skill version, Claude Code version, model
  ids, page store hash, times, usage and cost, row counts, check result.
- The same container and runner move to AgentCore in phase 2 without change.

**Non-Goals:**

- S3, an AgentCore runtime, `agentcore.json` changes, IAM, `start_run.py`, notifications.
- The Claude Agent SDK. Phase 1 uses `claude -p`.
- The `apply_review` mode and promoting lists to the eval data.
- Changing how the skill finds, merges or filters tasks.
- Building page stores in the pipeline. `src/utils/build_subgraph.py` is unchanged.

## Decisions

### 1. Copy the skill into the repo, and treat the repo copy as the source

The skill is copied, not symlinked, to `.claude/skills/life-event-task-list/`. From then on the
repo copy is the one that is edited; the copy in `~/.claude/skills/` can be replaced with it. A
project skill in `.claude/skills/` is found by Claude Code when it runs from the repo, and the
same folder is copied into the image.

The run manifest records a SHA-256 hash of the skill folder, plus the git commit when the image
was built from a clean tree.

*Alternative:* keep the skill in `~/.claude/` and copy it in at build time. Rejected: the image
would depend on one person's laptop.

### 2. Unattended mode is triggered by `run.json`, and only adds behaviour

A new "Running without a person" section in `SKILL.md` applies when a `run.json` is in the
working folder. It overrides only the points where the skill would ask or wait, and where it
writes to scratch space:

| Interactive behaviour | Unattended behaviour |
|---|---|
| Step 1 asks how pages will be read | Read `page_store.path` and `page_store.extract_date` from `run.json`; no web fetching |
| Step 2 waits for scope answers | Use the supplied `scope-sheet.md` as confirmed; mark any unanswered decision "assumed" and list it in `review.md` §8 |
| Any other question | Record it in `review.md` §7 (open questions) or §8 (assumptions and limits) and carry on |
| Step 3 uses three runs unless asked | Use `runs` from `run.json` (2 or 3) |
| Build scripts anywhere | Write them to `build/` in the life-event folder |
| Step 9 hands over in chat | Write the same handover to `summary.md` |

Without `run.json`, the skill reads exactly as today: the new section is added text, and no
existing step is reworded.

*Alternative:* put these instructions in the runner's prompt only. Rejected: behaviour would then
depend on who wrote the prompt, and the interactive and unattended modes would drift apart.

`run.json`, documented in `reference/run-config.md`:

```json
{
  "life_event": "learning to drive",
  "slug": "learning-to-drive",
  "scope_sheet": "scope-sheet.md",
  "page_store": {
    "path": "page-store.json",
    "extract_date": "2026-07-20",
    "manifest": "page-store.manifest.json"
  },
  "upstream": null,
  "runs": 3,
  "models": { "main": "<opus id>", "runs": "<sonnet id>" }
}
```

Paths are relative to the input folder.

### 3. Headless Claude Code with explicit tool lists

The runner calls:

```
claude -p "/life-event-task-list <life_event>" \
  --model <models.main> \
  --allowedTools Read,Write,Edit,Glob,Grep,Bash,Task \
  --disallowedTools WebFetch,WebSearch,AskUserQuestion \
  --max-turns <cap> \
  --output-format json
```

It runs in `/work/<run-id>/`, which holds `run.json`, the scope sheet and the page store. Headless
mode has nobody to approve tool use, so the allowed list must cover everything the skill and its
subagents do, and anything else is refused. Disallowing `AskUserQuestion` means a question the
skill tries to ask fails, rather than hanging. Disallowing the web tools enforces "page store
only" for the tools Claude Code controls (a shell command could still reach the network; phase 2
can close that with a VPC).

The subagents' model is set by `ANTHROPIC_DEFAULT_SONNET_MODEL`, because the skill asks for
`model: "sonnet"`.

The JSON output is saved as `claude-result.json`. It gives the final message, the session id, and
usage and cost for the manifest.

*Open:* the turn cap. It is set high for the first runs and tuned from the manifests.

### 4. Checks and workbook run in code, after the agent

The runner, not the agent, decides whether a run passed:

1. Run `check_lists.py <life-event folder>`.
2. If it fails, call `claude -p --resume <session id>` once with the checker's output and an
   instruction to fix the files, then run the checks again.
3. If they still fail, the run's status is `failed_checks`. The outputs are kept.
4. If the checks pass, build `review.xlsx` with `scripts/make_review_xlsx.py`.

*Why:* the agent can believe it has finished when the files are inconsistent. A gate in code gives
every run the same definition of "passed".

### 5. Run manifest and statuses

`run-manifest.json` records:

- `run_id`, `life_event`, `status`, `started_at`, `finished_at`
- `skill_hash` and, if known, `git_commit`
- `claude_code_version`, `models.main`, `models.runs`
- `page_store`: path, `extract_date`, page count, SHA-256 (checked against its manifest when one
  is given)
- `usage` and `cost_usd` from `claude-result.json`, including the resume call if there was one
- `counts`: rows, kept, left out, folded (from `longlist.json`)
- `checks`: passed or failed, attempts, and the last checker output

Statuses and exit codes:

| Status | Exit code | Meaning |
|---|---|---|
| `succeeded` | 0 | Checks passed and the workbook was built |
| `failed_checks` | 2 | The agent finished but the checks still fail after one retry |
| `agent_error` | 1 | `claude -p` exited with an error |
| `timeout` | 1 | The run passed its time limit and was stopped |
| `invalid_input` | 3 | Inputs were missing or inconsistent; no model was called |

Whatever the status, everything written so far is copied to the output folder with the manifest.

### 6. Inputs and outputs are mounted folders

```
docker run --rm \
  -e CLAUDE_CODE_USE_BEDROCK=1 -e AWS_REGION=eu-west-2 \
  -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_SESSION_TOKEN \
  -e ANTHROPIC_MODEL=<opus id> \
  -e ANTHROPIC_DEFAULT_OPUS_MODEL=<opus id> \
  -e ANTHROPIC_DEFAULT_SONNET_MODEL=<sonnet id> \
  -v "$PWD/data/ground-truth/inputs/learning-to-drive:/inputs:ro" \
  -v "$PWD/data/ground-truth/outputs:/outputs" \
  ground-truth-runner
```

Credentials come from `gds-cli aws <profile> -e`, as AGENTS.md describes for the other
containers. The runner writes to `/outputs/<slug>/<run-id>/` and refuses to write into a run id
that already exists. The run id is a UTC timestamp plus a short random suffix.

Phase 2 replaces the two mounts with S3 downloads and uploads; nothing else in the runner changes.

### 7. The image

`agent/Dockerfile.groundtruth`, built from the repo root
(`docker build -f agent/Dockerfile.groundtruth -t ground-truth-runner .`) so it can copy the skill:

- `python:3.12-slim-trixie`, non-root `agentuser` (uid 1000), as in `agent/Dockerfile`.
- `nodejs` and `npm`, then `npm install -g @anthropic-ai/claude-code@<version>`, pinned.
- `openpyxl` for the workbook. The runner and `check_lists.py` otherwise use the standard library.
- Copies `.claude/skills/life-event-task-list/` to `/app/.claude/skills/` and the runner to
  `/app/groundtruth/`. Does not copy `.claude/settings.json` or `settings.local.json`.
- The runner links `/work/<run-id>/.claude/skills` to the image's skills folder, so Claude Code
  finds the skill as a project skill in its working folder.

The repo's `.dockerignore` keeps `.venv`, `data/`, `temp/` and `node_modules` out of the build
context.

### 8. Test page store

A small script cuts a page store of 10 to 15 pages from `data/driving_subgraph.json`: the
`/learn-to-drive-a-car` step-by-step and the guides it links to first (provisional licence,
theory test, driving test). It writes a page-store manifest with the page count and hash. The
small run tests the plumbing and the unattended mode; it is not expected to give a useful list.

Unit tests use a synthetic page store of two or three pages under `tests/groundtruth/fixtures/`,
because `data/` is gitignored.

## Risks / Trade-offs

- [The skill still asks a question, or waits] → `AskUserQuestion` is disallowed, so the run fails
  visibly rather than hanging; the time limit stops anything else that stalls. The small run tests
  this before the full one.
- [The repo's `.claude/settings.json` reaches the container and sends calls to the portal] → It is
  not copied into the image, and the runner checks at start that `CLAUDE_CODE_USE_BEDROCK=1` and
  `ANTHROPIC_BASE_URL` is unset.
- [Opus 5.5 or Sonnet 5.5 is not enabled on Bedrock in the account] → The smoke test finds out
  before any long run. If either is missing, the design doc's open question 2 goes to whoever
  manages the account.
- [Invoking a skill as `/life-event-task-list ...` behaves differently in print mode] → The small
  run checks that the skill loads; the fallback is a prompt that tells the agent to follow
  `.claude/skills/life-event-task-list/SKILL.md`.
- [`Bash` is allowed, so the agent could still reach the network] → Accepted for phase 1 on a
  laptop. Phase 2 can run in a VPC with only Bedrock, S3 and CloudWatch endpoints.
- [Two copies of the skill drift, the repo's and `~/.claude/`'s] → Decision 1 makes the repo copy
  the source; the local copy is replaced with it.
- [A full run costs more than expected] → The small run's manifest gives a first figure before the
  full run.

## Migration Plan

1. Copy the skill into the repo and confirm `check_lists.py` passes on `examples/tiny-retiring/`.
2. Add the unattended-mode section and `run-config.md`, then the workbook script.
3. Build the runner with tests, then the image.
4. Smoke test, small run, full learning-to-drive run.
5. Record the model ids, run time and cost in `docs/ground-truth-pipeline-design.md`.

Rollback: nothing is deployed. The interactive skill is unchanged without `run.json`, and the new
files can be removed.

## Open Questions

- Model ids on Bedrock for Opus 5.5 and Sonnet 5.5 in eu-west-2. To be found by the smoke test.
- The Claude Code version to pin. Proposed: the version in use locally when the image is first
  built.
- Where the runner lives. Proposed: `agent/groundtruth/`. It shares no code with the planner or
  conversation agents, so a top-level `ground-truth/` folder would also work.
- The turn cap and time limit. Proposed: generous first values (a few hours), tuned from the first
  manifests.
- Whether the page store's extract date of 2026-07-20 can be confirmed. Its manifest records it
  as unconfirmed until then.
