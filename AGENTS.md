# AGENTS.md

This file provides guidance to AI coding assistants working in this repository.

## Project Overview

Personalised Planning is a GOV.UK service that helps users plan through complex life situations (e.g. learning to drive, bereavement) by generating personalised step-by-step plans using an AI agent backed by a UK government services knowledge graph.

## Architecture

The system has four main components:

1. **Agents** (`agent/`) — Two Python agent runtimes deployed via AWS Bedrock AgentCore, sharing common code in `agent/shared/`:
   - **Planner** (`agent/app/`) — receives a user situation, queries the service graph via MCP, and returns a structured plan (Pydantic `ResultPayload` model). Entry point: `main.py` → `planner_logic.py` → `planner_agent.py`.
   - **Conversation** (`agent/chat/`) — an information-gathering agent that takes the conversation so far and returns the next question plus collected facts, looping until it has enough to plan (a `ConversationTurn` with a `complete` flag). Entry point: `main.py` → `chat_logic.py` → `chat_agent.py`.

2. **Backend** (`backend/`) — Called only by the Next.js server. The **Api** saves a job in DynamoDB and starts the **Worker**, which calls an agent and saves the reply. The page polls the Api for it. Deployed by `infrastructure/`. See `backend/README.md`.

3. **Frontend** (`frontend/`) — Next.js 16 app (React 19, pnpm). **Important**: This version of Next.js has breaking changes from training data — always read guides in `node_modules/next/dist/docs/` before writing frontend code.

4. **MCP Server** (`mcp-servers/service-graph/`) — TypeScript MCP server exposing the UK government services graph. Can run locally via stdio (`npx tsx src/graph-server.ts`) or deployed as a Lambda behind an AgentCore Gateway.

## Infrastructure

`infrastructure/` is the CDK app that deploys the whole service: the team's site, clones and pull request previews. See `docs/deployment.md` and `infrastructure/README.md`.

## AgentCore CLI project

`agentcore/` is an AgentCore CLI project. It deploys its own pair of agents, separate from the ones `infrastructure/` creates. See `agentcore_setup.md`. The `agentcore/cdk/` subdirectory uses `@aws/agentcore-cdk` L3 constructs to deploy to AWS.

### Mental Model

The project uses the AgentCore CLI v1 project format (`"version": 2` in `agentcore.json`, migrated from v0 with `agentcore migrate`, so `migratedFrom` keeps the v0 AWS resource names). It uses a **flat resource model**. Runtimes, memories, credentials, gateways, evaluators, and policies are independent top-level arrays in `agentcore.json`. There is no binding between resources in the schema — each resource is provisioned independently. Agents discover memories and credentials at runtime via environment variables or SDK calls.

### Critical Invariants

1. **Schema-First Authority:** `agentcore.json` is the source of truth. Never edit generated CDK code in `cdk/` directly.
2. **Resource Identity:** The `name` field determines the CloudFormation Logical ID. **Renaming** destroys and recreates; modifying other fields updates in-place.
3. **Schema Validation:** Conform to types in `agentcore/.llm-context/*.ts`. Run `agentcore build` to check: it loads the project and synthesizes the CDK app, failing on invalid config.
4. **Resource Removal:** Use `agentcore remove <resource> --name <name>`, then `agentcore build` and `agentcore deploy` to tear it down.

### Schema Reference

| JSON Config                  | Schema File                             | Root Type               |
| ---------------------------- | --------------------------------------- | ----------------------- |
| `agentcore/agentcore.json`   | `agentcore/.llm-context/agentcore.ts`   | `AgentCoreProjectSpec`  |
| `agentcore/aws-targets.json` | `agentcore/.llm-context/aws-targets.ts` | `AwsDeploymentTarget[]` |

When modifying JSON config files: read the corresponding `.llm-context/*.ts` file, check constraint comments (`@regex`, `@min`, `@max`), use exact enum string literals, use CloudFormation-safe names.                                          |

## Development Commands

### Root project (Python)

```bash
uv sync --extra dev          # Install all dependencies
uv run ruff check --fix .    # Lint (auto-fix)
uv run ruff format .         # Format
uv run pytest tests/ -v      # Run tests
uv run pre-commit run --all-files  # Run all pre-commit hooks
```

### Backend

```bash
cd backend
npm ci
npm run typecheck && npm run lint
```

To run it locally, see `backend/README.md`.

### Agent (local)

Dependencies and the lockfile now live at `agent/` (shared by both `app/` and `chat/`).
Sync once from there, then run whichever agent from its subdirectory — `PYTHONPATH=..`
makes `shared/` importable and running from the subdir lets `./system_prompt.md` resolve
(this mirrors the Dockerfiles' `WORKDIR` + `PYTHONPATH=/app`).

```bash
cd agent
uv sync                                     # deps + lockfile at agent/

# Planner (port 8080):
(cd app && PYTHONPATH=.. uv run python main.py)

# Conversation agent (run separately):
(cd chat && PYTHONPATH=.. uv run python main.py)
```

### Frontend

```bash
cd frontend
pnpm install
pnpm dev                    # Next.js dev server on port 3000
pnpm lint                   # ESLint
```

### MCP Server

```bash
cd mcp-servers/service-graph
npm install
npm run mcp                 # Start local MCP server via stdio
```

### Whole service locally

```bash
make local-setup            # once
make local                  # needs AWS_PROFILE set to your gds-cli role
```

### Docker (agents only)

```bash
docker compose up --build   # Agents (8080, 8081) + DynamoDB Local (8001)
```

Get AWS credentials with `gds-cli aws [PROFILE] -e` and copy them into your shell to pass them to the containers.

## Code Style

- Python: Ruff with 100 char line length, double quotes, LF line endings. Rules: E, W, F, I, B, C4, UP (E501 ignored). Target: 3.12+.
- TypeScript/Frontend: ESLint with next config.

## Key Environment Variables

The agents are configured via environment variables (set in `.env`). The backend's are set by the CDK. Critical ones:

- `LOCAL_MODE` — `true`/`false` to toggle local HTTP agents vs deployed AgentCore runtimes
- `AGENT_URL` / `CHAT_AGENT_URL` — planner / conversation agent HTTP endpoints (local mode)
- `BACKEND_FUNCTION_NAME`, `BACKEND_REGION` — the Lambda the Next.js server calls
- `AGENT_RUNTIME_ARN` / `CHAT_AGENT_RUNTIME_ARN` — deployed runtime ARNs (AgentCore mode)
- `ANTHROPIC_MODEL` — Bedrock model ID for the agents
- `MCP_MODE` — `local` (stdio) or `remote` (HTTP gateway)
- `GRAPH_SERVER_PATH` — path to MCP server source (local mode)
- `GRAPH_GATEWAY_URL` — deployed MCP gateway URL (remote mode)
- `GRAPH_GATEWAY_AUTH` — `aws_iam` signs the gateway calls with AWS credentials (remote mode)
- `AGENT_SETTINGS_SECRET` — the Secrets Manager secret the agents load settings from; empty for none

## Workspace Structure

This is a uv workspace. The root `pyproject.toml` has workspace members:

- `scripts/evaluation/plan-generation` — evaluation scripts for generating synthetic profiles and comparing plans against ground truth

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on PRs to main:

- `uv run ruff check --fix .`
- `uv run detect-secrets scan --baseline .secrets.baseline`
- Tests are currently commented out in CI
