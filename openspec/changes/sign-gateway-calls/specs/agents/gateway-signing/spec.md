# Spec Delta

## Purpose

Lets the agents call a service graph gateway that only accepts requests signed with AWS credentials.

## ADDED Requirements

### Requirement: Signed gateway calls
The agents SHALL sign each call to the service graph gateway with their AWS credentials when
`GRAPH_GATEWAY_AUTH` is `aws_iam`. Otherwise they SHALL send calls unsigned.

#### Scenario: Signing on
- **WHEN** `GRAPH_GATEWAY_AUTH` is `aws_iam`
- **THEN** each gateway request carries an AWS signature

#### Scenario: Signing off
- **WHEN** `GRAPH_GATEWAY_AUTH` is not set
- **THEN** requests are sent as before

### Requirement: Settings secret by name
The agents SHALL load their settings from the secret named in `AGENT_SETTINGS_SECRET`.

#### Scenario: Not set
- **WHEN** `AGENT_SETTINGS_SECRET` is not set
- **THEN** the agents load `planner-agent`

#### Scenario: Empty
- **WHEN** `AGENT_SETTINGS_SECRET` is empty
- **THEN** the agents load no secret
