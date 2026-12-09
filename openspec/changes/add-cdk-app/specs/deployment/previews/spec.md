# Spec Delta

## Purpose

Describes a pull request's preview: a website built from one branch, on the shared `previews` copy.

## ADDED Requirements

### Requirement: Website-only preview
`-c preview=frontend -c branch=<branch>` SHALL add a website built from that branch to the
`previews` copy. It SHALL use that copy's backend, firewall and password.

#### Scenario: Deployed
- **WHEN** a frontend preview is deployed
- **THEN** the branch's website has its own address and calls the `previews` backend

### Requirement: Whole preview
`-c preview=everything` SHALL also give the preview its own backend, agents and service graph.

#### Scenario: Deployed
- **WHEN** an everything preview is deployed
- **THEN** its website calls its own backend

### Requirement: Preview names
A preview's name SHALL come from its branch name. A branch named `main` or `previews`, or
starting with `clone`, SHALL be refused.

#### Scenario: Long branch name
- **WHEN** the branch name can't be used as a name
- **THEN** the name is a short form of it and a hash

### Requirement: Deleting a preview
Destroying a preview SHALL remove only what it added.

#### Scenario: Destroyed
- **WHEN** a preview is destroyed
- **THEN** the `previews` copy and other previews are unchanged
