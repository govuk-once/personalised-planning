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
- **WHEN** `GRAPH_GATEWAY_AUTH` is omitted
- **THEN** requests are sent as before

### Requirement: Settings secret by name
The agents SHALL load their settings from the secret named in `AGENT_SETTINGS_SECRET`.

#### Scenario: Omitted
- **WHEN** `AGENT_SETTINGS_SECRET` is omitted
- **THEN** the agents load `planner-agent`

#### Scenario: Set to an empty value
- **WHEN** `AGENT_SETTINGS_SECRET` is set to an empty value
- **THEN** the agents load no secret
