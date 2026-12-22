# Spec Delta

## Purpose

Lets the life-event-task-list skill run from start to finish without a person, from a run
config and a confirmed scope sheet, while keeping its interactive behaviour unchanged, and
makes the version that ran traceable.

## ADDED Requirements

### Requirement: Skill versioned in the repo
The skill SHALL live at `.claude/skills/life-event-task-list/` in the repo, with its
`SKILL.md`, `reference/`, `scripts/` and `examples/`. The container image and the run manifest
SHALL use this copy.

#### Scenario: Example still passes
- **WHEN** `check_lists.py` is run on the repo copy's `examples/tiny-retiring/`
- **THEN** the checks pass

#### Scenario: Version recorded
- **WHEN** a run finishes
- **THEN** its manifest records a hash of the skill folder that ran

### Requirement: Unattended mode triggered by a run config
When a `run.json` is in the working folder, the skill SHALL run in unattended mode. Without
`run.json`, it SHALL behave as it does today.

#### Scenario: Run config present
- **WHEN** the skill starts in a folder that holds `run.json`
- **THEN** it follows the "Running without a person" section

#### Scenario: No run config
- **WHEN** the skill starts in a folder with no `run.json`
- **THEN** it asks how pages will be read and waits for scope answers, as today

### Requirement: Page source taken from the run config
In unattended mode the skill SHALL read the page store's path and extract date from `run.json`,
pass them to every independent run, record them on the scope sheet, and not fetch pages from
the web.

#### Scenario: Page store given
- **WHEN** `run.json` names a page store and its extract date
- **THEN** every source in the outputs is a `stored_copy` of that page store with that date

### Requirement: Supplied scope sheet treated as confirmed
In unattended mode the skill SHALL use the supplied `scope-sheet.md` without waiting for
answers. Any decision in its section 7 with no recorded answer SHALL be marked "assumed" and
listed in `review.md` under assumptions and limits.

#### Scenario: Fully answered scope sheet
- **WHEN** every decision on the scope sheet has an answer
- **THEN** the skill goes straight to the independent runs and `review.md` lists no assumed
  scope decisions

#### Scenario: Unanswered decision
- **WHEN** a decision on the scope sheet has no answer
- **THEN** the skill uses the sheet's proposal, marks it "assumed", and lists it in `review.md`

### Requirement: No questions in unattended mode
In unattended mode the skill SHALL NOT ask a question or wait for input. Anything it would have
asked SHALL be recorded in `review.md` under open questions or under assumptions and limits, and
the run SHALL continue.

#### Scenario: A choice the skill would normally put to the person
- **WHEN** the skill meets a choice it would ask about in an interactive session
- **THEN** it makes its proposed choice, records the choice and the question in `review.md`, and
  carries on

### Requirement: Run count from the run config
In unattended mode the skill SHALL start the number of independent runs given by `runs` in
`run.json`, which SHALL be 2 or 3.

#### Scenario: Two runs requested
- **WHEN** `run.json` sets `runs` to 2
- **THEN** the skill starts run-a and run-b only, and `longlist.json` records two runs

### Requirement: Build scripts kept with the outputs
In unattended mode the skill SHALL write any scripts it uses to merge runs, apply marks or
build the shortlist to `build/` in the life-event folder.

#### Scenario: Rebuilding later
- **WHEN** a later session needs to change marks and rebuild
- **THEN** the scripts it needs are in the life-event folder's `build/`, not in scratch space

### Requirement: Summary file at the end
In unattended mode the skill SHALL end by writing `summary.md` with the handover it would give
in chat: counts of rows kept, left out and folded; the rows most worth a reviewer's attention;
assumed scope decisions; rows resting on memory; and pages it could not open.

#### Scenario: Run finishes
- **WHEN** the skill finishes in unattended mode
- **THEN** `summary.md` exists in the life-event folder with those sections

### Requirement: Review workbook script in the skill
The skill SHALL include `scripts/make_review_xlsx.py`, which builds `review.xlsx` from a
life-event folder with the tabs Read me, Proposed list, Disagreements, Left out, Folded, Open
questions, Missing tasks and About the skill. The Disagreements tab SHALL list only rows where
a majority of the runs go against the final mark.

#### Scenario: Learning-to-drive folder
- **WHEN** the script is run on the learning-to-drive folder of 15 December 2026
- **THEN** the tabs have 40 proposed tasks, 18 disagreements, 54 left-out rows, 60 folded rows
  and 19 open questions

#### Scenario: Notes on rows
- **WHEN** the script is given `--note L003=<text>`
- **THEN** the Disagreements tab shows that text before row L003's reason
