# Spec Delta

## Purpose

Keeps the tool results and run statistics from every plan generated for evaluation alongside
the plan, so that faithfulness, budget and leakage measures can be scored on stored runs
later without generating them again.

## ADDED Requirements

### Requirement: Evaluation generation always asks for tool results
`metrics.harness generate` SHALL request tool results on every planner call it makes,
including retries and resumed runs. There SHALL be no option to turn this off.

#### Scenario: Normal generate
- **WHEN** `generate` runs against a planner runtime
- **THEN** every invocation it sends has `include_tool_results: true`

### Requirement: Each generation's tool results are stored in their own file
For each successful generation, `generate` SHALL write the planner's `tool_results` and
`run_stats` to one file per generation, in a folder named after the plans file and next to
it. The file SHALL be named by the generation's session ID. It SHALL be written before the
plans file records the generation.

#### Scenario: Files written
- **WHEN** `generate -o data/runs/x/plans.json -G 3` completes for 2 profiles
- **THEN** a folder next to `plans.json` holds 6 tool-result files, one for each generation's
  session ID

#### Scenario: Interrupted run
- **WHEN** a run is stopped after the first profile's plans are saved
- **THEN** every generation recorded in the plans file has its tool-result file on disk

### Requirement: The plan entry points to its tool results
Each generation in the plans file SHALL record the path to its tool-result file, relative to
the plans file. It SHALL also record:

- the planner's `run_stats`;
- the number of tool calls;
- the total length of the tool results in characters;
- the wall-clock response time the harness measured for the successful attempt.

The plan, situation, context and session ID SHALL be stored as before.

#### Scenario: Entry fields
- **WHEN** a generation succeeds
- **THEN** its entry has `plan`, `situation`, `context`, `session_id`, the tool-result path,
  `run_stats`, the tool call count, the total result length and the response time

#### Scenario: Folder moved together
- **WHEN** the plans file and its tool-result folder are copied to another directory together
- **THEN** each entry's tool-result path still resolves

### Requirement: A planner that returns no tool results is reported, not hidden
If the planner reply has no `tool_results` (for example, a runtime deployed before this
change), `generate` SHALL still save the plan. It SHALL mark the generation as having no tool
results, print a warning naming the runtime, and count such generations in the plans file
config. It SHALL NOT fail the run.

#### Scenario: Old runtime
- **WHEN** `generate` runs against a runtime that ignores the flag
- **THEN** the plans are saved, each generation is marked as having no tool results, and a
  warning is printed once per run

### Requirement: Existing consumers keep working
`score`, the dashboard, `run_app.py --plans`, and resuming SHALL work on plans files with or
without the new fields. Plans files written before this change SHALL load with no tool
results and SHALL NOT be rejected.

#### Scenario: Score a new plans file
- **WHEN** `score` runs on a plans file written after this change
- **THEN** the results match what `score` gives for the same plans without the new fields

#### Scenario: Resume an old plans file
- **WHEN** `generate` resumes a plans file written before this change
- **THEN** existing generations are kept as they are, and only the new ones have tool results

### Requirement: Tool results can be loaded per generation
The evaluation package SHALL provide one way to load a generation's tool results and run
statistics, given a plans file and a generation, that later metrics use instead of reading
the files directly. It SHALL return a clear "no tool results" answer for generations that
have none, and SHALL raise an error naming the path if a recorded file is missing or
unreadable.

#### Scenario: Generation with tool results
- **WHEN** a metric loads the tool results for profile P001, generation 2
- **THEN** it gets that generation's list of tool calls and its run statistics

#### Scenario: Generation from before this change
- **WHEN** a metric loads the tool results for a generation with none recorded
- **THEN** it gets a "no tool results" answer, not an error

#### Scenario: Missing file
- **WHEN** a generation records a tool-result path that doesn't exist
- **THEN** loading fails with an error naming that path
