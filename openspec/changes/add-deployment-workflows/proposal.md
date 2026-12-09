# Proposal

## Why

Copies are deployed manually, and pull requests have no preview.

## What Changes

- **Main**: a push to `main` updates the `main` and `previews` copies.
- **Clone**: updates a `clone-*` copy on request.
- **Preview**: a label on a pull request makes a preview. Removing it, or closing, deletes it.
- **Stale copies**: a weekly report of previews left behind.
- Each workflow is off until its repository variable is `on`.

## Capabilities

### New Capabilities
- `deployment/workflows`: when GitHub deploys, updates and deletes copies.

### Modified Capabilities

None.

## Impact

Four workflows, one setup action and their scripts. They use the `DEV_DEPLOYMENT_ROLE` secret.
