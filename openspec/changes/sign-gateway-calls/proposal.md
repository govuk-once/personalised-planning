# Proposal

## Why

A gateway made by the CDK app only accepts signed requests. The agents send unsigned ones.

## What Changes

- The agents sign gateway calls when `GRAPH_GATEWAY_AUTH` is `aws_iam`.
- The agents read their settings secret's name from `AGENT_SETTINGS_SECRET`.
- With neither set, the agents behave as before.

## Capabilities

### New Capabilities
- `agents/gateway-signing`: how the agents sign gateway calls and find their settings.

### Modified Capabilities

None.

## Impact

`agent/` only. The agents already deployed are unchanged.
