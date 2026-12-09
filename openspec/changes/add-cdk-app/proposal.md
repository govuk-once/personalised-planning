# Proposal

## Why

The service is deployed by an Amplify app and an AgentCore CLI project, both set up manually.
Making a second copy of it is slow.

## What Changes

- Adds `infrastructure/`, a CDK app. One command deploys a whole copy of the service.
- A copy can also be a pull request's preview.
- `make local` runs the service locally from the same definitions.
- CI checks the app.

## Capabilities

### New Capabilities
- `deployment/copies`: making, updating and deleting a whole copy of the service.
- `deployment/previews`: a pull request's preview.
- `deployment/run-locally`: running the service on a developer's computer.

### Modified Capabilities

None.

## Impact

A new `infrastructure/` folder, the `Makefile` and a CI job. Nothing deployed changes until a copy
is deployed.
