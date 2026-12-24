# Service graph MCP server

The service graph MCP server (`graph-server.ts`) serves the UK government services graph to the agents. It runs locally over stdio, or on AWS as a Lambda behind an AgentCore Gateway (see [Deploying](#deploying-poc-service-graph) below).

The graph is maintained upstream in [UK-Gov-Service-Graph-poc](https://github.com/MaxwellRiess/UK-Gov-Service-Graph-poc) and copied here. See [The upstream graph](#the-upstream-graph) before editing any file that comes from there.

## Running locally

```bash
cd mcp-servers/service-graph
npm install
GRAPH_VARIANT=baseline npm run mcp    # stdio; the first stderr line says which graph it serves
npm test                              # all tests, including the sync check
```

## Settings

The server reads these once at startup. A bad value stops it before it accepts a connection, with an error naming the value and the accepted ones.

| Setting | Values | Default |
|---|---|---|
| `GRAPH_VARIANT` | A registered variant name, or a comma-separated list of them, such as `no-related,graph-plus-web`. The list is applied left to right, each variant to the output of the one before. | `baseline` |
| `GRAPH_BLOCK_STEP_BY_STEP` | `true` withholds GOV.UK step-by-step pages from tool results; `false` leaves results unchanged. | `false` |

On Lambda, `lambda-handler.ts` passes these to the child process, with the trace ID and the AWS credentials. The child gets nothing else from the Lambda's environment.

### Step-by-step blocking

With `GRAPH_BLOCK_STEP_BY_STEP=true`, the tools withhold GOV.UK step-by-step pages, so a blocked arm can't copy a journey that a step-by-step already describes. The graph tools drop any service whose page is a step-by-step, with its edges, and remove every other link to one, including provenance sources and their quotes. The paths are in `data/step-by-step-paths.json`, which is bundled into the build. They're compared in lower case, without a trailing slash or query string, and only on `www.gov.uk` and `gov.uk`.

The current graph links to no step-by-step page, so blocking doesn't change the graph tools' output today. It matters for the web tools, and for any variant that adds such a link.

Regenerate the list with:

```bash
npm run list-step-by-steps
```

Do it before deploying the arms for a new round of experiments, and when GOV.UK adds or retires a step-by-step. Don't do it partway through an experiment: the champion and challenger must be blocked against the same list. Commit the new file, since its `generated_at` records which list a run used.

### Graph variants

A variant is a transformed copy of the graph, so one build can serve several experiment arms. Every tool reads the graph through `getGraph()` in `src/graph-variants.ts`, which copies the source graph and applies the variants in `GRAPH_VARIANT`. The source graph in `graph-data.ts` is never changed.

| Variant | What it does |
|---|---|
| `baseline` | The graph exactly as in `graph-data.ts`, served by the graph tools. |
| `web-only` | No graph tools; only the GOV.UK [web tools](#web-tools-r-web) (the R-WEB baseline arm). |

A variant can transform the graph, declare which tool groups the server registers (`graph`, `web`), or both. The server registers the union of the listed variants' groups. A variant that declares none registers the graph tools.

### Adding a variant

1. Add an entry to `VARIANTS` in `src/graph-variants.ts` (experiment variants go in `src/experiments/` and are added to `VARIANTS` from there):

   ```ts
   'no-related': {
     description: 'Remove every RELATED edge.',
     apply: graph => ({ ...graph, edges: graph.edges.filter(e => e.type !== 'RELATED') }),
   },
   ```

   `apply` gets its own copy of the graph, so it can also change it in place and return it.
2. Add a test that checks the variant's effect through the tools, like `src/graph-consumers.test.ts`.
3. Run `npm test`. The baseline snapshot must still pass: a variant must not change `baseline`.

Never read `graph-data.ts` directly for values. The sync check (`src/graph-imports.test.ts`) fails if anything other than `graph-variants.ts` and `dump-graph.ts` does.

## Web tools (R-WEB)

The `web-only` variant replaces the graph tools with two GOV.UK tools, so the R-WEB baseline can show whether the graph adds anything over the planner finding GOV.UK content itself. They copy the original POC's no-graph control (`handleWebSearch` and `handleWebFetch` in upstream's `scripts/run-experiment.ts`). They exist only in this repo, in `src/web-tools.ts`.

| Tool | What it does |
|---|---|
| `search_govuk(query)` | Searches the GOV.UK Search API and returns the top 5 results as a numbered list: title, description and full link. |
| `fetch_govuk_page(url)` | Downloads a page (10-second timeout) and returns its text with scripts, styles and tags removed, basic entities decoded and whitespace collapsed, cut to 6,000 characters. |

Two things differ from the POC. Fetching checks the URL's real hostname against `WEB_ALLOWED_HOSTS` on every redirect hop, where the POC looked for "gov.uk" anywhere in the URL. And with blocking on, fetch refuses step-by-step pages and search leaves them out. Both tools retry on HTTP 429, backing off exponentially, up to 5 attempts.

| Setting | Meaning | Default |
|---|---|---|
| `WEB_ALLOWED_HOSTS` | Comma-separated hosts the fetch tool may fetch: exact (`www.gov.uk`) or `*.` for any subdomain (`*.gov.uk`, which doesn't cover `gov.uk` itself). | `gov.uk,*.gov.uk,nidirect.gov.uk` |
| `WEB_CACHE_TABLE` | The DynamoDB table that caches responses. | none |
| `WEB_CACHE_RUN_ID` | The run the cached responses belong to. | none |

Set both cache settings or neither. With neither, nothing is cached, which is fine for local runs. With one, the server won't start.

### The cache table

Every Lambda invocation is a new process, so responses are cached in DynamoDB. That way every plan in a run that makes the same request sees the same content. The table (`sg-exp-web-cache`) has partition key `run_id` (string), sort key `request` (string: the tool plus the normalised query or URL), and a TTL on `expires_at` (90 days). Each item holds `status`, `body` and `retrieved_at`. Only successful responses are cached. The deploy script sets `WEB_CACHE_RUN_ID` before a run, and the harness records it. A new run ID downloads everything again. The Lambda's role needs `dynamodb:GetItem` and `dynamodb:PutItem` on the table.

To try the web tools locally (with no cache; they call www.gov.uk):

```bash
GRAPH_VARIANT=web-only npm run mcp    # lists exactly search_govuk and fetch_govuk_page
```

## Logs

The server writes JSON lines to stderr, since stdout carries the MCP protocol. On Lambda they reach CloudWatch with the handler's own lines, and all of them share the request's `trace_id`.

The first entry says which graph and which arm settings the process serves:

```json
{"level":"INFO","message":"Graph server started","trace_id":"…","graph_version":"sha256:7b948c10…","upstream_commit":"unknown","variant":"baseline","block_step_by_step":false}
```

Then each tool call writes one entry:

| Field | Meaning |
|---|---|
| `tool`, `arguments` | The tool and what it was called with. |
| `returned` | The service IDs, life event IDs or URLs it returned. Missing on a failure. |
| `error` | The error, on a failed call (`level` is `ERROR`). |
| `variant`, `block_step_by_step` | The arm settings. |
| `ms`, `trace_id` | How long it took, and the request's trace ID. |

This log is for checking the server's behaviour. The full tool results used to score plans are captured by the planner, not here.

## The upstream graph

`src/UPSTREAM.json` records where the copy came from:

| Field | Meaning |
|---|---|
| `repo`, `commit` | The upstream repo, and the commit the copy was taken from (`null` if none matches). |
| `closest_commit`, `closest_commit_note` | When no commit matches, the nearest one and how far off it is. |
| `synced_at`, `synced_in` | When the copy was made, and the commit here that made it. |
| `upstream_files` | Files that also exist upstream. A sync overwrites them. |
| `changed_locally` | Upstream files changed here since the sync, with the commits (or the change) that changed them. These edits are proposed upstream, or a sync drops them. |
| `syncs_frozen` | Present while syncs are frozen, saying why. |
| `graph_data_sha256` | SHA-256 of `src/graph-data.ts`. |

The **graph version** is `sha256:` plus `graph_data_sha256`. It is reported at startup, stored with every experiment run, and runs on different graph versions are never compared. It's a hash rather than a commit because the current copy matches no upstream commit. esbuild bundles `UPSTREAM.json` into `graph-server.mjs`. If the file is missing, the server still starts and reports the version as `unknown`.

Don't edit `graph-data.ts` here. Changes to the graph's data go upstream, or into a variant while they're being tried. `src/upstream.test.ts` fails if the data file's hash differs from `UPSTREAM.json`.

### Syncs are frozen

Syncs from upstream are frozen for the service graph experiments programme. Re-syncing is a separate change. Two reasons:

- **No upstream commit matches the copy.** The closest, `efabc96`, differs from `src/graph-data.ts` by about 15,000 lines, so a sync would change the graph production uses and every experiment's baseline.
- **This repo has changed upstream's files.** `changed_locally` lists them: answer types and re-asking when a rule can't read an answer (`rules.ts`, `graph-server.ts`), tracing (`lambda-handler.ts`), the bereavement rule (`graph-data.ts`), and the experiment setup (variants, logging and the version line). A sync would overwrite them.

The experiments run on the graph as it is now, keyed by its hash.

### Re-syncing (a separate change)

1. Propose every edit in `changed_locally` upstream, and wait for it to merge.
2. Copy the upstream files from a named commit. Never sync from an unnamed working copy.
3. Rewrite `UPSTREAM.json`: `commit`, `synced_at`, `synced_in`, `upstream_files` and `graph_data_sha256`; clear `changed_locally` of what upstream now has, and remove `syncs_frozen`.
4. Run `npm test`. This is the sync check: the import test, the hash test, and the variant, blocking, tool registration and logging tests, which fail if the sync dropped the local edits.
5. Drop any variant whose data is now upstream from the champion's variant list, and confirm the champion's tool output snapshot is unchanged.
6. Rerun the champion (twice) and the baselines before the next challenger, since the graph version has changed.

To refresh the baseline snapshot on purpose (only at step 5): `UPDATE_SNAPSHOTS=1 npm test`.

# Deploying POC service graph

> **Experiment arms** are deployed separately, one Lambda, gateway and planner runtime per arm,
> by the scripts in [`scripts/experiments/`](../../scripts/experiments/README.md). Two scripts
> here support them: `scripts/export_tool_schemas.ts <variant> <out.json>` writes the gateway
> tool schema for a variant (`agentcore/tool-schemas/`, checked by `src/tool-schemas.test.ts`),
> and `scripts/list_gateway_tools.ts <gateway-url>` lists what a deployed gateway serves.

The service graph MCP server (graph-server.ts) was deployed to AWS as a serverless Lambda function exposed via AgentCore Gateway, replacing the local stdio process used during development.

## Approach
The existing stdio MCP server was wrapped using the @aws/run-mcp-servers-with-aws-lambda library, which bridges Lambda invocation events to the stdio process. The handler passes the [settings](#settings) to that process, because it otherwise gets only a minimal default environment. The Lambda handler spawns graph-server.mjs as a child process on each invocation, making the setup inherently stateless.
Both files were bundled separately using esbuild — lambda-handler.ts as CommonJS and graph-server.ts as ESM (required due to top-level await). The ESM build has a `createRequire` banner, because the AWS SDK it bundles for the web cache calls `require`.


## Infrastructure

Lambda function: eu-west-2, nodejs20.x, 512MB
AgentCore Gateway: supplied to the agent at runtime via `GRAPH_GATEWAY_URL`
Gateway target: Lambda target with GATEWAY_IAM_ROLE credential provider and inline tool schemas

## IAM roles created

A Lambda execution role with the AWSLambdaBasicExecutionRole policy attached.
A gateway role that trusts bedrock-agentcore.amazonaws.com.

## Tools exposed

govuk-graph-lambda-target___list_life_events
govuk-graph-lambda-target___plan_journey
govuk-graph-lambda-target___get_service
govuk-graph-lambda-target___check_eligibility
govuk-graph-lambda-target___get_required_information

**Note:** `get_required_information` was added to `graph-server.ts` after the initial Lambda deploy. The Lambda must be redeployed (steps below) before the conversation agent can use it in AgentCore mode.

## Redeployment
1. Build and bundle
```bash
cd mcp-servers/service-graph
npm run build:lambda
```

2. Zip the code
```bash
npm run package
```

3. Push new code to Lambda (make sure you are authenticated with AWS)
```bash
aws lambda update-function-code \
  --function-name <lambda-function-name> \
  --zip-file fileb://function.zip \
  --region eu-west-2
```
