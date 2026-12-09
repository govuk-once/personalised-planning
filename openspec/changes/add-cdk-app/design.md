# Design

## Context

A copy needs a website, a backend, two agents, the service graph and a firewall. The firewall can
only be made in us-east-1. The rest is in eu-west-2.

## Goals / Non-Goals

**Goals:** one command per copy. Copies share nothing. Deleting a copy leaves nothing behind.

**Non-Goals:** production. Moving the team's site.

## Decisions

- **Two stacks per copy**: `pp-<name>` in eu-west-2 and `pp-<name>-firewall` in us-east-1.
- **The firewall stack starts the website build**, so a site is never built without its firewall.
- **CodeBuild builds the agents' images** during the deploy, so deploying needs no Docker.
- **Secrets are stack parameters**, given once and kept by CloudFormation.
- **Previews share the `previews` copy's Amplify app**, so a website-only preview takes minutes.

## Risks / Trade-offs

- Each copy uses account limits: Lambda concurrency and an X-Ray resource policy.
- The `previews` copy can't be deleted while it has previews.
