# Proposal

## Why

The CDK app in `infrastructure/` now deploys the service. The Amplify Gen 2 backend is no longer
used.

## What Changes

- Removes `amplify/`, `amplify.yml` and the root package files only they used.
- Points the docs at `infrastructure/`.
- Adds `docs/deployment.md`, which describes the deployment.
- Keeps the AgentCore CLI project, which deploys its own agents.
- **BREAKING**: the current Amplify app can no longer build `main`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

Deployment only. The service behaves the same.
