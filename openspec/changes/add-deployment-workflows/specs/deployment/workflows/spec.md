# Spec Delta

## Purpose

Describes when GitHub deploys, updates and deletes copies of the service, and what it reports.

## ADDED Requirements

### Requirement: Off until switched on
Each workflow SHALL do nothing until its repository variable is `on`: `MAIN_DEPLOYS`,
`CLONE_DEPLOYS`, `PREVIEW_DEPLOYS` or `STALE_CHECKS`.

#### Scenario: Variable not set
- **WHEN** a workflow's event happens and its variable is not `on`
- **THEN** its job is skipped

### Requirement: Main
A push to `main` SHALL update the `main` and `previews` copies and wait for their websites to
build. It SHALL NOT create a copy that does not exist.

#### Scenario: Copy builds another branch
- **WHEN** the `main` copy builds a branch other than `main`
- **THEN** the run fails and changes nothing

### Requirement: Clone
The Clone workflow SHALL update one existing `clone-*` copy to `main`.

#### Scenario: No such copy
- **WHEN** the named copy does not exist
- **THEN** the run fails and creates nothing

### Requirement: Previews from labels
A pull request labelled `deploy-frontend` or `deploy-everything` SHALL get a preview, updated on
each push. Removing the label or closing the pull request SHALL delete it.

#### Scenario: Labelled
- **WHEN** a label is added
- **THEN** the preview is deployed and the job summary names it

#### Scenario: Closed
- **WHEN** the pull request is closed
- **THEN** its preview is deleted

#### Scenario: Not this pull request's preview
- **WHEN** the stack with the preview's name is a whole copy or builds another branch
- **THEN** the run fails and leaves it alone

### Requirement: Stale copies
A weekly check SHALL report previews not deployed for 7 days and copies whose delete failed. It
SHALL NOT delete anything.

#### Scenario: Stale preview
- **WHEN** a preview was last deployed 7 or more days ago
- **THEN** the run fails and prints the command that deletes it
