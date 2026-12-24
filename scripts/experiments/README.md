# Service graph experiment arms

Each experiment arm is its own deployed planner, so arms can run side by side
with production and with each other. An arm is three things:

| Resource | Name | Made by |
|---|---|---|
| Graph Lambda | `sg-exp-<arm>` | `deploy_arm.sh` |
| Gateway, with one target `govuk-graph-lambda-target` | `sg-exp-<arm>` | `agentcore/agentcore.json` |
| Planner runtime | `planner<Arm>`, e.g. `plannerBaselineWeb` | `agentcore/agentcore.json` |

The arm's settings (graph variant, step-by-step blocking, allowed hosts, web cache
run ID) live on its Lambda. Its prompt (`SYSTEM_PROMPT_PATH`) lives on its runtime.
The gateway is bound to its runtime (`boundRuntime`), so that runtime alone gets
its URL, as `GRAPH_GATEWAY_URL` (`discoveryPrefix`); the `planner` and
`conversation` runtimes get nothing new and aren't redeployed.

The planner reads the `planner-agent` secret when it starts, and exits if it can't.
Each arm runtime gets a new role, so it carries
`additionalPolicies: ["../agentcore/policies/planner-secret-read.json"]` (the path
is relative to the runtime's `codeLocation`). Copy that onto any new arm runtime, or
its deploy fails with "The runtime process exited unexpectedly" and rolls back.
(`planner` and `conversation` were given the same permission by hand; see
`docs/agent/agentcore_deployment.md`.)

The two reference arms:

| Arm | Lambda settings | Runtime | Prompt |
|---|---|---|---|
| R-SG | `baseline` | `plannerBaselineGraph` | `./system_prompt.md` |
| R-WEB | `web-only`, with a fresh `--run-id` per run; `--blocked` for blocked runs | `plannerBaselineWeb` | `./prompts/baseline-web.md` |

Every script needs AWS credentials in your shell (`gds-cli aws <profile> -e`), the
AWS CLI, Node and Python 3, and runs from the repo root. Each takes `--help`.
The region is `eu-west-2` unless `AWS_REGION` says otherwise.

## Before the first arm

1. **AgentCore CLI 1.7.0 or later.** The arm gateways need `boundRuntime` and
   `discoveryPrefix`, and two gateways sharing a target name, which 1.0.x can't
   build. Upgrade the CLI and the CDK app's dependencies, then check the build:

   ```bash
   agentcore update                 # the CLI, and agentcore/cdk's dependencies
   cd agentcore && agentcore build  # must succeed before any deploy
   ```

   If synth then fails with `Maximum schema version supported is 54.x.x, but
   found 55.0.0`, the lockfile has lost a package and Node is reading the repo
   root's newer copy. Regenerate it:
   `cd agentcore/cdk && rm -rf node_modules package-lock.json && npm install`.
   Dependabot ignores these pins (`.github/dependabot.yml`), because the CLI
   refuses any newer than the ones it vends.

   Upgrading changes nothing in the deployed `planner` and `conversation`
   runtimes, except that their roles lose the create, update and delete
   configuration bundle permissions, which the project doesn't use.

2. **The Lambda role.** Arms reuse the production graph Lambda's execution role.
   Find it, and keep its ARN for `deploy_arm.sh`:

   ```bash
   aws lambda list-functions --query "Functions[?contains(FunctionName, 'graph')].[FunctionName,Role]" --output table
   export SG_EXP_LAMBDA_ROLE_ARN=arn:aws:iam::<account>:role/<role name>
   ```

3. **The web cache table and the role's access to it** (task 5.2). Once:

   ```bash
   scripts/experiments/setup_shared.sh --role-name <role name>
   ```

4. **The graph tool schema** (task 5.1). `agentcore/tool-schemas/graph.json` starts
   as a copy generated from `graph-server.ts`. Replace it with what the production
   gateway serves, so R-SG's tools are exactly production's. The production gateway is
   the one in the `planner-agent` secret's `GRAPH_GATEWAY_URL`: `pp-main-service-graph`
   (December 2026). Not `govuk-service-graph-gateway-noauth`, which serves one-line
   descriptions and no `provenance` parameter.

   ```bash
   aws bedrock-agentcore-control list-gateways --query 'items[].[name,gatewayId]' --output table
   scripts/experiments/export_live_schema.sh --gateway-id <production gateway id>
   git diff agentcore/tool-schemas/graph.json   # read what differs before keeping it
   (cd agentcore && agentcore deploy)           # if it changed, so the arm gateways serve it
   ```

   On 22 December 2026 the export equalled what `export_tool_schemas.ts baseline`
   generates. If they drift apart, production is running a different graph server
   from this repo's.

   It refuses if production's tool names aren't the five `graph-server.ts`
   registers. `web.json` is generated from the server
   (`node --import tsx scripts/export_tool_schemas.ts web-only ...` in
   `mcp-servers/service-graph`), since no gateway serves the web tools yet.

## Deploy an arm

The Lambda must exist before the gateway, because AgentCore checks it can invoke
the Lambda when it creates the target.

```bash
# 1. The Lambdas (prints each ARN). Run again to update one in place.
scripts/experiments/deploy_arm.sh baseline --variant baseline
scripts/experiments/deploy_arm.sh baseline-web --variant web-only --run-id r-web-$(date +%Y%m%d)-1

# 2. Check each Lambda directly (task 5.4): the result, then its startup line
scripts/experiments/invoke_tool.sh baseline list_life_events
scripts/experiments/invoke_tool.sh baseline-web search_govuk '{"query":"provisional driving licence"}'

# 3. The gateways and runtimes, in one deploy
cd agentcore && agentcore build && agentcore deploy && cd ..

# 4. Smoke test each arm (task 5.7)
scripts/experiments/smoke_arm.sh baseline --variant baseline
scripts/experiments/smoke_arm.sh baseline-web --variant web-only
```

`deploy_arm.sh` replaces the Lambda's environment with exactly the settings you
give it, so a setting you leave out is removed. Check that step 3 leaves the
`planner` and `conversation` runtime ARNs as they were:

```bash
(cd agentcore && agentcore status --json) > status-before.json   # before step 3
(cd agentcore && agentcore status --json) > status-after.json    # after it
diff <(grep -o 'arn:aws:bedrock-agentcore:[^"]*runtime/[^"]*' status-before.json | sort -u) \
     <(grep -o 'arn:aws:bedrock-agentcore:[^"]*runtime/[^"]*' status-after.json | sort -u)
# only lines starting > (the new arm runtimes) should appear
```

The smoke test lists the tools the arm's gateway serves and compares them with
what `graph-server.ts` registers for the variant (with the
`govuk-graph-lambda-target___` prefix), then calls one tool and checks the
Lambda's startup line names the variant and blocking setting and a known graph
version. It exits 1 and says what differs. To see it fail, point it at the wrong
variant: `smoke_arm.sh baseline --variant web-only`.

Then write the arms file, `scripts/evaluation/plan-generation/data/experiments/arms.json`
(task 5.8), which `--arm` reads:

```bash
python3 scripts/experiments/write_arms.py
```

It only reads from AWS: each arm runtime's ARN (`agentcore status`), its image
digest (the runtime's container image, looked up in ECR, since the image URI
carries a tag, not a digest), the model from `agentcore.json`, the graph version
from `UPSTREAM.json` (the one the Lambda logs at startup), and the web Lambda's
run ID. `arms.example.json` in this folder shows the result.

R-WEB blocked and unblocked share a runtime and Lambda, so they are two labels.
The script writes `r-web` when the Lambda is deployed without `--blocked`, and
`r-web-blocked` when it's deployed with it, keeping the other label as it was.
Run it again after each redeploy of the web Lambda (a new run ID or blocking
setting) or of a runtime. To add an arm, add it to `ARMS` at the top of the script.

## Each run

Web arms cache every search and page in `sg-exp-web-cache`, under the Lambda's run
ID, so all plans in a run see the same pages. **Set a fresh run ID before each run**,
then rewrite `arms.json` so the run records it as `web_cache_run_id`:

```bash
scripts/experiments/deploy_arm.sh baseline-web --variant web-only --run-id r-web-20261215-1            # unblocked
scripts/experiments/deploy_arm.sh baseline-web --variant web-only --blocked --run-id r-web-20261215-2  # blocked
python3 scripts/experiments/write_arms.py                                                              # after either
```

A new run ID fetches everything again. Cached items expire after 90 days.

## Tear an arm down

```bash
scripts/experiments/teardown_arm.sh baseline-web --runtime plannerBaselineWeb
```

This removes the runtime from `agentcore.json` (which removes its bound gateway
too), deploys, deletes the Lambda and its log group, and checks none of them is
left. Other arms, and `planner` and `conversation`, are untouched. Then remove the
arm from `arms.json`. Stored runs under `data/experiments/` are kept.

To check the whole cycle (task 5.9), deploy and tear down a throwaway arm:

```bash
scripts/experiments/deploy_arm.sh scratch --variant baseline
# add a gateway sg-exp-scratch and runtime plannerScratch to agentcore.json, copying the baseline ones
cd agentcore && agentcore build && agentcore deploy && cd ..
scripts/experiments/smoke_arm.sh scratch --variant baseline
scripts/experiments/teardown_arm.sh scratch --runtime plannerScratch
```

## Limits

- An AgentCore request or reply can be up to 100 MB, and a synchronous request
  can take up to 15 minutes. A tool call through a gateway, and a Lambda reply,
  are capped at 6 MB. See design.md, Risks.
- R-WEB takes about 5 minutes a plan on a heavy having-a-baby profile, and 33–40
  tool calls. `harness generate` waits 900 seconds per plan by default
  (`--timeout`); don't lower it for web arms, or their slowest runs are dropped.
- The Lambdas run on `nodejs22.x` (set `SG_EXP_LAMBDA_RUNTIME` to change it), with
  512 MB and a 120-second timeout. The bundle targets Node 20, which runs on both.
