# Proposal

## Why

The CDK app in `infrastructure/` now deploys the service. The Amplify Gen 2 backend and the
AgentCore CLI project are no longer used.

## What Changes

- Removes `amplify/`, `amplify.yml`, `agentcore/` and the root package files only they used.
- Points the docs at `infrastructure/`.
- **BREAKING**: the current Amplify app can no longer build `main`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None.

## Impact

Deployment only. The service behaves the same.
