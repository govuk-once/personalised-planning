# Spec Delta

## Purpose

Makes experiment results comparable and trustworthy: every set of plans says which arm made
it, reference baselines are stored once and reused, run-to-run noise is measured, and an arm
is judged against the current service graph (R-SG) by one agreed rule.

## ADDED Requirements

### Requirement: Plans are labelled by arm
`metrics.harness generate` SHALL accept an `--arm` label and record it in the plans file
config together with the arm's graph variant, blocking flag, prompt path, web cache run ID
(for web arms), planner image digest and model ID. Scores produced from that plans file, by
either scoring route, SHALL carry the same fields.

#### Scenario: Generating for an arm
- **WHEN** plans are generated with `--arm e3-no-related`
- **THEN** the plans file config records `arm: e3-no-related` and the arm's variant, blocking flag
  and prompt path

#### Scenario: Scoring keeps the label
- **WHEN** a labelled plans file is scored by the metrics harness or the answer-key scorer
- **THEN** the results file records the same arm label and arm settings

#### Scenario: No arm given
- **WHEN** plans are generated without `--arm`
- **THEN** the plans file is written as today, with no arm label, and cannot be used by the
  comparison tool as an arm

### Requirement: Resume refuses a different arm
Resuming a plans file SHALL fail when the requested arm differs from the arm recorded in the
file, as it already does for a different runtime ARN or profiles file.

#### Scenario: Resume with a different arm
- **WHEN** `generate --resume` is run with `--arm r-web` against a file made with `--arm r-sg`
- **THEN** it exits with an error naming both arms

### Requirement: Reference baselines stored and reused
Baseline results SHALL be stored under `data/experiments/baselines/<eval set>/<baseline>/`,
one directory per repeat and blocking setting, with the planner image digest and model ID.
The comparison tool SHALL load them rather than requiring baselines to be rerun per
experiment.

#### Scenario: Comparing a new arm
- **WHEN** an experiment's arm is compared on driving
- **THEN** the R-SG and R-WEB columns come from the stored driving baselines

#### Scenario: Stale baseline
- **WHEN** a stored baseline's model ID, prompt or plan format differs from the arm's
- **THEN** the comparison tool refuses to compare and names the field that differs

### Requirement: Noise floor measured per measure
The comparison tool SHALL compute, for every measure, the noise floor from two or more
identical R-SG runs (an A/A comparison) on the same evaluation set, weighted and unweighted.

#### Scenario: Two R-SG repeats
- **WHEN** two R-SG runs exist for an evaluation set
- **THEN** the tool reports a noise floor for every measure on that set

#### Scenario: Only one repeat
- **WHEN** only one R-SG run exists
- **THEN** the tool refuses to judge adoption and says a second repeat is needed

### Requirement: Paired comparison over profiles
The comparison tool SHALL compare an arm with R-SG profile by profile, using a paired
bootstrap over profiles that gives the mean difference and a 95% confidence interval per
measure, weighted by profile weight and unweighted. Only profiles present in both runs count.

#### Scenario: Matching profiles
- **WHEN** an arm and R-SG were generated from the same profiles
- **THEN** each measure has a mean difference and a 95% interval, weighted and unweighted

#### Scenario: Missing profiles
- **WHEN** some profiles are missing from one run
- **THEN** the tool compares the shared profiles and reports how many were left out

### Requirement: Adoption judged against R-SG
An arm SHALL pass when its main measure improves on R-SG by more than the noise floor, the
95% interval excludes zero, and no other measure is worse by more than its noise floor.
Non-inferiority experiments SHALL instead pass when no measure's interval falls below a margin
given before the run.

#### Scenario: Clear improvement
- **WHEN** recall improves beyond the noise floor, its interval excludes zero, and no other
  measure worsens beyond its noise floor
- **THEN** the arm is reported as a pass

#### Scenario: Improvement with a regression
- **WHEN** recall improves but precision falls by more than its noise floor
- **THEN** the arm is reported as a fail, naming precision

#### Scenario: Non-inferiority
- **WHEN** a non-inferiority margin of −0.03 F1 is given and the F1 interval's lower bound is
  −0.02
- **THEN** the arm is reported as a pass on F1

### Requirement: Results table per experiment
The comparison tool SHALL print one table per experiment and evaluation set, with a column for
each arm, R-SG, R-WEB and R-CHAT. A baseline with no stored results SHALL appear as an empty
column. R-WEB and R-CHAT SHALL be reported but SHALL NOT affect pass or fail.

#### Scenario: Before R-CHAT exists
- **WHEN** a table is printed and no R-CHAT results are stored
- **THEN** the R-CHAT column is present and empty, and the pass or fail is unchanged

#### Scenario: Blocked and unblocked runs
- **WHEN** an arm was run both blocked and unblocked
- **THEN** the table shows both, labelled, and judges adoption on the blocked run
