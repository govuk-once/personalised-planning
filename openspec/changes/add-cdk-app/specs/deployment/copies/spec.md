# Spec Delta

## Purpose

Describes how one command makes, updates and deletes a whole, separate copy of the service.

## ADDED Requirements

### Requirement: One command per copy
`cdk deploy --all -c name=<name>` SHALL create or update a whole copy of the service: website,
backend, agents, service graph, firewall and monitoring.

#### Scenario: New name
- **WHEN** the command runs with a name that has no copy
- **THEN** a new copy exists with its own website, backend, agents and service graph

#### Scenario: Delete
- **WHEN** `cdk destroy --all -c name=<name>` runs
- **THEN** everything in that copy is deleted

### Requirement: Website behind its firewall
A copy's website SHALL be built only once its firewall is attached.

#### Scenario: No firewall
- **WHEN** a build starts and the firewall is not attached
- **THEN** the build fails and nothing is published

### Requirement: Secrets given once
The GitHub token, website password and alarm email SHALL be given at a copy's first deploy and
kept by CloudFormation. They SHALL NOT be in the repository.

#### Scenario: Later deploy
- **WHEN** a copy is deployed again without them
- **THEN** the earlier values are used

### Requirement: Agent images
A deploy SHALL build the agents' images when their code has changed, and wait for the build.

#### Scenario: Unchanged code
- **WHEN** the agents' code has not changed
- **THEN** no image is built

### Requirement: Logs
Every log in a copy SHALL be kept for one year and deleted with the copy.

#### Scenario: Copy deleted
- **WHEN** a copy is deleted
- **THEN** none of its log groups remain
