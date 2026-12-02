# Service graph experiments

**Status:** draft for review, 2 December 2026.
**Source:** the priority (Y) items on the service graph Mural board.

This document sets out experiments to test whether changes to the service graph make the
planner's plans better. For each experiment it covers:

- what we're testing and why;
- the variants we'll compare;
- how we'll judge the result;
- what needs building;
- when it's done;
- what's still open.

## TL;DR

**What every experiment is judged against.** Each variant ("arm") of an experiment is
compared with three fixed reference baselines:

- **The current service graph (R-SG).** This comparison decides whether a change is adopted.
  An arm must improve its main measure by more than the run-to-run noise, the gain must hold up
  statistically, and nothing else may get noticeably worse.
- **No graph: GOV.UK search and page fetching only (R-WEB).** This copies the original POC's
  control setup. It shows whether the graph adds anything over the planner finding content
  itself. It's reported alongside the results but doesn't decide adoption.
- **No graph: the GOV.UK Chat vector store only (R-CHAT).** This will be added later, once
  access is agreed.

Results come first from driving and having a baby. Bereavement, retirement and starting a new
job follow once E3 has built their evaluation.

**What we'll prioritise, and why.** After the shared setup (P0), four experiments come
first:

1. **E1. Add other sources of GOV.UK content.** This has the most potential to improve recall.
   Recall is held back by what the graph covers, not by the planner. The graph holds only about
   one in eight of the relevant GOV.UK pages. In driving, recall is 0.34 but would be 1.0 if
   the missing pages were reachable. Letting the planner search and read GOV.UK targets that
   gap directly.
2. **E2. Review what the graph includes.** This attacks the same coverage gap from the other
   side, by adding the missing pages to the graph, so it also has big potential. Its audit
   needs no planner runs and can start straight away. It also tells us whether growing the
   graph beats searching around it (E1).
3. **E6. Remove edges from the graph.** This is quick: the arms are configuration changes over
   the existing data. If plans are just as good without edges, the graph becomes much simpler
   to build and maintain.
4. **E4. Define node structure and metadata.** This targets the errors that recall doesn't
   catch. Plans for unusual profiles list steps people can't take yet, for example because of
   residency or eyesight rules. They also suggest services a baby is too old for. Structured
   preconditions and time windows should stop those. Its first arm (C1) runs on the existing
   driving and having-a-baby data.

The rest follow later. **E3** (more life events) starts alongside P0, because the other
experiments need its broader evaluation set. **E7** (tasks) and **E8** (actors) are moonshots
that depend on E3's new life events and on review time from information architects (IA) and
subject matter experts (SMEs), so they run last. See the
[suggested running order](#suggested-running-order).

## Contents

1. [TL;DR](#tldr)
2. [How to review this document](#how-to-review-this-document)
3. [The experiments at a glance](#the-experiments-at-a-glance)
4. [Suggested running order](#suggested-running-order)
5. [Terms used](#terms-used)
6. [What we know already](#what-we-know-already)
7. [P0. How every experiment is run](#p0-how-every-experiment-is-run)
8. [E1. Add other sources of GOV.UK content](#e1-add-other-sources-of-govuk-content)
9. [E2. Review what the graph includes](#e2-review-what-the-graph-includes)
10. [E3. Evaluate across more life events](#e3-evaluate-across-more-life-events)
11. [E4. Define node structure and metadata](#e4-define-node-structure-and-metadata)
12. [E6. Remove edges from the graph](#e6-remove-edges-from-the-graph)
13. [E7. Represent tasks in the graph](#e7-represent-tasks-in-the-graph-moonshot)
14. [E8. Represent different people (actors)](#e8-represent-different-people-actors-moonshot)
15. [Summary tables](#summary-tables)

---

## How to review this document

You don't need to read it all. A reviewer will most likely want to:

1. **Scan** [the experiments at a glance](#the-experiments-at-a-glance) and the
   [running order](#suggested-running-order).
2. **Answer the decisions below.** Each one blocks or shapes an experiment.
3. **Read the sections that interest you.** Every experiment uses the same layout, and the
   "What needs building" parts are mainly for engineers.

### Decisions needed

| # | Decision | Affects |
|---|---|---|
| 1 | What's the cost ceiling per experiment (plans, judge calls, and runtimes left deployed)? How many baseline repeats can we afford? Two is the minimum. | All |
| 2 | Who owns the GOV.UK Chat vector store, can we query it from our AWS account, and can we pin a snapshot of it? | P0 (R-CHAT) |
| 3 | Should the no-graph baseline fetch pages as HTML, as the POC did (comparable with its results), or through the Content API (cleaner text)? Proposed: HTML for the baseline, Content API for E1. | P0, E1 |
| 4 | Is GOV.UK guidance (for example employment rights in pregnancy) in scope for the graph, or only services? | E2 |
| 5 | Where will frequency weights for bereavement, retirement and new job come from? Without them we report unweighted results only. | E3 |
| 6 | How much SME time is there for rating step severity and reviewing counterfactual pairs? | E3 |
| 7 | Can the plan output change (a "Blocked" status, and a field saying who each task is for)? That also means frontend changes. | E4, E8 |
| 8 | Is information architecture (IA) support confirmed for reviewing task lists, and when? | E7 |
| 9 | Is a non-inferiority margin of −0.03 F1 and −0.02 relevance acceptable, or should it come from the measured noise? | E6 |

Each experiment's own section lists further, smaller questions.

---

## The experiments at a glance

| ID | Experiment | Question it answers | Board axis | Main measure |
|---|---|---|---|---|
| [P0](#p0-how-every-experiment-is-run) | How every experiment is run | How do we make results comparable and trustworthy? | Not set | Not applicable |
| [E1](#e1-add-other-sources-of-govuk-content) | Add other sources of GOV.UK content | Do plans improve if the planner can look up and search GOV.UK as well as using the graph? | Best bets | Recall |
| [E2](#e2-review-what-the-graph-includes) | Review what the graph includes | Does adding more GOV.UK pages to the graph improve plans without making them less relevant? | Not set | Recall |
| [E3](#e3-evaluate-across-more-life-events) | Evaluate across more life events | Do results hold beyond driving and having a baby? | Best bets | Not applicable (builds evaluation) |
| [E4](#e4-define-node-structure-and-metadata) | Define node structure and metadata | Does structured eligibility and timing data stop wrong or impossible steps? | Best bets | Blocked and contradicted steps |
| [E6](#e6-remove-edges-from-the-graph) | Remove edges from the graph | Are plans just as good without the links between services? | Low hanging fruit | F1 (no worse) |
| [E7](#e7-represent-tasks-in-the-graph-moonshot) | Represent tasks in the graph | Do task-level groupings make plans more complete and more consistent? | Moonshots | Recall |
| [E8](#e8-represent-different-people-actors-moonshot) | Represent different people (actors) | Do plans get better when the graph knows who does each service, and for whom? | Moonshots | Contradicted steps |

P0 isn't on the board; it was added because every experiment needs it. E5 is skipped because
it's the board item "SG defined from some canonical source of services", which isn't a
priority. Five other board items also have no definition yet; see the
[summary tables](#summary-tables).

---

## Suggested running order

1. **Set up (P0).**
   - Build the shared tooling.
   - Run the two reference baselines, R-SG and R-WEB, twice each.
   - At the same time, run the E2 coverage audit, start the E3 questionnaires for the new life
     events, and request access to the GOV.UK Chat vector store, so R-CHAT can be added later
     without holding anything up.
2. **Cheap, high-signal experiments.** E6 is mostly configuration. Then E1 arms A1 and A2:
   recall is limited by what the graph covers, so these should move it most.
3. **Medium effort.** The E2 arms, and E4 arm C1.
4. **Broader set.** Finish E3. Then run E4 arm C2, E7 and E8 across all five life events.

---

## Terms used

| Term | Meaning |
|---|---|
| **Arm** | One variant in an experiment, for example "graph with no edges". Each arm runs as its own deployed planner. |
| **Reference baselines** | Three fixed comparison points that every arm is measured against: **R-SG** (the current service graph), **R-WEB** (no graph; GOV.UK search and page fetching only) and **R-CHAT** (no graph; the GOV.UK Chat vector store only, added later). |
| **Route 1** | Scoring against an answer key built from a GOV.UK step-by-step guide. Gives precision and recall. |
| **Route 2** | Scoring with an LLM judge, without an answer key. Gives relevance and consistency. |
| **Recall** | The share of the steps a person needs that appear in their plan. "Full-guide recall" counts every applicable step in the guide. |
| **Precision** | The share of the steps in a plan that the person actually needs. |
| **F1** | A single score that balances precision and recall. |
| **Noise floor** | How much scores change between two identical runs. An experiment must beat it to count. Measured by an "A/A" run: the same baseline run twice. |
| **Leakage** | The planner reading the same step-by-step guide the answer key was built from, which makes recall look better than it is. |
| **Blocked / unblocked** | Arms at risk of leakage run twice: once with step-by-step pages blocked from the planner's tools, once without. |
| **Non-inferiority test** | A test that succeeds if the new version is no meaningfully worse, rather than better. |
| **Profile** | A synthetic user with a set of answers, generated from GOV.UK content. |
| **Counterfactual pair** | Two profiles that differ in one fact, used to check that the plan changes in the right way. |

---

## What we know already

These facts shaped the designs below.

### The graph is small, and its links are mostly loose

`graph-data.ts` has 261 services, 17 life events and 301 links between services ("edges").
Only **13 of the edges are REQUIRES**, meaning one service must come before another; the other
**288 are RELATED**, a loose link. The planner discovers a life event's services by following
both kinds of link from a few entry points. Only REQUIRES links affect order. So the edges
mostly decide *which* services the planner sees, not *when*.

### The graph covers about one in eight of the relevant pages

Of the GOV.UK pages used to evaluate each life event, the graph contains:

- **13 of 92 driving pages (14%)**, mostly transaction pages (7 of the 13);
- **22 of 187 having-a-baby pages (12%)**.

Most guidance pages (GOV.UK "answer" and "guide" pages) are missing.

### Missing content, not the planner, is what holds recall back

- **Driving (v6.2):** precision is 1.0 but full-guide recall is 0.34. If we ignore the steps
  whose pages aren't in the graph (steps 1, 3, 4 and 7), recall is 1.0.
- **Having a baby:** recall is 0.60. It rises to 0.76 without the employment-rights steps that
  aren't in the graph.

### Errors cluster in unusual profiles

- People who fail the eyesight standard or don't meet a residency rule. The planner mixes up
  the two separate 185-day residency rules.
- Baby services suggested for a baby who is too old for them: 26 of 912 tasks contradicted.
- Vehicle tax suggested to learners who have no car, because the driving journey marks it as
  something to mention proactively.

### Tools we can use

- **GOV.UK Content API** (`www.gov.uk/api/content/<path>`). Needs no authentication and looks
  pages up by path. Returns the page's `content_id`, its type, related links (including the
  step-by-steps it belongs to) and its body as HTML.
- **GOV.UK Search API** (`www.gov.uk/api/search.json`). Supports a query, filters, a choice of
  fields and up to 1,500 results.
- **AgentCore Browser.** Has no built-in way to restrict which sites it visits. It does accept
  Chromium enterprise policies, and a managed policy that blocks everything except an
  allowlist (`URLBlocklist: ["*"]` plus `URLAllowlist`) does the job.

### The original POC found the graph helped most with conditional services

The [original service graph POC](https://github.com/MaxwellRiess/UK-Gov-Service-Graph-poc)
(`scripts/run-experiment.ts`) compared the graph with a planner that only had GOV.UK search
(top 5 results) and HTML page fetching. Across 9 scenarios, scored by its own LLM judge:

| Measure | With graph | Web search and fetch only |
|---|---|---|
| Essential recall | 88% | 81% |
| Conditional recall | 69% | 42% |
| Ordering | 100% | 88% |
| Input tokens per scenario | 43k | 65k |

The POC put the small gap in essential recall down to the model already knowing the
essential services. Its answers were prose, scored by a different judge, so the numbers are
only indicative. That's why we rerun the web-only planner on our own profiles as the R-WEB
baseline.

### The evaluation tooling expects a deployed planner

`metrics.harness generate` sends requests to a deployed AgentCore runtime
(`--agent-runtime-arn`). That fits our decision to deploy one runtime per arm, with no changes
to the harness.

---

## P0. How every experiment is run

| | |
|---|---|
| **Board item** | Not on the board (added) |
| **Priority** | Y |
| **Depends on** | Nothing. Everything else depends on this. R-CHAT needs access to the GOV.UK Chat vector store. |

### What this is and why

This is the common method behind every experiment. It makes results comparable with each
other, and it separates real effects from chance.

- **Change one thing at a time.** Each arm changes one thing: the graph, the planner's tools or
  its prompt. The model, profiles and graph version stay the same.
- **Run each arm as its own deployed planner.** Each arm gets its own planner runtime and graph
  Lambda, so arms run side by side under production conditions.
- **Measure the noise first.** Before any experiment, run the baseline twice and see how much
  scores move by chance. An experiment only counts as a win if it beats that.
- **Guard against leakage.** The answer keys come from GOV.UK step-by-step guides, so any arm
  that could read those guides is run twice, with them blocked and unblocked.

### Reference baselines

Every arm in every experiment is compared with three fixed baselines. They don't change between
experiments, so each one is run once per evaluation set and planner version and reused.

| Baseline | What it is | Role |
|---|---|---|
| **R-SG** | The current service graph, unchanged. It's the first arm of every experiment (A0, B0, C0, D0, T0, R0). Run twice to measure noise. | **Decides adoption.** An arm must beat R-SG to be adopted. |
| **R-WEB** | No graph. The planner only has GOV.UK search and page fetching, copied from the POC's control setup. Same model, plan format and style rules as R-SG, so only the source of knowledge differs. Run twice, because live search results drift (responses are cached within a run). Run blocked and unblocked. | **Reported, not decisive.** If an arm can't beat R-WEB, the graph isn't adding value on that measure. |
| **R-CHAT** | No graph. The planner only has a search tool over the GOV.UK Chat vector store. **To be added later.** | Reported, not decisive. Results tables include an empty column for it from the start. |

### What we evaluate on

- **Driving:** car core v6.2, all profiles, including those below the minimum weight, because
  the rare cases are where structural changes show.
- **Having a baby:** v2, the 38 most common profiles.
- **Later, from E3:** bereavement, retirement and starting a new job.
- **Plans per profile:** 3, or 5 for experiments about consistency.

### How results are judged

- **Every measure is reported, weighted and unweighted.** Weighting is by how common each
  profile is.
- **Each experiment's results table** has a column per arm, plus R-SG, R-WEB and (later)
  R-CHAT.
- **To adopt an arm**, compared with R-SG:
  - its main measure improves by more than the noise floor;
  - the improvement holds up statistically (a paired bootstrap over profiles, with a 95%
    confidence interval that excludes zero);
  - none of the other measures get worse by more than the noise floor.
- **Non-inferiority experiments (E6)** use a margin agreed before the run instead.

### What needs building

**Graph server** (`mcp-servers/service-graph`)

- A new `src/graph-variants.ts` with `applyVariant(name, {NODES, EDGES, LIFE_EVENTS})`, which
  returns a transformed copy of the graph.
  - `graph-engine.ts` and `graph-server.ts` currently import `graph-data.js` directly; switch
    both to the variant output.
  - The variant is chosen by a `GRAPH_VARIANT` environment variable, read at startup. It
    defaults to `baseline`, and an unknown name stops startup.
- A `GRAPH_BLOCK_STEP_BY_STEP` environment variable (true or false) for the blocked runs. All
  content tools respect it.
- Log every tool call through `src/tool-log.ts` (tool, arguments, services or URLs returned,
  trace ID), so each plan can be matched to what the planner saw.

**Deploying an arm**

- The graph Lambda and gateway aren't in `agentcore.json` today; they were set up by hand (see
  `mcp-servers/service-graph/README.md`).
  - Add a script, for example `scripts/experiments/deploy_arm.sh`. It builds once
    (`npm run package`), then creates or updates one Lambda per arm (for example
    `sg-exp-e6-flat`) with that arm's `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`.
- **One gateway per arm** in `agentcore/agentcore.json`. Add an `agentCoreGateways` entry with
  a `lambdaFunctionArn` target pointing at the arm's Lambda, and copy the current inline tool
  schemas.
  - Keep the target name `govuk-graph-lambda-target`, so the tool names in `system_prompt.md`
    still match.
  - Check the field rules in `agentcore/.llm-context/agentcore.ts`.
- **One planner runtime per arm** in `agentcore.json`, for example `plannerExpE6Flat`. Use the
  same Dockerfile and `ANTHROPIC_MODEL`, and set `GRAPH_GATEWAY_URL` to the arm's gateway.
  Names must not change later: renaming destroys and recreates the resource.
- **Per-arm prompts.** `agent/app/planner_agent.py:39` always reads `./system_prompt.md`. Add
  a `SYSTEM_PROMPT_PATH` environment variable, and keep arm prompts in
  `agent/app/prompts/<arm>.md`, so arms can use a different prompt without a separate image.
- **Deploy** with `agentcore build`, then `agentcore deploy`.
- **Tear down** when an experiment closes: run `agentcore remove` for the runtime and gateway,
  delete the Lambda, then build and deploy again.

**Evaluation tooling** (`scripts/evaluation/plan-generation`)

- `metrics/harness.py`: add an `--arm` label, and save it with `GRAPH_VARIANT` and the prompt
  path in the plans file config (the config dict around line 220).
- A new `metrics/compare.py`. It compares two arms with a paired bootstrap (weighted and
  unweighted), works out the noise floor per measure, and prints a table per experiment.
- Running an arm: `python -m metrics.harness generate <profiles> --agent-runtime-arn <arm ARN>
  -G 3 --plans-out <arm>.json`, then score as usual.
- Store baseline results under
  `data/experiments/baselines/<eval set>/<R-SG|R-WEB|R-CHAT>/`, with the planner image digest
  and model ID.
  - `compare.py` loads them, so experiments don't rerun baselines.
  - Rerun all baselines whenever the evaluation set, prompt, model or plan format changes.

**R-WEB baseline (no graph)**

- **Tools.** Copy the POC's two control tools into `src/web-tools.ts` and register them in
  `graph-server.ts`. With `GRAPH_VARIANT=web-only`, these are the *only* tools: no
  `list_life_events`, `plan_journey`, `get_service`, `check_eligibility` or
  `get_required_information`.
  - `search_govuk(query)` calls `https://www.gov.uk/api/search.json?q=<query>&count=5` and
    returns a numbered list of title, description and link, as the POC's `handleWebSearch`
    does.
  - `fetch_govuk_page(url)` downloads the page HTML with a 10-second timeout, as the POC's
    `handleWebFetch` does. It strips scripts, styles and tags, decodes basic entities,
    collapses whitespace and cuts the text to 6,000 characters.
- **Domain check, the one deliberate change.** The POC accepts any URL that contains "gov.uk"
  or "direct.gov", so a site such as `gov.uk.example.com` would get through. We check the
  actual hostname: `gov.uk`, `*.gov.uk` or `nidirect.gov.uk`. Everything else stays as in the
  POC, so results remain comparable.
- **Blocked runs and logging.** Both tools respect `GRAPH_BLOCK_STEP_BY_STEP`: they reject
  step-by-step pages and add `reject_content_store_document_type=step_by_step_nav` to
  searches. Both log every call and use the per-run cache from E1.
- **Prompt.** `agent/app/prompts/baseline-web.md` is the normal `system_prompt.md` with the
  graph-tool section swapped for the POC's control instruction: "Use GOV.UK web search and
  fetch tools to find accurate, up-to-date information before responding. Always check GOV.UK
  for current eligibility rules, deadlines, and application links." It also tells the planner
  to cite the specific GOV.UK URLs. The plan format (`ResultPayload`) and style rules don't
  change.
- **Model.** Use our planner's `ANTHROPIC_MODEL`, not the POC's `claude-sonnet-4-6`, so the
  source of knowledge is the only difference.
- **Deploy:**
  - a Lambda, `sg-exp-baseline-web`, with `GRAPH_VARIANT=web-only` and outbound access to
    www.gov.uk;
  - a gateway with only the two tool definitions;
  - a runtime, `plannerBaselineWeb`, with `SYSTEM_PROMPT_PATH` pointing at the arm prompt.
- **Scoring is unchanged.** Plans cite `gov_service_url`, so `run_app.py` and `truth.py`
  match them in the same way. When recall is split by source, every step counts as either
  retrieved or neither.

**R-CHAT baseline (later)**

- **Tool.** `search_govuk_chat(query, k=8)` returns text chunks with `base_path`,
  `content_id`, title, heading, text and score. It's deployed the same way as R-WEB:
  `GRAPH_VARIANT=chat-only`, its own Lambda and gateway, runtime `plannerBaselineChat` and a
  prompt `baseline-chat.md`.
- **Before building**, agree access with the GOV.UK Chat team. Confirm the store's
  technology, query API, authentication, embedding model and network route. This may need
  VPC access or cross-account permissions from the Lambda.
- **Pin a snapshot of the index** for each run, and record it in the plans file config, so
  runs can be repeated.
- **Scoring.** Chunks carry `base_path`, so they map to pages in the same way.

### Done when

- [ ] R-SG and R-WEB have each run twice on driving and having a baby. R-WEB has run blocked
      and unblocked.
- [ ] The noise floor is known for every measure.
- [ ] One arm can be deployed, run and torn down using the deploy script and `agentcore.json`.
- [ ] `compare.py` produces a table with columns for the arm, R-SG, R-WEB and an empty R-CHAT
      column, and a pass or fail against R-SG.
- [ ] Access to the GOV.UK Chat vector store has been requested.

### Questions

**Open**

- How many baseline repeats can we afford? Two is the minimum.
- What's the cost ceiling per experiment (plans, judge calls, and deployed runtimes sitting
  idle)?
- R-CHAT: who owns the GOV.UK Chat vector store, can we query it from our AWS account, and can
  we pin a snapshot of the index?
- R-WEB: keep the POC's HTML fetch, or switch to the Content API? Proposed: HTML for R-WEB,
  so it stays comparable with the POC, and the Content API in E1.
- Should R-WEB receive exactly the same profile input as R-SG? Assumed yes: same harness, same
  input.

**Settled**

- Arms run as separate deployed runtimes, not a local planner.
- Arms at risk of leakage run both blocked and unblocked.
- We can edit `graph-data.ts` directly. Arms run as variants side by side. A winning arm is
  merged into `graph-data.ts`, becomes the new baseline, and the baseline runs are repeated.

---

## E1. Add other sources of GOV.UK content

| | |
|---|---|
| **Board item** | Complement SG with another source of content (chat store / Content API) |
| **Axis / priority** | Best bets / Y |
| **Hypothesis** | Adding a lookup against other sources of government content (a) improves recall and (b) improves content quality. |
| **Main measure** | Full-guide recall |
| **Depends on** | P0. The faithfulness measure is built as part of this experiment. |

### What we're testing and why

The graph has to hold all the content the planner uses, yet it covers only about one in eight
of the relevant GOV.UK pages. This experiment tests whether plans improve when the graph acts
as a **wayfinder** and the planner can look up maintained GOV.UK content itself.

We give the planner tools to:

- read a GOV.UK page through the Content API;
- search GOV.UK;
- fetch pages from an allowlist of government sites, for devolved and local content.

Every tool result records which page it came from. That shows whether a correct step came from
the graph or from a lookup, and lets us check the plan's facts against the source.

We expect recall to rise most, because the steps plans miss today are guidance pages that
aren't in the graph. The main risk is plans picking up irrelevant pages.

### Arms

| Arm | What changes | What it tells us |
|---|---|---|
| **A0** | Nothing (= R-SG) | Baseline |
| **A1** | Graph + `get_govuk_page(path)`: reads a page through the Content API (body text, `content_id`, step-by-steps it belongs to, related pages) | Whether richer content for services already in the graph helps |
| **A2** | A1 + `search_govuk(q)`: GOV.UK search with filters | Whether finding pages that aren't in the graph lifts recall |
| **A3** | A2 + `fetch_page(url)`, limited to gov.uk, gov.scot, mygov.scot, gov.wales, nidirect.gov.uk and council `*.gov.uk` sites | Whether devolved and local content matters |
| **A4** | A "wayfinder" graph (IDs, names, URLs and edges only; content removed) + A2 tools | Whether the graph needs to store content at all |

- **Leakage.** A1 to A4 each run twice, blocked and unblocked.
- **Link to R-WEB.** R-WEB is A2 without the graph, so comparing A2 with R-WEB shows what the
  graph adds on top of search and fetch. The fetch tools differ, though: E1 reads pages through
  the Content API (structured fields and `content_id`), while R-WEB uses the POC's HTML fetch.
  If that difference matters, run A2 with both.
- **Also compared with** R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** full-guide recall, split by where each step's page came from: the graph, a tool
  lookup, or neither.
- **Must not get worse:** precision, the rate of irrelevant out-of-guide steps, fact
  consistency, faithfulness, tool calls, tokens and response time.

### What needs building

**Graph server**

- A new `src/content-tools.ts`, registered in `graph-server.ts`, with three tools:
  - `get_govuk_page(path)` calls `https://www.gov.uk/api/content/<path>`, converts the body
    HTML to text (add a small HTML-to-text library) and cuts it to about 8,000 characters.
    Returns title, description, `document_type`, body, `content_id`, `base_path`,
    `public_updated_at`, `ordered_related_items` and `part_of_step_navs`.
  - `search_govuk(q, count<=10)` calls `https://www.gov.uk/api/search.json` with
    `fields=title,description,link,content_id,format,content_store_document_type`.
  - `fetch_page(url)` checks the site against the allowlist, follows redirects only within
    it, and converts the HTML to text.
- **Blocking step-by-steps.** When `GRAPH_BLOCK_STEP_BY_STEP=true`, refuse step-by-step pages,
  remove `part_of_step_navs` from results, and add
  `reject_content_store_document_type=step_by_step_nav` to searches.
- **Caching.** Cache responses per run (keyed by run ID and path, in S3 or DynamoDB), so
  repeated plans see the same content, and record when each page was retrieved. The Content
  API's rate limits are documented but not quantified, so back off on HTTP 429.
- **A4.** A `wayfinder` variant in `graph-variants.ts` that removes `desc`, `eligibility`,
  `financialData`, `agentInteraction` and `contactInfo`.

**Infrastructure**

- The arm Lambdas need outbound internet access to www.gov.uk (check they're not in a VPC
  without NAT) and a longer timeout.
- Add the new tools' definitions to each arm's gateway.
- Only use the AgentCore Browser if A3 shows that JavaScript-rendered pages matter. In that
  case, create a custom browser with a managed enterprise policy file in S3:
  `URLBlocklist ["*"]` and `URLAllowlist` set to the allowlist.

**Planner**

- An arm prompt (`agent/app/prompts/e1.md`) saying when to search or fetch. A task built from
  retrieved content must cite that page as `gov_service_url`.

**Evaluation**

- `truth.py score`, or a wrapper around it, reads the arm's tool log and labels each matched
  step's URL:
  - in the graph (it's a `govuk_url` in `graph-data`);
  - retrieved (it appears in the tool log);
  - or neither.
- A new `metrics/faithfulness.py` with `faithfulness_prompt.md`: a judge that checks each
  task's facts (cost, deadline, eligibility) against the text of the page it cites, using the
  cached content.

### Done when

- [ ] A0, A1 and A2 have run on driving and having a baby, blocked and unblocked. A3 also, if
      devolved content matters.
- [ ] Recall is reported by source.
- [ ] We've decided whether to adopt A2, and reached a verdict on A4.

### Questions

**Open**

- What are the Content API and Search API rate limits for bursty evaluation runs? (Responses
  are cached per run either way, for reproducibility.)
- Do we need a guard against over-inclusion, such as prompt rules on when to search?

**Settled**

- *Does the Content API need content IDs stored in the graph?* No. It looks pages up by path,
  and every service already has its `govuk_url`. Storing `content_id` is still worthwhile,
  because paths get redirected but content IDs don't change. The Search API can return it.
- *Can we use the Bedrock (AgentCore) browser, restricted to certain sites?* Yes, through a
  managed Chromium policy, as described under
  [What we know already](#tools-we-can-use). GOV.UK pages are mostly static, though, so a
  plain fetch tool with an allowlist is cheaper and faster. Use the browser only if
  JavaScript-rendered pages turn out to matter.
- *Leakage.* A1 to A3 can fetch the step-by-step page the answer key came from, so each runs
  blocked and unblocked, and both results are reported.
- *GOV.UK Chat.* The Chat vector store is a reference baseline (R-CHAT, added later), not an
  E1 arm. Whether to also test "graph + Chat store" as an E1 arm can wait until R-CHAT exists.

### Stickies from the board

- Combined approach (list of edges + web search with allowlist)
- Do we want to integrate with Chat knowledge bases?
- SG as a lightweight wayfinder + Content API/web search, with "no content" stored in SG
- Track fact sources using content_id for any pages info was retrieved from (enabled by the
  Content API integration)
- How much SG metadata can be inferred directly from the Content API?

---

## E2. Review what the graph includes

| | |
|---|---|
| **Board item** | Review inclusion/exclusion criteria for SG |
| **Axis / priority** | Not set / Y |
| **Hypothesis** | Including more pages in the service graph improves recall without harming precision. |
| **Main measure** | Full-guide recall |
| **Depends on** | P0. Shares the Content API code with E1. Best run alongside E1 arm A2, which may reach the same recall without growing the graph. |

### What we're testing and why

Nobody has written down what earns a page a place in the graph. In practice it holds mostly
transactional services and leaves out guidance. That's exactly where the missing driving steps
and the missing pregnancy employment-rights steps sit. The graph has 13 of the 92 driving pages
and 22 of the 187 having-a-baby pages.

The experiment has two parts:

1. **An audit** of current coverage against the driving and having-a-baby content, to make the
   unwritten rules explicit. It needs no planner runs.
2. **Wider inclusion rules**, tested one step at a time, up to every page in a life event's
   content. New pages are added as lightweight services generated from the Content API.

The question is how far inclusion can widen before the extra pages make plans less relevant.
The result is a written set of inclusion criteria that can be applied to other life events.

### Arms

These run after the audit.

| Arm | Pages in the graph | What it tells us |
|---|---|---|
| **B0** | Current graph (= R-SG) | Baseline |
| **B1** | + transaction, local transaction and smart answer pages from the life event's content | Whether more services help |
| **B2** | B1 + the guide and answer pages those link to (`ordered_related_items`) | Whether linked guidance helps |
| **B3** | Every page in the life event's content | Upper bound; tests the "without harming precision" part |
| **B4** | Every page in the life event's step-by-step guides. *Leaks the answer key, so reported separately.* | What's possible if step-by-steps decide inclusion |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** full-guide recall.
- **Must not get worse:** precision, the rates of irrelevant and contradicted steps, the size
  of the `plan_journey` response, tokens and response time.

### What needs building

**Audit**

- A new `scripts/evaluation/plan-generation/coverage_audit.py`.
  - **Inputs:** `data/subgraphs/*.json`, the answer key files and the graph's URLs (from
    `src/dump-graph.ts`).
  - **Outputs:** a CSV with one row per page (`base_path`, `document_type`, whether it's in
    the graph, which answer-key steps it supports, life event), and a list of missed steps
    with the pages that would close each one.

**Generating new services**

- A new `mcp-servers/service-graph/scripts/generate-nodes.ts`. It fetches each selected page
  from the Content API and writes a minimal service:
  - **Identity.** The ID is a slug of `base_path`. Name, description and `govuk_url` come from
    the page, and `content_id` is stored.
  - **Service type** comes from the page type: transaction becomes application, answer and
    guide become information, and local transaction becomes application with a local council
    contact.
  - **Defaults.** `proactive=false`, `gated=false`, and eligibility set to not universal, with
    an LLM-written summary and empty criteria and rules.
  - **Provenance.** Records in `provenance.json` are marked "inferred" or "unverified".
- Add an optional `content_id` to the `ServiceNode` type in `graph-data.ts`.
- Save each set of generated services to `data/generated/<variant>.json` and bundle them into
  the Lambda.
  - Variants B1 to B4 in `graph-variants.ts` add them *and* list them as entry points for the
    life event. Otherwise the planner's link-following never finds them.
- B4 reuses `fetch_spine` and `parse_nav` from `truth.py` to list the step-by-step pages.
- If `plan_journey` responses get too big for the planner's context, add a lean mode that
  returns fewer fields per service.

**Deploying:** one arm per variant, as in P0.

### Done when

- [ ] The audit table is published.
- [ ] B0 to B3 have run.
- [ ] Written inclusion criteria, backed by the evidence, are agreed.

### Questions

**Open**

- Is guidance (for example employment rights during pregnancy) in scope, or only services? We
  need a working definition of "service" versus "guidance".
- How much metadata (eligibility, rules) do new services need to be useful? Minimal services
  may blur the results with E4's.
- Search in E1 A2 might reach the same recall without growing the graph. Should the two run as
  a pair?

**Settled**

- We can edit `graph-data.ts` directly. Arms run as variants, and winners are merged.

---

## E3. Evaluate across more life events

| | |
|---|---|
| **Board item** | Broader evaluation of SG |
| **Axis / priority** | Best bets / Y |
| **Hypothesis** | Running over more life events will provide a stronger signal of which experiments to run. |
| **Main measure** | Not applicable: this experiment builds evaluation rather than testing a change |
| **Depends on** | P0 (for the noise floor). E8 depends on this experiment's bereavement profiles. |

### What we're doing and why

Every result so far comes from two life events, driving and having a baby. We can't tell
whether an improvement would hold elsewhere. This experiment adds three more life events, each
with a GOV.UK step-by-step guide that can serve as an answer key:

- **bereavement** (`/when-someone-dies`)
- **retirement** (`/plan-for-retirement`)
- **starting a new job** (`/start-a-job`)

It also adds kinds of evaluation the pipeline doesn't have yet:

- **Counterfactual pairs:** profiles that differ in one fact, to test personalisation
  directly.
- **Severity ratings on steps:** so missing a legal deadline counts for more than missing a
  piece of advice.
- **Repeated runs:** to measure reliability.
- **Checks of the graph's own accuracy.**

To keep review effort manageable, the new life events rely mainly on the LLM judge (Route 2),
with a capped number of profiles. This becomes the evaluation base the other experiments are
judged on.

### Workstreams

This experiment has workstreams rather than arms.

| # | Workstream | What it involves |
|---|---|---|
| W1 | LLM-judged evaluation (Route 2) | Bereavement, retirement and new job |
| W2 | Answer keys (Route 1) | The same three, built from their step-by-step guides |
| W3 | Counterfactual pairs | 10 to 20 base profiles per life event, each with one fact changed |
| W4 | Severity ratings | Tag each answer-key step by consequence; report severity-weighted recall |
| W5 | Reliability | 5 plans per profile on a subset |
| W6 | Graph accuracy and completeness | Check the graph's own data against its sources |

R-SG and R-WEB are also run twice each on every new life event, and R-CHAT later, so every
experiment can be compared across all five.

### How we'll judge it

- Every workstream runs end to end.
- The noise floor is known for each life event.

### What needs building

**Data, for each new life event**

- **Content.** A subgraph file in `data/subgraphs/`, in the existing format
  (`life_event`, `nodes` with `content_id`, `base_path`, `title`, `description`,
  `document_type` and `details`, then `edges`).
  - Extract it from the GOV.UK knowledge graph in the same way as the existing ones; the
    repo-root `data/nodes_df.csv` and `edges_df.csv` may be enough.
  - Start from the step-by-step guide and the pages it links to.
- **Questionnaire and profiles.** `plans.py` builds the questionnaire, a person reviews it,
  then `plans.py` generates the profiles. `situations.py` needs entries in
  `data/situations.json`.
- **Weights.** `data/weights/<event>.json` needs a source of frequencies. Without one, report
  unweighted results only.
- **Answer key.** Run `truth.py map` against the step-by-step URL, have a person review the
  mapping, then run `truth.py build`.
- **Baselines.** Run R-SG and R-WEB on each new life event and store them with the other
  baselines (P0).

**New tooling**

- **Counterfactual pairs:** `counterfactuals.py`.
  - It takes base profiles and changes one answer, keeping only results the questionnaire
    allows (reusing the validation in `plans.py`).
  - Each pair records the expected difference. It comes from the answer key where one exists
    (Route 1), and from SME annotation otherwise.
  - The scorer compares how the plans' service URLs differ with that expected difference.
- **Severity:** a reviewed severity field on each step in the mapping file, with three levels:
  legal, financial or deadline loss; missed entitlement; advisory. `truth.py score` then
  reports severity-weighted recall.
- **Reliability:** run the harness with `-G 5` on a subset.
- **Graph accuracy.** `provenance.ts` refers to `verify:*` checks, but no verify scripts exist
  in this repo. Either port them or write a script that re-fetches each source URL, checks
  each quoted passage is still there, and reports the share of confirmed, inferred and
  unverified fields per life event.

**Planner:** no changes. This uses the baseline runtime.

### Done when

- [ ] All five life events run end to end with the LLM judge (Route 2).
- [ ] At least three have answer keys (Route 1).
- [ ] The counterfactual pairs have SME sign-off for at least one life event.
- [ ] The noise floor is known for each life event.

### Questions

**Open**

- Where do frequency weights for the new life events come from? (`weights.py` needs
  `data/weights/*.json`.) Without them, do we report unweighted results only?
- Is there SME time for severity ratings and counterfactual review, and roughly how many
  hours?

**Settled**

- The three extra life events are bereavement, retirement and starting a new job.
- *How might we avoid creating five auto-evaluation datasets, given the review overhead?*
  (Board question; this is a proposed answer.) Profiles are generated by code. The review
  effort sits in the questionnaire and in mapping answer keys. So:
  - use Route 2 only for new life events, reviewing the questionnaire but not every profile;
  - cap each life event at its 20 to 40 most common profiles;
  - use small, SME-reviewed sets of counterfactual pairs instead of full answer keys.

### Stickies from the board

- Use counterfactual profiles (change one fact, e.g. age, gender) to compare different
  approaches
- Evaluate consequential errors (as well as recall)
- Re-run SG accuracy and completeness evals on a larger set of (or all?) life event IDs
- Develop shared test profiles and checks against them, which could be reviewed by SMEs
- Evaluate reliability across approaches (consistency across runs)

---

## E4. Define node structure and metadata

| | |
|---|---|
| **Board item** | Node schema and metadata review / definition |
| **Axis / priority** | Best bets / Y |
| **Hypothesis** | More structure will increase recall and precision. *(We expect it to mainly reduce errors for unusual profiles; see the questions.)* |
| **Main measure** | Blocked and contradicted steps for rare profiles |
| **Depends on** | P0. Shares the metadata extraction script with E8. E7's tasks could become arm C3. |

### What we're testing and why

The graph describes eligibility and deadlines mostly in free text. It also has no way to say
one service is a more specific version of another. The evaluations show what this costs:

- the planner mixes up the two 185-day residency rules;
- it lists tests people can't take yet;
- it suggests services a baby is too old for.

This experiment defines a core set of metadata for every service, aligned with schema.org's
`GovernmentService`. It adds structured **preconditions** and **time windows**, so eligibility
can be checked mechanically and a service can be reported as "blocked until X". A further arm
adds a **parent and child hierarchy** between services.

We expect fewer wrong or impossible steps for unusual profiles, rather than higher recall.

### Proposed core metadata for each service

| Field | What it holds |
|---|---|
| `id`, `name` | |
| `content_id`, `govuk_url` | Links to the GOV.UK page |
| `owner` / `serviceOperator` | The organisation responsible |
| `action` | The verb: apply, register, notify, book |
| `actor` | Who does it (see E8) |
| `audience` | Who it's for |
| `jurisdiction` / `areaServed` | Where it applies (replaces `nations`) |
| `preconditions[]` | Machine-checkable conditions, for example "has a provisional licence" or "has lived in GB for 185 of the last 365 days" |
| `trigger` + window | What starts the clock and how long you have (replaces the free-text `deadline`) |
| `serviceOutput` | What you get, for example a licence or certificate |
| `availableChannel` | How to access it (already in `agentInteraction.methods`) |
| `parentId` | Its parent service, for the hierarchy |

### Arms

These cover driving and having-a-baby services only.

| Arm | What changes | What it tells us |
|---|---|---|
| **C0** | Current schema (= R-SG) | Baseline |
| **C1** | + preconditions and time windows: the 185-day residency rules on the test services, eyesight on licence services, baby-age windows on baby services. `check_eligibility` can return "blocked until X". Plan format unchanged. | Whether structured eligibility alone reduces errors |
| **C1b** | C1 + a "Blocked" step status in the plan | Whether the plan also needs to *say* a step is blocked. Kept separate so each change gets its own credit. |
| **C2** | C1 + hierarchy, for example "Book driving test" with the child "Book driving test for pupil" | Whether a hierarchy helps |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** the number of blocked steps listed, and the contradicted rate, for rare profiles,
  unweighted.
- **Must not get worse:** recall, precision and tokens.

### What needs building

**Graph schema** (`graph-data.ts`)

- Add optional fields to `ServiceNode`:
  - `content_id`, `action`, `audience`, `jurisdiction`, `serviceOutput` and `parentId`;
  - `preconditions`: a list of `{fact, operator, value, sourceUrl}`;
  - `trigger`: `{event, offsetDays, direction}`, where direction is before, after or within.
- Keep `nations` and `deadline` for now, so existing services still load.
- Because we can edit `graph-data.ts` directly, the new fields can live there. Variants control
  which arms see them, and C0 removes them.

**Rules and user details**

- `user-context.ts`: add the facts the preconditions need, for example:
  - days lived in GB in the last 12 months;
  - permission to live in GB;
  - meets the eyesight standard;
  - baby's age in weeks.

  Some already exist: `age`, `is_uk_resident` and `youngest_child_age`.
- `rules.ts`: evaluate preconditions. `check_eligibility` returns "blocked", with a reason and
  when it stops being blocked.

**Filling in the data**

- A new `scripts/extract-metadata.ts`, shared with E8. An LLM extracts each field from the
  page text fetched through the Content API.
  - Each value is saved with the exact quoted passage it came from, in `provenance.json`
    through `provenance.ts`.
  - A value is marked "confirmed" only once that quote is found on the page.

**Hierarchy (C2)**

- `plan_journey` returns only top-level services, with a count of children. `get_service`
  returns the children.

**Blocked status in the plan (C1b)**

- `structured_outputs.py`: add `StepProgress.BLOCKED = "Blocked"`, and show it in the
  frontend.
- `relevance_prompt.md`: treat a correctly blocked task as relevant, not contradicted.
- Scoring: count a blocked step as correct when the answer key marks it as legally blocked.
- C1b uses its own arm prompt.

### Done when

- [ ] The core metadata is agreed and written as a TypeScript type.
- [ ] The driving and having-a-baby services are filled in, with sources.
- [ ] C0 to C2 have been reported.

### Questions

**Open**

- Proposed granularity rule: a service is the smallest unit with its own GOV.UK start page or
  its own eligibility. Agree, or suggest an alternative?
- Should the hierarchy be written by hand, or derived from the GOV.UK taxonomy, step-by-step
  structure or mainstream browse pages? Deriving it from step-by-steps would leak the answer
  key.
- We expect this to improve precision and relevance for rare profiles more than recall, since
  driving recall is limited by coverage. Can we restate the hypothesis?
- Is the plan format (`Task` and `StepProgress`) in scope to change at the same time?
- GOV.UK says 185 days for the residency rules, but the sticky says 180. Which source is meant?

### Stickies from the board

- Establish node granularity (e.g. is "book driving test" separate from "book driving test for
  pupil"?)
- Better track trigger event and deadline time windows (e.g. 180-day residency requirement)
- Define a manifest for each node
- Identify the core metadata properties that transactions and services need across different
  use cases (e.g. role, action, time window + trigger event, owner). schema.org examples for
  GovernmentService, like jurisdiction.

---

## E6. Remove edges from the graph

| | |
|---|---|
| **Board item** | Remove edges from service graph |
| **Axis / priority** | Low hanging fruit / Y |
| **Hypothesis** | A flat service graph will generate plans of the same quality as the current service graph. |
| **Main measure** | F1, as a non-inferiority test |
| **Depends on** | P0. Arm D4 depends on E3. |

### What we're testing and why

The graph's edges link services together, and the planner finds a life event's services by
following them from a few entry points. Almost all of them (288 of 301) are loose "related"
links. Only 13 say one service must come before another.

This experiment asks whether the edges earn their keep. If a flat list of each life event's
services gives plans that are just as good, the graph becomes simpler to build and maintain.

**For a fair test, every arm gives the planner the same set of services; only the edges
differ.** Simply deleting the edges would shrink every journey to its entry points and fail for
the wrong reason.

Success means no meaningful drop in quality, which makes this a non-inferiority test. It comes
with a new measure of whether plans put steps in the right order.

### Arms

| Arm | What changes | What it tells us |
|---|---|---|
| **D0** | Current graph (= R-SG) | Baseline |
| **D1** | Flat: each life event lists every service it currently reaches. No edges; order by deadline and "mention proactively" only. | Whether edges matter at all |
| **D2** | D1 + the 13 REQUIRES edges | Whether the loose RELATED edges add anything |
| **D3** | "Just edges": names, URLs and edges, with service content removed | Whether the structure alone carries the value |
| **D4** | *Later, needs E3 data.* RELATED edges weighted by synthetic-profile walks and public statistics. | Whether weighting improves on the current edges |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** F1, which must be no worse than the baseline by more than an agreed margin. The
  proposed margin is −0.03 F1 and −0.02 relevance, fixed before the run.
- **Also reported:** ordering correctness, tokens and response time.

### What needs building

**Graph variants** (`graph-variants.ts`)

- **`flat`:** for each life event, work out the services the current graph reaches (using
  `buildJourney` before removing anything), list them all as entry points, and remove all
  edges.
- **`requires-only`:** the same services, keeping only the REQUIRES edges.
- **`just-edges`:** services reduced to ID, name, `govuk_url` and department.
- **Check `graph-engine.ts` copes with no edges.** The ordering step must still return a
  single phase, and the ranking must fall back to deadline and "proactive" without errors.

**Planner**

- No prompt change, to keep the comparison clean. `plan_journey` still returns `requires` and
  `enables`, now empty. Note whether the planner is confused by the prompt's description of
  phases.

**Evaluation**

- **Ordering measure.** A new `metrics/ordering.py`. It maps each plan's steps to step-by-step
  step numbers (using the existing mapping in `run_app.py`), ignores unmatched steps, and
  scores how closely the plan's order matches the guide's (Kendall's tau). Results are
  averaged per profile.
- **Multi-event journeys.** Journeys such as "having a baby + losing your job" rely on edges to
  remove duplicate services. Hand-build about 10 such situations to check D1 doesn't break
  them.

**Deploying:** three arms (D1 to D3), as in P0.

### Done when

- [ ] D0 to D3 have run.
- [ ] We've decided whether to keep or drop each type of edge, with the ordering measure
      reported.

### Questions

**Open**

- Is the margin (−0.03 F1, −0.02 relevance) acceptable, or should it come from the measured
  noise floor?
- For weighted edges (D4), which public statistics are available, for example DVSA, DWP
  Stat-Xplore and ONS births? Is user analytics data available?
- Do we need a set of multi-event profiles to test D1 fairly?

### Stickies from the board

- "Flat" SG: remove edges entirely
- Generate edge weights from user data
- Experiment with a "just edges" SG?
- "Weighted" edges based on public stats: use synthetic profiles to walk the graph
  (node + context + stats ≈ edge weight)

---

## E7. Represent tasks in the graph (moonshot)

| | |
|---|---|
| **Board item** | Tasks represented in SG |
| **Axis / priority** | Moonshots / Y |
| **Hypothesis** | Representing tasks in nodes will increase recall, precision and content quality. |
| **Main measure** | Recall |
| **Depends on** | P0, and IA review time. Could be merged with E4 as arm C3. |

### What we're testing and why

The graph is made of services, but people think in tasks. "Prepare for your theory test", for
example, involves guidance, a booking service and a practice tool.

This experiment tests whether a **task layer** gives plans that are more complete and are
organised the same way from one run to the next. Each task groups the services and guidance
pages it needs.

- **Where tasks come from.** An LLM clusters GOV.UK pages into tasks, and information
  architects review them. They aren't copied from step-by-step guides, because that would leak
  the answer key.
- **If it works,** a later arm goes further and redefines the graph's nodes as tasks.
- **Overlap with E4.** Tasks are effectively the top level of E4's hierarchy.

### Arms

| Arm | What changes | What it tells us |
|---|---|---|
| **T0** | Current graph (= R-SG) | Baseline |
| **T1** | + a task layer (ID, name, description, services, guidance pages). `plan_journey` returns tasks with their services inside. | Whether tasks help |
| **T1-upper** | Tasks taken from the step-by-step steps. *Reported separately, as an upper bound.* | The most tasks could achieve |
| **T2** | *Only if T1 works.* Nodes redefined as tasks, with services as attributes. | Whether going further helps |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** recall.
- **Also reported:**
  - structure consistency (0.03 for having a baby today);
  - precision;
  - a content-quality score from an LLM judge.

### What needs building

**Task data**

- A new `scripts/cluster-tasks.ts`. An LLM groups the life event's pages (title, description,
  type) into tasks and writes `data/tasks/<event>.json`. IA reviewers edit that file.

**Graph**

- Add a `Task` type to `graph-data.ts`, and a `tasks` list on each life event.
- A `tasks` variant in `graph-variants.ts`. Its `plan_journey` response groups services under
  tasks, with guidance pages as task-level links.
- Optionally, a `get_task(id)` tool.

**Planner**

- An arm prompt: build plan steps from tasks, and give each task's main page as
  `gov_service_url`.

**Evaluation**

- **Matching tasks to steps.** `run_app.py` matches tasks to guide steps by the URL they cite.
  For tasks without a single URL, use a rule such as "it matches if any of the task's service
  or guidance URLs matches a step".
- **Content quality.** A new `metrics/content_quality.py` and prompt, scoring clarity,
  actionability and whether the next step is right. Calibrate it against SME scores on about
  20 plans before use.

**Deploying:** T1 and T1-upper, as in P0. T2 is a larger rewrite of the node model and is out
of scope until T1 reports.

### Done when

- [ ] IA has reviewed the task lists for driving and having a baby.
- [ ] T0 and T1 have run.
- [ ] We've decided whether to go ahead with T2.

### Questions

**Open**

- Is IA support confirmed, and when? Reviewing the task lists is on the critical path.
- How do we define content quality? Proposed: a judge rubric (clarity, actionability, right
  next step) calibrated with SMEs on 20 plans.
- Merge with E4's hierarchy, or keep separate?
- What rule matches tasks to guide steps when a task has no single URL?

### Stickies from the board

- We might get IA support on modelling entities
- Add a task layer to SG for selected life events
- Redefine nodes as tasks, not services

---

## E8. Represent different people (actors) (moonshot)

| | |
|---|---|
| **Board item** | Representing different actors in service graph |
| **Axis / priority** | Moonshots / Y |
| **Hypothesis** | Representing different actors in metadata will increase recall, precision and content quality. |
| **Main measure** | Contradicted steps for profiles where the user's role varies |
| **Depends on** | P0. E3, for bereavement profiles and counterfactual pairs. Shares the metadata extraction script with E4. |

### What we're testing and why

Many government services are done by one person on behalf of another. Examples include:

- an executor dealing with an estate;
- a partner claiming paternity pay;
- an attorney acting under a lasting power of attorney.

The graph doesn't record who does a service or for whom. So the planner can give a task to the
wrong person, or leave out steps that belong to someone else.

This experiment defines a set of **actors**. It tags each service with who performs it, who
it's for and who can act on their behalf. It then tests whether plans become more accurate for
people in those roles. A second arm lets plans themselves say who should do each task.

It needs evaluation profiles where the user's role varies. So it depends on E3's bereavement
profiles, and on new partner and birth-parent pairs for having a baby.

### Draft set of actors

- Applicant (self)
- Partner
- Birth parent
- Child or dependant
- Deceased
- Executor or administrator
- Carer or appointee
- Attorney (LPA)
- Employer
- Supervising driver or instructor

### Arms

| Arm | What changes | What it tells us |
|---|---|---|
| **R0** | Current graph (= R-SG) | Baseline |
| **R1** | Actor tags (performer, subject, on behalf of) included in `plan_journey` results | Whether the planner uses actor information |
| **R2** | R1 + an actor field on each task in the plan, so plans say who does what | Whether plans need to show it explicitly |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** the contradicted rate for profiles where the user's role varies.
- **Also reported:**
  - recall on steps specific to one person's role;
  - a new judge check: "task attributed to the right person".

### What needs building

**Graph**

- Add an `Actor` type and `node.actors` (`performer`, `subject`, `onBehalfOf[]`) to
  `graph-data.ts`. Fill them in with `scripts/extract-metadata.ts` (shared with E4), saving the
  quoted source passage in `provenance.json`.
- An `actors` variant in `graph-variants.ts`. R0 removes the tags; R1 and R2 include them in
  `plan_journey` results.
- `user-context.ts`: add the user's role in the situation (for example birth parent, partner,
  executor), so `check_eligibility` can use it.

**Planner (R2 only)**

- `structured_outputs.py`: add `Task.actor`, a choice from the actor set.
- An arm prompt: assign an actor to each task.
- Frontend: show who each task is for.

**Evaluation**

- **Role-swap pairs.** Use E3's `counterfactuals.py` to build pairs with the same situation
  but a different role: birth parent and partner for having a baby, executor and partner for
  bereavement.
- **Judge check.** Add the actor check to `relevance_prompt.md`, or create a separate
  `actor_attribution_prompt.md` judge.

**Deploying:** R1 and R2, as in P0.

### Done when

- [ ] The set of actors is agreed.
- [ ] Services for having a baby and bereavement are tagged, with sources.
- [ ] R0 to R2 have run on the role-swap pairs.

### Questions

**Open**

- Driving barely involves other people, so this depends on E3. Agree to start with having a
  baby and bereavement?
- Should a plan be able to cover more than one person (a primary and a related user)? That's a
  frontend and plan-format change, beyond the graph.

**Settled**

- *What source can we use to define actors?* (Board question; this is a proposed answer.) The
  GOV.UK page text itself, extracted by an LLM with the exact quoted passage, so each tag can be
  checked. Use schema.org's `audience` as the vocabulary anchor, and the existing eligibility
  criteria and key questions as a cross-check.

### Stickies from the board

- Something about doing something on someone else's behalf, e.g. adult social care
- Something about multiple users being represented in a plan (primary vs related?), e.g.
  parental leave

---

## Summary tables

The same information as the sections above, condensed into one row per board item. It's split
into two tables so it can be read without scrolling sideways.

### What and why

| ID | Board item | Axis | Priority | Hypothesis | Description and arms |
|---|---|---|---|---|---|
| P0 | Shared experiment protocol (added) | Not set | Y | None | Common method. Change one thing per arm, deploy one runtime per arm, measure noise first, and run arms at risk of leakage blocked and unblocked. Three reference baselines, run once and reused: R-SG (current graph), R-WEB (search and fetch only, as in the POC), R-CHAT (Chat vector store, later). |
| E1 | Complement SG with another source of content (chat store / Content API) | Best bets | Y | Adding a lookup against other sources of government content (a) improves recall and (b) improves content quality. | Graph as a wayfinder, plus GOV.UK lookups. Arms A0 to A4: read a page through the Content API; + search; + allowlisted fetch; a wayfinder-only graph + search. |
| E2 | Review inclusion/exclusion criteria for SG | Not set | Y | Including more pages in the service graph improves recall without harming precision. | Audit what the graph includes (13/92 driving, 22/187 having-a-baby pages), then widen inclusion. Arms B0 to B4: + transactions; + linked guidance; the whole life event; step-by-step pages (leaky). |
| E3 | Broader evaluation of SG | Best bets | Y | Running over more life events will provide a stronger signal of which experiments to run. | Add bereavement, retirement and new job, plus counterfactual pairs, severity ratings, reliability runs and graph accuracy checks. No arms; reference baselines run on each new life event. |
| E4 | Node schema and metadata review / definition | Best bets | Y | More structure will increase recall and precision. | Core metadata aligned with schema.org GovernmentService; structured preconditions and time windows, so services can be "blocked until X"; hierarchy. Arms C0, C1, C1b (+ Blocked status), C2 (+ hierarchy). |
| E6 | Remove edges from service graph | Low hanging fruit | Y | A flat service graph will generate plans of the same quality as the current service graph. | Test whether edges add value, with each life event's services held constant. Arms D0 to D4: flat; REQUIRES only; just edges; weighted edges (later). Non-inferiority test. |
| E7 | Tasks represented in SG | Moonshots | Y | Representing tasks in nodes will increase recall, precision and content quality. | Add a task layer grouping services and guidance, clustered by an LLM and reviewed by IA. Arms T0, T1, T1-upper (from step-by-steps), T2 (nodes as tasks, if T1 works). |
| E8 | Representing different actors in service graph | Moonshots | Y | Representing different actors in metadata will increase recall, precision and content quality. | Tag services with who does them, who they're for and who can act on their behalf. Arms R0, R1 (tags in graph results), R2 (+ actor on plan tasks). |
| | Add search terms, vocab to make SG easier to search | Low hanging fruit | N | | Not yet defined. |
| | Efficiency: compare approaches on latency and cost | Low hanging fruit | N | | Not yet defined. |
| | Establish highest impact use cases to prioritise coverage | Low hanging fruit | N | | Not yet defined. |
| | Integrate SG with some version of Local Answers knowledge store | Not set | N | | Not yet defined. |
| | Establish a graph maintenance model | Not set | N | | Not yet defined. |

### How and when

| ID | Stickies | What needs building | Open questions | Done when | Depends on |
|---|---|---|---|---|---|
| P0 | None | Graph variant and step-by-step blocking switches in the graph server; per-arm Lambda (deploy script), gateway and runtime in `agentcore.json`; per-arm prompts; arm label and `compare.py`; R-WEB tools copied from the POC; R-CHAT tool once access is agreed. | Baseline repeats affordable; cost ceiling per experiment; R-CHAT access and snapshot pinning; R-WEB fetch method. | R-SG and R-WEB run twice on driving and having a baby; one arm deployable and removable; `compare.py` table produced; Chat access requested. | None (R-CHAT needs Chat store access) |
| E1 | Edges + allowlisted web search; Chat knowledge bases; no content in the graph; track sources by content_id; metadata from the Content API. | `content-tools.ts` (page read, search, allowlisted fetch); step-by-step blocking; per-run cache; outbound access from the Lambda; arm prompt; recall by source; faithfulness judge. | Rate limits; guard against over-inclusion. (Content IDs, browser, leakage and Chat settled.) | A0 to A2 (A3 if needed) run blocked and unblocked; recall by source; decisions on A2 and A4. | P0 |
| E2 | None | `coverage_audit.py`; `generate-nodes.ts` builds minimal services from the Content API; `content_id` on `ServiceNode`; generated services as variants, listed as entry points. | Service vs guidance; how much metadata new services need; pair with E1 A2? | Audit published; B0 to B3 run; written inclusion criteria agreed. | P0; shares Content API code with E1 |
| E3 | Counterfactual profiles; consequential errors; accuracy and completeness evals; SME-reviewed shared profiles; reliability across runs. | Content, questionnaires, profiles, mappings and answer keys per life event; `counterfactuals.py`; severity in mappings; `-G 5` runs; port or replace the missing `verify:*` checks. | Frequency weights; SME time. (Life events and review approach settled.) | Five life events on Route 2, three on Route 1; SME-signed counterfactual pairs; noise floor per life event. | P0. E8 depends on this. |
| E4 | Node granularity; trigger events and time windows; node manifest; core metadata and schema.org. | New `ServiceNode` fields; new user facts; precondition checks in `rules.ts`; `extract-metadata.ts` with quoted sources; Blocked status in plan format, frontend, judge and scoring. | Granularity rule; hand-written vs derived hierarchy; restate hypothesis; plan format in scope; 185 vs 180 days. | Metadata agreed as a TypeScript type; driving and having-a-baby services filled in; C0 to C2 reported. | P0; shares extraction with E8 |
| E6 | Flat graph; edge weights from user data; just-edges graph; weighted edges from public stats. | Variants `flat`, `requires-only` and `just-edges`; check the engine copes with no edges; `ordering.py` (Kendall's tau); about 10 multi-event situations. | Margin vs noise floor; public stats for weights; multi-event profiles. | D0 to D3 run; keep or drop decision per edge type. | P0; D4 needs E3 |
| E7 | IA support; task layer for selected life events; nodes as tasks. | `cluster-tasks.ts`; `Task` type and `tasks` variant; arm prompt; task-to-step matching rule; content-quality judge calibrated on about 20 plans. | IA support and timing; content quality definition; merge with E4; matching rule. | IA-reviewed task lists; T0 and T1 run; go or no-go on T2. | P0; IA review time |
| E8 | Acting on someone else's behalf; multiple people in one plan. | `Actor` type and `node.actors` via `extract-metadata.ts`; `actors` variant; user role in `user-context.ts`; `Task.actor`, prompt and frontend; role-swap pairs and judge check. | Start with having a baby + bereavement; plans covering more than one person. (Actor source settled.) | Actors agreed; having-a-baby and bereavement services tagged; R0 to R2 run. | P0; E3 |
