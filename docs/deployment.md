# Deployment

`infrastructure/` is a CDK app that deploys the whole service to AWS. See commands are in the
[infrastructure README](../infrastructure/README.md).

## Copies

The app deploys the service as separate copies. Each copy has a name and its own website, backend,
agents and service graph.

| Copy           | Purpose                     | Deployed by                               |
| -------------- | --------------------------- | ----------------------------------------- |
| `main`         | The team's site             | The Main workflow, on each push to `main` |
| `previews`     | Hosts pull request previews | The Main workflow, straight after `main`  |
| `clone-<name>` | Redundant copy              | Manually. The Clone workflow updates one  |
| A preview      | One pull request's changes  | The Preview workflow, when labelled       |

## What a copy contains

A request passes through the parts in this order.

| Part          | What it is                                                  | Code                         |
| ------------- | ----------------------------------------------------------- | ---------------------------- |
| Firewall      | AWS WAF. Lets the VPN addresses in and blocks everyone else |                              |
| Website       | Next.js on Amplify, behind a shared password                | `frontend/`                  |
| Api           | A Lambda. Saves a job and starts the Worker                 | `backend/`                   |
| Worker        | A Lambda. Calls an agent and saves its reply                | `backend/`                   |
| Jobs table    | DynamoDB. The page polls the Api, which reads it            |                              |
| Agents        | The planner and conversation agents, on AgentCore           | `agent/`                     |
| Service graph | An MCP server in a Lambda, behind an AgentCore gateway      | `mcp-servers/service-graph/` |

## Stacks

A copy is two CloudFormation stacks.

- `pp-<name>`, in eu-west-2. It holds four nested stacks, `ServiceGraph`, `Agents`, `Jobs` and
  `Hosting`, and the copy's dashboard.
- `pp-<name>-firewall`, in us-east-1, the only region the firewall can be made in. It also starts
  the website's build, so a site is never built without its firewall.

A preview is one stack, `pp-<name>`, named after its branch. Its website is a branch of the
`previews` copy's Amplify app.

## The code

Everything is under `infrastructure/`.

| Path                             | What it holds                                                      |
| -------------------------------- | ------------------------------------------------------------------ |
| `bin/clone.ts`                   | The start. Reads the settings and makes a copy or a preview        |
| `lib/clone.ts`                   | The stacks of a copy, and of a preview                             |
| `lib/application-stack.ts`       | `pp-<name>`: joins the nested stacks and lists the outputs         |
| `lib/service-graph/`             | The MCP Lambda, the gateway and its list of tools                  |
| `lib/agents/`                    | The two agents, their roles and the build of their images          |
| `lib/jobs/`                      | The Api, the Worker and the jobs table                             |
| `lib/hosting/`                   | The Amplify site, its address, roles, browser monitoring and alarm |
| `lib/firewall/`                  | The firewall's rules, and the website build                        |
| `lib/previews/`                  | The preview stack, and what `previews` shares with it              |
| `lib/observability/`             | The dashboard and the trace group                                  |
| `lib/settings/`                  | Settings, their defaults and checks, and every resource's name     |
| `lib/shared/`                    | Helpers that several parts use                                     |
| `handlers/`                      | Lambdas the deploy itself uses, to build the agents' images        |
| `image-build/`, `website-build/` | Scripts that CodeBuild and Amplify run while building              |
| `scripts/workflows/`             | What the GitHub workflows run                                      |
| `local/`, `scripts/local/`       | `make local`                                                       |

## What a deploy does

1. CDK bundles the backend and the service graph from your checkout, and uploads the agents'
   source.
2. CloudFormation creates or changes only what differs. If a step fails, it rolls back.
3. If the agents' code changed, CodeBuild builds new images and the agents move to them.
4. If the commit is new, Amplify builds the website. It builds from GitHub, not your checkout, so
   push the branch first.

## Deploying a change

**To try a change**, open a pull request from a branch of this repository and add one label.

- `deploy-frontend`: a preview of the website only. It uses the `previews` copy's backend, agents
  and service graph, so it takes minutes.
- `deploy-everything`: a preview with its own backend, agents and service graph.

Each push updates the preview. Removing the label, or closing the pull request, deletes it. The
workflow run's summary says what was made. The preview's address is the `WebsiteUrl` output of its
stack.

**To release a change**, merge it to `main`. The Main workflow deploys `main`, then `previews`.

**A clone** is made manually (see the README). To bring one up to `main`, run the Clone workflow,
or deploy it manually again.

Each workflow runs only when its repository variable is `on`: `PREVIEW_DEPLOYS`, `MAIN_DEPLOYS`,
`CLONE_DEPLOYS` and `STALE_CHECKS`. They sign in to AWS as the role in the `DEV_DEPLOYMENT_ROLE`
secret.

## Settings

Settings, such as the agents' model, have defaults in `infrastructure/lib/settings/defaults.ts`.
The README says how to change one.

Three values are given once, when a copy is made: a GitHub token for Amplify, the website's
password and the alarm's email address. CloudFormation keeps them.

## Permissions

Each part has its own role, with only what it needs.

| Part           | May                                                           |
| -------------- | ------------------------------------------------------------- |
| Website server | Call the Api                                                  |
| Api            | Read and write the jobs table, and start the Worker           |
| Worker         | Update the jobs table, and call the two agents                |
| Agents         | Call Claude on Bedrock, read their settings, call the gateway |
| Gateway        | Call the service graph Lambda                                 |

## Logs and monitoring

- A copy's log groups are its own. Each is kept for up to a year and deleted with the copy.
- Each copy has a dashboard, `pp-<name>-sessions`, which shows one session across every part.
- Each copy has a trace group, `pp-<name>`, browser monitoring, and an alarm that emails when the
  website gets too many requests in a minute.

## Also in this repository

- `make local` runs the whole service on your computer. See the
  [pipeline guide](end-to-end/pipeline.md).
- `agentcore/` is a separate AgentCore CLI project. It deploys its own pair of agents, which the
  copies don't use. See [agentcore_setup.md](../agentcore_setup.md).
