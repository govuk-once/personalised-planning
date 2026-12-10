# Spec Delta

## Purpose

Makes experiment results comparable and trustworthy. Every set of plans says which arm made
it, reference baselines are stored once and reused, run-to-run noise is measured, and each
challenger is judged against the current champion by the agreed rules for its stack.

## ADDED Requirements

### Requirement: Plans are labelled by arm
`metrics.harness generate` SHALL accept an `--arm` label. It SHALL record the label in the
plans file config, together with the arm's:

- graph variant (the ordered list given in `GRAPH_VARIANT`);
- blocking flag;
- prompt path;
- web cache run ID (for web arms);
- planner image digest;
- model ID;
- the upstream graph commit, from `UPSTREAM.json` as recorded for the arm.

Scores produced from that plans file, by either scoring route, SHALL carry the same fields.

#### Scenario: Generating for an arm
- **WHEN** plans are generated with `--arm e3-no-related`
- **THEN** the plans file config records `arm: e3-no-related` and the arm's variant, blocking
  flag and prompt path

#### Scenario: Scoring keeps the label
- **WHEN** a labelled plans file is scored by the metrics harness or the answer-key scorer
- **THEN** the results file records the same arm label and arm settings

#### Scenario: No arm given
- **WHEN** plans are generated without `--arm`
- **THEN** the plans file is written as today, with no arm label, and the comparison tool
  can't use it as an arm

### Requirement: Resume refuses a different arm
Resuming a plans file SHALL fail when the requested arm differs from the arm recorded in the
file, as it already does for a different runtime ARN or profiles file.

#### Scenario: Resume with a different arm
- **WHEN** `generate --resume` is run with `--arm r-web` against a file made with `--arm r-sg`
- **THEN** it exits with an error naming both arms

### Requirement: Reference baselines stored and reused
Baseline results SHALL be stored under `data/experiments/baselines/<eval set>/<baseline>/`,
with one directory per repeat and blocking setting, and with the planner image digest and
model ID. The comparison tool SHALL load them, rather than requiring baselines to be rerun
for each experiment.

#### Scenario: Comparing a new arm
- **WHEN** an experiment's arm is compared on driving
- **THEN** the R-SG and R-WEB columns come from the stored driving baselines

#### Scenario: Stale baseline
- **WHEN** a stored baseline's model ID, prompt or plan format differs from the arm's
- **THEN** the comparison tool refuses to compare, and names the field that differs

#### Scenario: Different graph versions
- **WHEN** a challenger and the champion were run on different upstream graph commits
- **THEN** the comparison tool refuses to compare, and names both commits

#### Scenario: Graph version unknown
- **WHEN** a run's upstream graph commit is `unknown`
- **THEN** the comparison tool refuses to use it, and says the graph version wasn't recorded

### Requirement: Challengers are compared with the current champion
The comparison tool SHALL take the current champion as an input: a labelled arm with stored
runs. It SHALL judge adoption against the champion only. R-SG, R-WEB and R-CHAT SHALL be
reported, but SHALL NOT decide adoption, apart from the budget and the drift check.

#### Scenario: First challenger
- **WHEN** the champion is R-SG and the challenger is E3 D1
- **THEN** D1 is judged against the stored R-SG runs

#### Scenario: Later challenger
- **WHEN** E3 D1 has been adopted as the champion and E1 A1 is compared
- **THEN** A1 is judged against D1's runs, and R-SG is shown as a reference column

### Requirement: Noise floor measured for each champion
For every measure, the comparison tool SHALL compute a noise floor from two or more
identical runs of the current champion on the same evaluation set (an A/A comparison). It
SHALL do this pooled and for each life event, weighted and unweighted.

#### Scenario: Two champion runs
- **WHEN** two runs of the champion exist for both life events
- **THEN** the tool reports a noise floor for every measure, pooled and for each life event

#### Scenario: Only one run
- **WHEN** only one run of the champion exists
- **THEN** the tool refuses to judge adoption, and says a second run is needed

### Requirement: Smallest detectable effect reported
From the A/A runs, the comparison tool SHALL report the smallest change it can reliably
detect for each measure, at 80% power and the 95% level, pooled and for each life event. It
SHALL show this next to each measure's margin, so the team can check that the margins can be
tested.

#### Scenario: Margin too small to test
- **WHEN** a guardrail's margin is smaller than its smallest detectable effect
- **THEN** the tool flags that measure as unable to pass non-inferiority at the current
  sample size

### Requirement: Paired, pooled comparison over profiles
The comparison tool SHALL compare a challenger with the champion profile by profile, using a
paired bootstrap that resamples profiles within each life event. It SHALL pool the two life
events with equal weight, and also report each life event alone. It SHALL report results
weighted by profile weight and unweighted. Only profiles present in both runs count.

#### Scenario: Pooled result
- **WHEN** a challenger and the champion were generated from the same driving and having a
  baby profiles
- **THEN** each measure has a pooled mean difference and 95% interval in which the two life
  events count equally, plus one for each life event

#### Scenario: Missing profiles
- **WHEN** some profiles are missing from one run
- **THEN** the tool compares the shared profiles, and reports how many were left out

#### Scenario: One life event only
- **WHEN** an experiment is set to a single life event, as E6 is
- **THEN** the tool judges on that life event alone, with no pooling

### Requirement: Each experiment's stack and margins come from locked files
The comparison tool SHALL read each experiment's stack from a stack file, which gives the
primary measure, the guardrails and whether the budget applies. It SHALL read the margins
from a margins file. It SHALL refuse to judge if the margins file is missing or has changed
since it was locked, and SHALL record the margins file's hash in its output.

#### Scenario: Margins not locked
- **WHEN** no locked margins file exists
- **THEN** the tool reports the measures, but gives no pass or fail, and says that the
  margins must be locked first

#### Scenario: Margins changed after locking
- **WHEN** the margins file's content no longer matches its locked hash
- **THEN** the tool refuses to judge, and names the file

### Requirement: Coverage and Right for this person adoption rule
For a Coverage or Right for this person challenger, the comparison tool SHALL report a pass
only when all of the following are true, and SHALL otherwise name every rule that failed:

- the pooled primary measure improves by more than the noise floor, with a 95% interval
  that excludes zero;
- neither life event's primary measure is worse than the champion's by more than the margin;
- every guardrail passes non-inferiority, pooled;
- tokens and response time are within the budget.

#### Scenario: Clear improvement
- **WHEN** pooled recall improves beyond the noise floor, its interval excludes zero, neither
  life event's recall is worse beyond the margin, every guardrail's worst interval end is
  within its margin, and the budget holds
- **THEN** the challenger is reported as a pass

#### Scenario: Guardrail can't be shown non-inferior
- **WHEN** recall improves, but the worst end of precision's 95% interval is −0.05 and the
  margin is −0.03
- **THEN** the challenger is reported as a fail, naming precision

#### Scenario: One life event harmed
- **WHEN** pooled recall improves, but having a baby's recall falls by more than the margin
- **THEN** the challenger is reported as a fail, naming the no-harm check for having a baby

#### Scenario: Over budget
- **WHEN** a challenger's median tokens per plan are more than the budget allows, measured
  against R-SG
- **THEN** the challenger is reported as a fail, naming the budget

### Requirement: Simplification adoption rule
For a Simplification challenger, the comparison tool SHALL report a pass only when all of
the following are true:

- F1 and relevance each pass non-inferiority against the champion, pooled;
- neither life event is worse beyond the margin on either measure;
- every guardrail passes non-inferiority, pooled.

The number of hand-maintained items removed SHALL be reported with the result.

#### Scenario: Non-inferior
- **WHEN** the F1 margin is −0.03 and the worst end of F1's pooled interval is −0.02, and
  relevance, recall and contradicted steps also pass
- **THEN** the challenger is reported as a pass, with the number of items removed

#### Scenario: Uncertain result
- **WHEN** F1's mean change is 0, but the worst end of its interval is −0.06, and the margin
  is −0.03
- **THEN** the challenger is reported as a fail, noting that more data is needed

### Requirement: Drift checked against R-SG
The comparison tool SHALL also check each of the stack's guardrails for non-inferiority
against R-SG, using the same margins. A challenger that fails this drift check SHALL be
reported as a fail, even if it passes against the champion, so that small allowed losses
can't add up over several steps.

#### Scenario: Drift found
- **WHEN** a challenger passes against the champion, but its precision fails non-inferiority
  against R-SG
- **THEN** the challenger is reported as a fail, naming drift on precision

### Requirement: Blocked runs decide adoption
Where an arm has been run both blocked and unblocked, the comparison tool SHALL judge
adoption on the blocked run, and report the unblocked run alongside it.

#### Scenario: Both runs present
- **WHEN** an arm was run both blocked and unblocked
- **THEN** the table shows both runs, labelled, and the pass or fail comes from the blocked
  run

### Requirement: Results table per experiment
The comparison tool SHALL print one table per experiment, with a column for each of the
challenger, the champion, R-SG, R-WEB and R-CHAT. It SHALL show rows for the pooled result
and for each life event. A baseline with no stored results SHALL appear as an empty column.

#### Scenario: Before R-CHAT exists
- **WHEN** a table is printed, and no R-CHAT results are stored
- **THEN** the R-CHAT column is present and empty, and the pass or fail is unchanged
