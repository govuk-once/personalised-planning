# Tasks

## 1. The skill in the repo

- [ ] 1.1 Copy `~/.claude/skills/life-event-task-list/` to `.claude/skills/life-event-task-list/`; verify `diff -r` between the two shows no differences and `check_lists.py` passes on the repo copy's `examples/tiny-retiring/`
- [ ] 1.2 Move `/tmp/review_xlsx/make_review_xlsx.py` to the skill's `scripts/`, reading the number of runs and the life event from the files rather than assuming learning to drive; verify it rebuilds the learning-to-drive workbook with 40 proposed tasks, 18 disagreements, 54 left-out rows, 60 folded rows and 19 open questions
- [ ] 1.3 List `make_review_xlsx.py` in the skill's "Files in this skill" section, noting that it needs `openpyxl`; verify `check_lists.py` still passes on the example

## 2. Unattended mode in the skill

- [ ] 2.1 Write `reference/run-config.md` describing `run.json` (life event, slug, scope sheet, page store path, extract date and manifest, upstream, runs, models) and add `examples/tiny-retiring/run.json`; verify the example parses and names files that exist
- [ ] 2.2 Add a "Running without a person" section to `SKILL.md` covering: page source from `run.json`, supplied scope sheet treated as confirmed (unanswered decisions marked "assumed"), never asking (record in `review.md` §7 or §8), run count from `run.json`, build scripts in `build/`, and `summary.md` at the end; verify `git diff` on `SKILL.md` shows only added lines
- [ ] 2.3 Add the `summary.md` layout to `reference/review-layout.md` (counts; rows most worth a reviewer's attention; assumed scope decisions; rows resting on memory; pages not opened); verify the layout matches the spec's summary requirement
- [ ] 2.4 Replace the copy in `~/.claude/skills/life-event-task-list/` with the repo copy, so local interactive sessions use the same version; verify `diff -r` shows no differences

## 3. The runner

- [ ] 3.1 Add `tests/groundtruth/` with a synthetic two-page page store, a fully answered scope sheet and a `run.json`, with the runner importable under `uv run pytest`; verify `uv run pytest tests/groundtruth -v` collects the tests
- [ ] 3.2 Create `agent/groundtruth/run.py` with input validation (`run.json` fields, files exist, page store parses, hash matches its manifest) and the environment check (`CLAUDE_CODE_USE_BEDROCK=1`, region, credentials, no `ANTHROPIC_BASE_URL`); verify tests for each failure give status `invalid_input`, exit code 3, and call no model
- [ ] 3.3 Set up the working folder (`/work/<run-id>/` with the inputs and a link to the image's skills folder) and the output folder (`<slug>/<run-id>/`, refusing an existing run id); verify tests for a fresh run id and a clash
- [ ] 3.4 Call `claude -p` with the agreed flags, a turn cap and a time limit, saving `claude-result.json`; verify tests with a fake `claude` executable on `PATH` cover success, a non-zero exit (`agent_error`) and a hang past the limit (`timeout`)
- [ ] 3.5 Add the checks gate: run `check_lists.py`, resume once with its output on failure, check again; verify tests with a fake `claude` and fixture folders cover pass first time, fixed on retry, and still failing (`failed_checks`, exit code 2)
- [ ] 3.6 Build `review.xlsx` on success, write `run-manifest.json` for every status, and copy the working folder to the output folder; verify tests check the manifest fields for a succeeded run and a timed-out run
- [ ] 3.7 Add `--smoke`, which sends one short prompt to each configured model and reports per model id; verify a test with a fake `claude` that fails for one model reports that id and exits non-zero
- [ ] 3.8 Run `uv run ruff check .` and `uv run ruff format .`; verify both are clean

## 4. The container

- [ ] 4.1 Write `agent/Dockerfile.groundtruth`: `python:3.12-slim-trixie`, `nodejs` and `npm`, `@anthropic-ai/claude-code` at the pinned version, `openpyxl`, the skill at `/app/.claude/skills/`, the runner at `/app/groundtruth/`, non-root `agentuser`, entrypoint `run.py`; verify `docker build -f agent/Dockerfile.groundtruth -t ground-truth-runner .` succeeds from the repo root
- [ ] 4.2 Keep `.venv`, `data/`, `temp/` and `node_modules` out of the build context, and the repo's `.claude/settings*.json` out of the image; verify in the image that `claude --version` prints the pinned version, `whoami` prints `agentuser`, and no repo `.claude/settings*.json` is present
- [ ] 4.3 Write `agent/groundtruth/README.md`: building the image, getting credentials with `gds-cli aws <profile> -e`, the input folder layout, the `docker run` command, statuses and exit codes, where outputs go; verify the smoke-test command from the README runs as written

## 5. Test inputs

- [ ] 5.1 Write a script that cuts a 10 to 15 page store from `data/driving_subgraph.json`, starting from `/learn-to-drive-a-car` and the guides it links to, and writes its page-store manifest; verify the page count and hash in the manifest match the file
- [ ] 5.2 Write a page-store manifest by hand for the full `data/driving_subgraph.json` (92 pages, extract date 2026-07-20 marked unconfirmed, SHA-256); verify the runner accepts it
- [ ] 5.3 Lay out `data/ground-truth/inputs/learning-to-drive-small/` and `data/ground-truth/inputs/learning-to-drive/` with `run.json`, the 15 December scope sheet and the page stores; verify the runner's input validation passes on both

## 6. Runs against Bedrock

- [ ] 6.1 Run the smoke test with credentials for the target account; verify both models respond, and record the working model ids in the design's open questions and the README
- [ ] 6.2 Run the small input folder with `runs` set to 2; verify the status is `succeeded`, no `AskUserQuestion` call appears in `claude-result.json`, every source is a `stored_copy`, and `summary.md`, `build/` and `review.xlsx` exist
- [ ] 6.3 Run the full learning-to-drive folder with `runs` set to 3; verify the status is `succeeded`, and compare the counts with the manual run of 15 December 2026 (154 rows, 40 kept), noting large differences as findings
- [ ] 6.4 Record each run's duration and cost from the manifests in `docs/ground-truth-pipeline-design.md`, and answer open questions 2 and 3 there

## 7. Handover

- [ ] 7.1 Run `uv run ruff check .` and `uv run pytest tests/ -v`; verify both pass
- [ ] 7.2 Update `docs/ground-truth-pipeline-design.md` with what phase 1 showed: model ids, time and cost, whether the run was fully unattended, and any change needed before phase 2; verify each phase 1 question in the doc has an answer or a stated reason

## Workflow follow-up

- Phase 2 (a spike runtime made by hand in the console) gets its own change once this one is reviewed.
- Archive the change after review.
