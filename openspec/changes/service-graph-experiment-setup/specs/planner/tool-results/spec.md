# Spec Delta

## Purpose

Lets an evaluation caller see exactly what the planner's tools returned in a run, and what
the run used in tokens and time, so plans can be checked against their sources and arms can
be compared on budget.

## ADDED Requirements

### Requirement: Tool results are returned only when requested
The planner SHALL add `tool_results` and `run_stats` to its output only when the request
payload has a top-level `include_tool_results` set to `true`. If the flag is missing, `false`
or not a boolean, the output SHALL be exactly what it is without this change. The flag SHALL
NOT be read from `user_context`, and SHALL NOT appear in the prompt.

#### Scenario: Flag absent
- **WHEN** the planner is invoked with `situation` and `user_context` only
- **THEN** the output has `plan`, `agent_help` and `timestamp`, and no `tool_results` or
  `run_stats`

#### Scenario: Flag set
- **WHEN** the planner is invoked with `include_tool_results: true`
- **THEN** the output has `plan`, `agent_help` and `timestamp`, as without the flag, plus
  `tool_results` and `run_stats`

#### Scenario: Flag not a boolean
- **WHEN** the planner is invoked with `include_tool_results: "yes"`
- **THEN** the output has no `tool_results` or `run_stats`

#### Scenario: Flag in user_context
- **WHEN** `user_context` has a key `include_tool_results`
- **THEN** it is treated like any other fact, and no tool results are returned

### Requirement: Every tool call is recorded in call order
When requested, `tool_results` SHALL be a list with one entry for each tool call the agent
made during the run, in the order the calls were made. The planner's internal
structured-output call SHALL NOT be included. A run with no tool calls SHALL return an empty
list.

#### Scenario: Several calls
- **WHEN** the agent calls `plan_journey`, then `check_eligibility` twice
- **THEN** `tool_results` has three entries in that order, each with its tool name

#### Scenario: Structured output excluded
- **WHEN** the agent finishes by producing its structured plan
- **THEN** no entry in `tool_results` is for the structured-output tool

#### Scenario: No tool calls
- **WHEN** the agent produces a plan without calling any tool
- **THEN** `tool_results` is `[]`

### Requirement: Each entry holds the full call and full result
Each entry SHALL include the call ID, the tool name, the full arguments, and the status
(`success` or `error`). It SHALL include the result exactly as the model received it, with
nothing truncated, summarised or reparsed. It SHALL also include the result's length in
characters and the call's duration in milliseconds (or null if it couldn't be measured).

#### Scenario: Large result kept whole
- **WHEN** `plan_journey` returns a result of 120,000 characters
- **THEN** the entry's result is all 120,000 characters, and its length field says 120,000

#### Scenario: Failed call
- **WHEN** a tool call returns an error to the model
- **THEN** its entry has status `error` and the error text the model saw as its result

#### Scenario: Structured result content
- **WHEN** a tool result contains JSON content rather than text
- **THEN** the entry's result holds that JSON serialised as text, in the order the content
  items appeared

#### Scenario: Non-text content
- **WHEN** a tool result contains an image or document item
- **THEN** the entry keeps a placeholder naming the content type, so that it's clear content
  was left out

### Requirement: Run statistics are returned with the tool results
When requested, `run_stats` SHALL include:

- input, output, total, cache-read and cache-write tokens for the whole run;
- the number of agent cycles;
- the agent's duration in seconds;
- the number of tool calls for each tool;
- the model ID.

A value that couldn't be measured SHALL be null, not left out.

#### Scenario: Normal run
- **WHEN** a run completes with a plan
- **THEN** `run_stats` has every field, with token counts as whole numbers

#### Scenario: Counts match the list
- **WHEN** `tool_results` has two `plan_journey` entries and one `check_eligibility` entry
- **THEN** `run_stats` counts two calls for `plan_journey` and one for `check_eligibility`

### Requirement: Tool results are returned even without a plan
When requested, `tool_results` and `run_stats` SHALL be returned whenever the agent run
finishes, including when it produces no plan or its structured output fails validation, so
that a failed generation can still be diagnosed.

#### Scenario: No plan produced
- **WHEN** the run finishes but structured output validation fails
- **THEN** the output has `plan: null`, along with the tool results and run statistics
  gathered up to that point

### Requirement: Full tool results are not written to service logs
The planner SHALL NOT write full tool results to its service logs as part of this
capability. They SHALL appear only in the response to a request that asked for them.

#### Scenario: Logging unchanged
- **WHEN** a run is made with `include_tool_results: true`
- **THEN** the planner's log lines for tool calls are the same as those for a run without the
  flag
