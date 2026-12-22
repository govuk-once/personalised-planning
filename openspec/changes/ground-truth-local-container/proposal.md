# Proposal

## Why

The life-event-task-list skill builds the reference ("ground-truth") task lists that plans are
scored against. Today it only runs by hand, in a local Claude Code session that needs a person
to answer its questions, and its outputs stay on one laptop. `docs/ground-truth-pipeline-design.md`
proposes running it as an automated job in AWS, reached in phases. This change is phase 1: the
same job in a container on a laptop, calling Bedrock, with no AWS resources created.

Phase 1 exists to answer three questions cheaply before any infrastructure work:

- Can our account call Opus 5.5 and Sonnet 5.5 on Bedrock, and with which model ids? Locally,
  Claude Code goes through the licence portal, not Bedrock.
- How long does a run take, and what does it cost?
- Does the skill get through a whole run without asking anyone anything?

## What Changes

- **The skill moves into the repo.** It is copied from `~/.claude/skills/life-event-task-list/`
  to `.claude/skills/life-event-task-list/`, so the image can include it and a run can record
  which version it used. The review workbook script (`make_review_xlsx.py`, now in `/tmp`)
  joins the skill's `scripts/`.
- **The skill gains an unattended mode.** When a `run.json` is in the working folder, the skill
  takes the page source and run count from it, treats the supplied scope sheet as confirmed,
  never asks a question (it records what it would have asked in `review.md` instead), keeps its
  build scripts in `build/`, and ends with a `summary.md`. Without `run.json` it behaves as
  today.
- **A runner script** (`agent/groundtruth/run.py`) validates the inputs, runs the skill with
  headless Claude Code (`claude -p`), then, in code, runs the checks (with one retry), builds
  `review.xlsx`, writes a run manifest and copies the outputs out. A `--smoke` option checks
  model access only.
- **A container** (`agent/Dockerfile.groundtruth`) with Python, Node, a pinned Claude Code CLI,
  the skill and the runner, run as a non-root user, configured for Bedrock by environment
  variables, with inputs and outputs mounted from the laptop.
- **Test inputs**: a small page store cut from `data/driving_subgraph.json`, and page-store
  manifests (extract date, page count, hash) written by hand for phase 1.
- **Three runs**: a smoke test, a small run, and a full learning-to-drive run compared with the
  manual run of 15 December 2026.

No change to the planner, the conversation agent, `agentcore/`, the backend or the frontend.

## Capabilities

### New Capabilities

- `ground-truth/unattended-skill-run`: the skill versioned in the repo, its unattended mode,
  and the review workbook script.
- `ground-truth/local-container-run`: the container and runner that run the skill against
  Bedrock from mounted inputs and produce checked outputs with a run manifest.

### Modified Capabilities

None. There are no existing specs in `openspec/specs/`.

## Impact

- **New files**: `.claude/skills/life-event-task-list/` (copied, plus the unattended-mode
  section and `scripts/make_review_xlsx.py`), `agent/groundtruth/` (runner, README),
  `agent/Dockerfile.groundtruth`, a `.dockerignore` entry, tests under `tests/groundtruth/`.
- **Costs**: Bedrock tokens for the test runs only. No AWS resources are created.
- **Data**: page stores and outputs stay under `data/`, which is gitignored.
- **People**: two choices are taken as proposed and can be changed in review: the runner
  lives in `agent/groundtruth/`, and the image pins the Claude Code version used locally.
  Someone with Bedrock access in the target account runs the smoke test.
