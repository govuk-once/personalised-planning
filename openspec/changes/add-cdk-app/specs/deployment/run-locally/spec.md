# Spec Delta

## Purpose

Describes running the whole service on a developer's computer with `make local`.

## ADDED Requirements

### Requirement: Whole service locally
`make local` SHALL run the website, Api, Worker, jobs table, both agents and a stand-in for the
service graph gateway, from the same definitions a deploy uses. Claude is still called on Bedrock.

#### Scenario: Ready
- **WHEN** `make local` says it is running
- **THEN** a conversation at `http://localhost:3000` produces a plan

### Requirement: Stops cleanly
`make local` SHALL stop everything when one part stops or on Ctrl+C.

#### Scenario: Ctrl+C
- **WHEN** the developer presses Ctrl+C
- **THEN** no container or port is left in use
