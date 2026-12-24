# Spec Delta

## Purpose

Lets one graph server build serve different experiment arms by choosing, at startup, which
transformed copy of the service graph and which content restrictions apply, and records what
each tool call returned so plans can be traced to their inputs.

## ADDED Requirements

### Requirement: Graph variant selected at startup
The graph server SHALL read a `GRAPH_VARIANT` setting once at startup and serve every tool from
the graph that variant produces. When the setting is absent it SHALL use `baseline`, which is
the graph exactly as defined in the graph data.

#### Scenario: No variant set
- **WHEN** the server starts without `GRAPH_VARIANT`
- **THEN** every tool returns the same results as before this change

#### Scenario: Named variant set
- **WHEN** the server starts with `GRAPH_VARIANT` set to a registered variant name
- **THEN** every tool that reads services, links or life events uses that variant's graph

### Requirement: Variants can be combined in order
`GRAPH_VARIANT` SHALL accept a comma-separated list of registered variant names. The server
SHALL apply them in the order given, each to the output of the one before, and the tool set
SHALL be the union of the tools the listed variants register. This lets a challenger run on
top of a champion whose adopted variants aren't yet in the upstream graph.

#### Scenario: Champion plus challenger
- **WHEN** the server starts with `GRAPH_VARIANT=no-related,graph-plus-web`
- **THEN** the graph has the RELATED edges removed, and both the graph tools and the web tools
  are registered

#### Scenario: One unknown name in a list
- **WHEN** the server starts with `GRAPH_VARIANT=no-related,nope`
- **THEN** startup fails with an error naming `nope`

### Requirement: Unknown variant stops startup
The graph server SHALL refuse to start when `GRAPH_VARIANT` names a variant that is not
registered, and SHALL report the unknown name and the registered names.

#### Scenario: Misspelt variant
- **WHEN** the server starts with `GRAPH_VARIANT=basline`
- **THEN** startup fails with an error naming `basline` and listing the valid variant names

### Requirement: Variants do not alter the source graph
Applying a variant SHALL produce a separate copy of the graph. The graph data used by any
other variant, and the graph data file, SHALL be unchanged.

#### Scenario: Variant removes links
- **WHEN** a variant that removes all links is applied
- **THEN** the `baseline` variant still returns the original links

### Requirement: Every graph consumer uses the selected variant
Journey building, service lookup, eligibility evaluation and life event listing SHALL all read
the same selected variant, so no tool mixes the variant with the original graph.

#### Scenario: Eligibility on a variant
- **WHEN** a variant changes a service's eligibility rules and `check_eligibility` is called
- **THEN** the result reflects the variant's rules, not the original ones

### Requirement: Graph version reported at startup
The graph server SHALL report a graph version in its first log entry at startup, together
with the active variant list and blocking flag. The graph version SHALL be the SHA-256 of the
graph data file, as recorded in `UPSTREAM.json`. The upstream commit SHALL also be reported
when `UPSTREAM.json` records one. If `UPSTREAM.json` is missing, the version SHALL be
`unknown`.

#### Scenario: Version recorded
- **WHEN** the server starts with `GRAPH_VARIANT=baseline` and an `UPSTREAM.json` whose graph
  data hash is `sha256:3f9a…`
- **THEN** the first log entry names `sha256:3f9a…`, `baseline` and the blocking flag

#### Scenario: Upstream commit not known
- **WHEN** `UPSTREAM.json` records no upstream commit
- **THEN** the first log entry gives the graph data hash and states that the upstream
  commit is unknown

#### Scenario: No version file
- **WHEN** the server starts and `UPSTREAM.json` is missing
- **THEN** it starts normally, and the first log entry records the graph version as
  `unknown`

### Requirement: Step-by-step blocking
When `GRAPH_BLOCK_STEP_BY_STEP` is `true`, every content tool SHALL withhold GOV.UK
step-by-step pages from its results. When it is absent or `false`, results SHALL be unchanged.
Any other value SHALL stop startup.

#### Scenario: Blocked run
- **WHEN** blocking is on and a tool result would include a URL on the step-by-step path list
- **THEN** that URL, and any content taken from it, is not returned

#### Scenario: Unblocked run
- **WHEN** blocking is off
- **THEN** tool results match the same variant's results without the setting

#### Scenario: Invalid blocking value
- **WHEN** the server starts with `GRAPH_BLOCK_STEP_BY_STEP=yes`
- **THEN** startup fails with an error naming the accepted values

### Requirement: Tool calls are logged with what they returned
Every tool call SHALL emit one structured log entry with the tool name, its arguments, the
service IDs or URLs it returned, the active variant, the blocking flag, the duration and the
trace ID. A failed call SHALL emit an entry with the error instead of the returned items.

#### Scenario: Successful call
- **WHEN** `plan_journey` returns five services
- **THEN** one log entry lists those five service IDs alongside the variant and trace ID

#### Scenario: Failed call
- **WHEN** a tool call throws
- **THEN** one log entry records the tool, arguments, variant, trace ID and error
