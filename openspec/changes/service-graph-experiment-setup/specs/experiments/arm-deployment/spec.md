# Spec Delta

## Purpose

Lets the team run each experiment arm as its own deployed planner, with its own graph Lambda,
gateway and prompt, side by side with production and with each other, and remove it cleanly
when the experiment closes.

## ADDED Requirements

### Requirement: Planner prompt chosen by setting
The planner SHALL read its system prompt from the path in `SYSTEM_PROMPT_PATH`. When the
setting is absent it SHALL read `./system_prompt.md`. When the file does not exist the planner
SHALL fail at startup and name the missing path.

#### Scenario: Default prompt
- **WHEN** the planner starts without `SYSTEM_PROMPT_PATH`
- **THEN** it uses `system_prompt.md`, as today

#### Scenario: Arm prompt
- **WHEN** the planner starts with `SYSTEM_PROMPT_PATH=./prompts/baseline-web.md`
- **THEN** it uses that prompt and the plan format is unchanged

#### Scenario: Missing prompt file
- **WHEN** `SYSTEM_PROMPT_PATH` points at a file that does not exist
- **THEN** the planner fails at startup with an error naming the path

### Requirement: R-WEB arm prompt
An arm prompt for R-WEB SHALL keep the normal planner prompt's plan format and style rules,
replace the graph-tool instructions with the POC's web search and fetch instruction, and tell
the planner to cite the specific GOV.UK URLs it used.

#### Scenario: Plans from R-WEB
- **WHEN** the R-WEB arm produces a plan
- **THEN** the plan validates against the same plan schema as R-SG and each task cites a
  GOV.UK URL

### Requirement: One graph Lambda per arm
A deploy script SHALL build the graph server once and create or update a Lambda for a named
arm with that arm's variant, blocking flag and allowed hosts. Running it again for the same
arm SHALL update that Lambda in place.

#### Scenario: New arm
- **WHEN** the script is run for an arm that has no Lambda
- **THEN** a Lambda named for the arm exists with the arm's settings

#### Scenario: Re-running for an existing arm
- **WHEN** the script is run again for the same arm with changed code
- **THEN** the same Lambda is updated, and no second Lambda is created

### Requirement: One gateway and planner runtime per arm
Each arm SHALL have its own gateway, whose single target points at the arm's Lambda and keeps
the target name `govuk-graph-lambda-target`, and its own planner runtime, which uses the
standard planner image and model and points at the arm's gateway and prompt.

#### Scenario: Tool names match the prompt
- **WHEN** an arm's planner lists its tools
- **THEN** the tool names carry the `govuk-graph-lambda-target___` prefix used today

#### Scenario: Arm isolation
- **WHEN** two arms are deployed at once
- **THEN** each arm's planner calls only its own Lambda

### Requirement: Existing runtimes unaffected
Adding or removing an arm SHALL NOT change, replace or redeploy the existing `planner` and
`conversation` runtimes' configuration.

#### Scenario: Deploying an arm
- **WHEN** an arm is added and deployed
- **THEN** the existing `planner` and `conversation` runtimes keep their configuration and ARNs

### Requirement: Arm teardown
There SHALL be a documented way to remove an arm's runtime, gateway and Lambda, after which
none of the arm's resources remain.

#### Scenario: Closing an experiment
- **WHEN** an arm is torn down
- **THEN** its runtime, gateway and Lambda no longer exist and other arms keep working
