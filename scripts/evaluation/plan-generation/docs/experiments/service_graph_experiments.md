# Service graph experiments

**Status:** draft for review, 4 December 2026.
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

All results come from driving and having a baby, the two life events that already have
answer keys and profiles. To fully evaluate these experiments, we'll need ground truth plans
for more life events; see [what we evaluate on](#what-we-evaluate-on).

**What we'll prioritise, and why.** After the shared setup (P0), four experiments come
first:

1. **E1. Add other sources of GOV.UK content.** This has the most potential to improve recall.
   Recall is held back by what the graph covers, not by the planner. The graph holds only about
   one in eight of the relevant GOV.UK pages. In driving, recall is 0.34 but would be 1.0 if
   the missing pages were reachable. Letting the planner search and read GOV.UK targets that
   gap directly. We start with one arm, A1: the graph plus the same GOV.UK search and
   page-fetch tools as the R-WEB baseline. Other arms follow only if A1's results justify them.
2. **E2. Review what the graph includes.** This attacks the same coverage gap from the other
   side, by adding missing pages to the graph, so it also has big potential. It writes one
   general inclusion rule that never selects pages using the step-by-step guides (the answer
   keys), freezes it, and tests it on driving and having a baby. There are two arms: the
   current graph (B0) and the rule-built graph (B1). With no held-out life events, its results
   are an optimistic estimate. Its audit needs no planner runs and can start straight away. It
   also tells us whether growing the graph beats searching around it (E1).
3. **E3. Remove edges from the graph.** This is the quickest: one configuration arm that
   removes the 288 RELATED edges (96% of all edges), with each life event's services and their
   order held constant. If plans are just as good, the graph becomes much simpler to build and
   maintain, and E2's rule only has to say which life events a node belongs to.
4. **E4. Make eligibility checkable.** This targets the errors that recall doesn't
   catch. Plans for unusual profiles list steps people can't take yet, for example because of
   residency or eyesight rules. They also suggest services a baby is too old for. The graph
   already has a rules engine, but most eligibility is still free text. E4 first diagnoses
   whether missing rules, the planner or the conversation agent cause these errors (no build
   needed). Only if missing rules matter does it run one arm (C1), translating the existing
   text into rules for driving and having a baby.

The rest follow later. **E5** (tasks) and **E6** (actors) are moonshots that depend on
review time from information architects (IA) and subject matter experts (SMEs), so they run
last. See the [suggested running order](#suggested-running-order).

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
10. [E3. Remove edges from the graph](#e3-remove-edges-from-the-graph)
11. [E4. Make eligibility checkable](#e4-make-eligibility-checkable)
12. [E5. Represent tasks in the graph](#e5-represent-tasks-in-the-graph-moonshot)
13. [E6. Represent different people (actors)](#e6-represent-different-people-actors-moonshot)
14. [Summary tables](#summary-tables)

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
| 3 | Should page fetching use HTML, as the POC did (comparable with its results), or the Content API (cleaner text)? Proposed: HTML for R-WEB and E1 arm A1; the Content API only as a later E1 arm (A2), if A1's results call for it. | P0, E1 |
| 4 | Is GOV.UK guidance (for example employment rights in pregnancy) in scope for the graph, or only services? Most missed steps are guidance, so this decides how much E2's rule can achieve. | E2 |
| 5 | Can the plan output change (a "Blocked" status, and a field saying who each task is for)? That also means frontend changes. Only needed for E4's later arm C1b. | E4 (later), E6 |
| 6 | Is information architecture (IA) support confirmed for reviewing task lists, and when? | E5 |
| 7 | Is a non-inferiority margin of −0.03 F1 and −0.02 relevance acceptable, or should it come from the measured noise? | E3 |

Each experiment's own section lists further, smaller questions.

---

## The experiments at a glance

| ID | Experiment | Question it answers | Board axis | Main measure |
|---|---|---|---|---|
| [P0](#p0-how-every-experiment-is-run) | How every experiment is run | How do we make results comparable and trustworthy? | Not set | Not applicable |
| [E1](#e1-add-other-sources-of-govuk-content) | Add other sources of GOV.UK content | Do plans improve if the planner can look up and search GOV.UK as well as using the graph? | Best bets | Recall |
| [E2](#e2-review-what-the-graph-includes) | Review what the graph includes | Does a general inclusion rule, applied the same way to every life event, improve recall without harming precision? | Not set | Recall |
| [E3](#e3-remove-edges-from-the-graph) | Remove edges from the graph | Are plans just as good without the loose "related" links between services? | Low hanging fruit | F1 and relevance (no worse) |
| [E4](#e4-make-eligibility-checkable) | Make eligibility checkable | Do structured eligibility rules, translated from the existing text, stop wrong or impossible steps? | Best bets | Blocked and contradicted steps |
| [E5](#e5-represent-tasks-in-the-graph-moonshot) | Represent tasks in the graph | Do task-level groupings make plans more complete and more consistent? | Moonshots | Recall |
| [E6](#e6-represent-different-people-actors-moonshot) | Represent different people (actors) | Do plans get better when the graph knows who does each service, and for whom? | Moonshots | Contradicted steps |

P0 isn't on the board; it was added because every experiment needs it. Experiments are
numbered in priority order. The board item "Broader evaluation of SG" has been descoped, so
all experiments use driving and having a baby only. Board items that aren't a priority have no
definition yet; see the [summary tables](#summary-tables).

---

## Suggested running order

1. **Set up (P0).**
   - Build the shared tooling.
   - Run the two reference baselines, R-SG and R-WEB, twice each.
   - At the same time, run the E2 coverage audit and E4's Step 0 diagnosis (neither needs
     planner runs), and request access to the GOV.UK Chat vector store, so R-CHAT can be added
     later without holding anything up.
2. **Cheap, high-signal experiments.** E3 is one configuration arm. Then E1 arm A1 (graph +
   GOV.UK search and fetch), which reuses the R-WEB tools: recall is limited by what the graph
   covers, so this should move it most. A1's results decide E1's later arms.
3. **Medium effort.** E2: write and freeze the rule, curate B1, then run it. E4: arm C1, if
   Step 0 passes the gate.
4. **Moonshots.** E5 and E6, once IA and SME review time is confirmed. Roll out E4's rules
   across the whole graph if C1 is adopted.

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
| **Role-swap pair** | Two profiles with the same situation but a different user role (for example birth parent and partner), used to check that the plan changes in the right way. |

---

## What we know already

These facts shaped the designs below.

### The graph is small, and its links are mostly loose

`graph-data.ts` has 244 services, 17 life events and 300 links between services ("edges").
Only **12 of the edges are REQUIRES**, meaning one service must come before another; the other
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
- **AgentCore Browser.** Available in London (eu-west-2), and the Strands tools package the
  planner already uses includes it. It has no built-in way to restrict which sites it visits,
  but it accepts Chromium enterprise policies: a managed policy that blocks everything except
  an allowlist (`URLBlocklist: ["*"]` plus `URLAllowlist`) does the job. Not planned for now
  (see E1).
- **Claude's built-in web search and fetch tools** take a domain allowlist, but aren't
  available on Bedrock, so they aren't an option for the planner.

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
- **Plans per profile:** 3, or 5 for experiments about consistency.

> **We need more ground truth plans.** Every experiment is scored against answer keys for just
> two life events. That's enough to see whether a change helps there, but not whether it
> generalises:
>
> - **E2** writes and scores its inclusion rule on the same two life events, so its results
>   are an optimistic estimate.
> - **E4's** rollout across the whole graph can only be checked where answer keys exist.
> - **E6** runs on having a baby only, because driving barely involves other people.
>
> To fully evaluate these experiments, we need ground truth plans for more life events. That
> means reviewed answer keys and profiles, ideally for life events with a GOV.UK step-by-step
> guide, such as bereavement (`/when-someone-dies`), retirement (`/plan-for-retirement`) and
> starting a new job (`/start-a-job`). This is out of scope for now, but adoption decisions
> should be revisited once that ground truth exists.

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
- **Non-inferiority experiments (E3)** use a margin agreed before the run instead.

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
    `sg-exp-e3-no-related`) with that arm's `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP`.
- **One gateway per arm** in `agentcore/agentcore.json`. Add an `agentCoreGateways` entry with
  a `lambdaFunctionArn` target pointing at the arm's Lambda, and copy the current inline tool
  schemas.
  - Keep the target name `govuk-graph-lambda-target`, so the tool names in `system_prompt.md`
    still match.
  - Check the field rules in `agentcore/.llm-context/agentcore.ts`.
- **One planner runtime per arm** in `agentcore.json`, for example `plannerExpE3NoRelated`. Use
  the same Dockerfile and `ANTHROPIC_MODEL`, and set `GRAPH_GATEWAY_URL` to the arm's gateway.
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
  actual hostname against a `WEB_ALLOWED_HOSTS` setting. For R-WEB it's `gov.uk`, `*.gov.uk`
  and `nidirect.gov.uk`, matching the POC's intent; E1 widens it. Everything else stays as in
  the POC, so results remain comparable.
- **Blocked runs.** A fetched HTML page doesn't say what type of page it is, so step-by-step
  pages are blocked by path. A small script lists them once from the Search API
  (`filter_content_store_document_type=step_by_step_nav`; 42 at the time of writing) into a
  data file. When `GRAPH_BLOCK_STEP_BY_STEP=true`, the fetch tool refuses those paths and
  searches add `reject_content_store_document_type=step_by_step_nav`.
- **Caching and logging.** Both tools cache responses per run (keyed by run ID and URL, in S3
  or DynamoDB), so repeated plans see the same content, and record when each page was
  retrieved. Both log every call. Back off on HTTP 429.
- **Reused by E1.** E1's first arm (A1) registers these same tools alongside the graph tools,
  so building R-WEB also builds most of E1.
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
- R-WEB: keep the POC's HTML fetch, or switch to the Content API? Proposed: HTML for R-WEB
  and E1 arm A1, so they stay comparable with the POC. The Content API becomes a later E1 arm
  (A2), if A1's results call for it.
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
| **Current scope** | **Arm A1 only.** The other arms come later, and whether we run them depends on A1's results. |
| **Depends on** | P0, including the R-WEB tools that A1 reuses. The faithfulness measure is built as part of this experiment. |

### What we're testing and why

The graph has to hold all the content the planner uses, yet it covers only about one in eight
of the relevant GOV.UK pages. This experiment tests whether plans improve when the graph acts
as a **wayfinder** and the planner can look up maintained GOV.UK content itself.

We start with the simplest version: **scoped web access**. Alongside the graph tools, the
planner gets the same two tools as the R-WEB baseline:

- search GOV.UK;
- fetch and read pages, limited to an allowlist of government sites.

Those tools have to be built for R-WEB anyway, so this arm costs very little extra. It also
reaches devolved and council websites, which the Content API can't.

Every tool call is logged with the page it returned. That shows whether a correct step came
from the graph or from a lookup, and lets us check the plan's facts against the source.

We expect recall to rise most, because the steps plans miss today are guidance pages that
aren't in the graph. The main risk is plans picking up irrelevant pages.

### Arms

**Current focus: A0 and A1 only.** The arms marked "later" are candidates. We'll decide which,
if any, to run once we have A1's results.

| Arm | What changes | What it tells us | When |
|---|---|---|---|
| **A0** | Nothing (= R-SG) | Baseline | Now |
| **A1** | Graph + R-WEB's `search_govuk` and `fetch_govuk_page` tools, with the allowlist widened to gov.scot, mygov.scot and gov.wales (these aren't under `.gov.uk`) | Whether scoped web access alongside the graph lifts recall | **Now** |
| **A2** | As A1, but pages are read through the GOV.UK Content API: cleaner text, a stable `content_id`, and links to the step-by-steps each page belongs to | Whether a cleaner, structured page source improves on HTML fetching | Later. Run if A1 shows HTML text is noisy or cut short, or that facts are wrong because of it |
| **A3** | "Wayfinder" graph (IDs, names, URLs and edges only; content removed) + A1's tools | Whether the graph needs to store content at all | Later. Run if A1 shows most correct steps come from lookups rather than the graph |
| **A4** | Graph + the GOV.UK Chat vector store | Whether the Chat store is a better content source than web access | Later. Needs R-CHAT access first (see P0) |

- **Leakage.** Every arm that can read GOV.UK runs twice, blocked and unblocked.
- **Link to R-WEB.** A1 is R-WEB plus the graph, so comparing A1 with R-WEB shows what the
  graph adds on top of search and fetch. Comparing A1 with R-SG shows what web access adds on
  top of the graph. One difference to bear in mind: A1's allowlist also includes the devolved
  sites, which only affects profiles in Scotland and Wales.
- **Also compared with** R-CHAT, once it exists (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** full-guide recall, split by where each step's page came from: the graph, a tool
  lookup, or neither.
- **Must not get worse:** precision, the rate of irrelevant out-of-guide steps, fact
  consistency, faithfulness, tool calls, tokens and response time.
- **What A1's results decide.** Whether to adopt A1, and which later arms, if any, to run.

### What needs building (A1)

**Graph server**

- Reuse the R-WEB tools from P0 (`src/web-tools.ts`). A new variant,
  `GRAPH_VARIANT=graph-plus-web`, registers the graph tools *and* the two web tools.
- Widen the allowlist through the `WEB_ALLOWED_HOSTS` setting added in P0: gov.uk, `*.gov.uk`
  (which already covers council sites), nidirect.gov.uk, gov.scot, mygov.scot and gov.wales.
- Blocked runs use the step-by-step path blocklist from P0. Responses are cached per run, also
  from P0.

**Infrastructure**

- A Lambda, `sg-exp-e1-a1`, with `GRAPH_VARIANT=graph-plus-web`, outbound internet access to
  the allowed sites (check it isn't in a VPC without NAT), and a longer timeout.
- A gateway with the graph tool definitions plus the two web tools.
- A runtime, `plannerExpE1A1`, with its own prompt.

**Planner**

- An arm prompt, `agent/app/prompts/e1-a1.md`. It's the normal `system_prompt.md` plus
  guidance on the web tools:
  - use the graph first;
  - then search and fetch GOV.UK for steps the graph doesn't cover, and to check current
    facts;
  - cite the retrieved page as `gov_service_url` for any task built from it.

  This follows the POC's graph-arm prompt.

**Evaluation**

- `truth.py score`, or a wrapper around it, reads the arm's tool log and labels each matched
  step's URL:
  - in the graph (it's a `govuk_url` in `graph-data`);
  - retrieved (it appears in the tool log);
  - or neither.
- A new `metrics/faithfulness.py` with `faithfulness_prompt.md`: a judge that checks each
  task's facts (cost, deadline, eligibility) against the text of the page it cites, using the
  cached content.

**For the later arms, if we run them**

- **A2:** a `get_govuk_page(path)` tool that reads `https://www.gov.uk/api/content/<path>`
  and converts the body HTML to text. It returns title, description, `document_type`, body,
  `content_id`, `base_path`, `public_updated_at`, `ordered_related_items` and
  `part_of_step_navs`. Blocked runs refuse step-by-step pages and remove `part_of_step_navs`.
- **A3:** a `wayfinder` variant in `graph-variants.ts` that removes `desc`, `eligibility`,
  `financialData`, `agentInteraction` and `contactInfo`.
- **A4:** the R-CHAT search tool, registered alongside the graph tools.

### Done when

- [ ] A0 and A1 have run on driving and having a baby, with A1 run blocked and unblocked.
- [ ] Recall is reported by source.
- [ ] We've decided whether to adopt A1, and which later arms, if any, to run.

### Questions

**Open**

- What are the Search API's rate limits for bursty evaluation runs? (Responses are cached per
  run either way, for reproducibility.)
- Do we need a guard against over-inclusion, such as prompt rules on when to search?
- The fetch tool cuts pages to 6,000 characters, as in the POC. Is that enough for long GOV.UK
  guides? If not, that's a reason to run A2.

**Settled**

- *Start with web access, not the Content API or the Chat store.* A1 reuses the R-WEB tools
  and reaches devolved and council sites. The Content API (A2) and the Chat store (A4) are
  later options.
- *Can we use the built-in browser via Bedrock, restricted to certain sites?* (Board question.)
  The AgentCore Browser is available in London and can be restricted to an allowlist with a
  managed Chromium policy. Claude's own web search and fetch tools aren't available on
  Bedrock. It isn't planned, though: GOV.UK pages are server-rendered, so A1's plain fetch
  tool gets the same text faster, with fewer tokens, and can be cached.
- *Does the Content API need content IDs stored in the graph?* (Board question.) No. It looks
  pages up by path, and every service already has its `govuk_url`. Storing `content_id` is
  still worthwhile, because paths get redirected but content IDs don't change. This matters
  only if A2 runs.
- *Leakage.* Every arm that can read GOV.UK runs blocked and unblocked, and both results are
  reported.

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
| **Hypothesis** | A general, written inclusion rule, applied the same way to every life event, improves recall without harming precision. |
| **Main measure** | Full-guide recall |
| **Arms** | **B0** (current graph) and **B1** (graph built by the frozen rule) only |
| **Depends on** | P0. Best compared with E1 arm A1, which may reach the same recall without growing the graph. |

### What we're testing and why

Nobody has written down what earns a page a place in the graph. The upstream repo builds
`graph-data.ts` by hand, one sourced and verified node at a time, and in practice it holds
mostly transactional services. A check of what each life event's `plan_journey` reaches shows
recall is lost in two ways:

- **Not in the graph.** The missed driving steps (eyesight and legal rules, lessons and the
  Highway Code, theory practice, Pass Plus) are guidance pages, and none is in the graph.
- **In the graph but not reached.** 13 graph nodes match pages in the driving evaluation
  content, but the driving journey reaches only 5 of them (the provisional licence, both
  tests, vehicle tax and selling a vehicle). For having a baby, 12 of the 24 matching nodes
  aren't reached, including plausible conditional steps such as Care to Learn, the Childcare
  Grant and DLA for children.

So the rule has to say both **which pages become nodes** and **which life events each node is
attached to**.

**Limiting bias.** The obvious approach, adding the pages that close the steps we know were
missed, would score well but only proves we can fit the answer key. We want a rule that could
be applied to any life event, so:

1. **Audit driving and having a baby,** then write the rule.
2. **Never select pages using the step-by-step guides.** They *are* the answer keys. Candidate
   pages must come from elsewhere: mainstream browse topics, the GOV.UK taxonomy,
   `ordered_related_items`, or upstream's gap lists (`docs/missing-services.md`,
   `docs/org-coverage-gaps.md`).
3. **Freeze the rule** (a dated, versioned file in the repo) before scoring B1.
4. **Apply it unchanged** to both life events, then score it.

**Known limitation.** There are no held-out life events: the rule is written and scored on the
same two. Its results are therefore an optimistic estimate of how it would do on a new life
event, and are labelled as such. The safeguards above reduce the bias but don't remove it.

### Arms

| Arm | Graph | What it tells us |
|---|---|---|
| **B0** | Current graph (= R-SG) | Baseline |
| **B1** | Current graph plus the nodes and life-event links chosen by the frozen rule | Whether a general inclusion rule improves plans |

Also compared with R-WEB, and later R-CHAT (see P0), and with E1 arm A1. Baseline runs are
reused.

Hand-picked "ceiling" arms (adding exactly the pages that close known misses) were considered
and dropped. They would show how much coverage could buy at best, but not whether a general
rule works.

### How we'll judge it

- **Main:** full-guide recall for each life event, compared with B0 using the paired
  bootstrap and the P0 noise floor.
- **Adopt if:** recall improves above the noise floor for both driving and having a baby, and
  nothing below gets noticeably worse for either.
- **Must not get worse:** precision, the rates of irrelevant and contradicted steps, the size
  of the `plan_journey` response, tokens and response time.
- **Also reported:** graph growth (nodes and edges added per life event), curation effort per
  node, and the head-to-head with E1 arm A1.

### What needs building

**1. Audit (no planner runs)**

- A new `scripts/evaluation/plan-generation/coverage_audit.py`.
  - **Inputs:** `data/subgraphs/*.json`, the answer key files, and the graph's nodes, edges
    and entry nodes (from `src/dump-graph.ts`).
  - **Outputs:** one row per answer-key step, labelled *covered and reached*, *in graph but
    not reached*, or *not in graph*, with the page and its `document_type`. It's used to draft
    the rule, not to pick nodes.

**2. The rule**

- `docs/experiments/e2_inclusion_rule.md`: the written rule, with a version and the date it
  was frozen. It covers which pages become nodes (by document type and by what the page
  describes, for example a requirement or a decision) and how a node is attached to a life
  event (entry nodes and edges).
- A new `scripts/evaluation/plan-generation/candidate_pages.py` that applies the mechanical
  parts of the rule and lists candidate pages for any life event.
  - Its inputs must not include step-by-step guides. A test fails the build if any candidate
    was found through a `step_by_step_nav` page.
  - Check how the existing `data/subgraphs/` files were built. If they start from the
    step-by-steps, they can't be the candidate source.

**3. Curating the new nodes**

- Add the candidates to `graph-data.ts` the upstream way. Follow the upstream CLAUDE.md steps
  (node, edges, entry nodes, type checks), with every field pointing at a source.
- An LLM may draft each node with quoted sources. The `verify:*` checks then confirm it, and a
  person reviews it.
- **Port the checks.** `provenance.ts` refers to `verify:*` checks, but no verify scripts exist
  in this repo. Port them from upstream, or write a script that re-fetches each source URL and
  checks each quoted passage is still there.
- If guidance is in scope (decision 4), add a `guidance` value to `serviceType`, so plans and
  scoring can tell guidance and services apart.
- Add an optional `content_id` to the `ServiceNode` type.
- Gate the additions behind a `rule-v1` variant in `graph-variants.ts`, so B0 and B1 run from
  the same code.

**Deploying:** one arm per variant, as in P0.

### Done when

- [ ] The audit for driving and having a baby is published.
- [ ] The rule is written and frozen before B1 is scored.
- [ ] B1 is built for driving and having a baby, with every new field sourced.
- [ ] B0 and B1 have run, with results labelled as an optimistic estimate.
- [ ] An adopt or reject decision is recorded, alongside the E1 A1 comparison.

### Questions

**Open**

- Is guidance (for example employment rights during pregnancy) in scope, or only services?
  The audit suggests most missed steps are guidance, so this decides how much the rule can
  achieve.
- Which candidate source is best: browse topics, the taxonomy, `ordered_related_items`, or a
  mix? It must not lean on step-by-step guides.
- How much curation effort is affordable? If it's too much, the rule may need to be narrower.
- If B1 is adopted, should the rule be tried on a new life event before rolling it out across
  the graph? That would need answer keys and profiles for that life event.

**Settled**

- We can edit `graph-data.ts` directly. Arms run as variants, and winners are merged.
- New nodes meet the upstream sourcing standard. Auto-generated minimal nodes aren't used.
- Only B0 and B1 run. Hand-picked ceiling arms and a step-by-step arm were dropped, because
  they fit the answer key.
- No held-out testing. Broader evaluation was descoped, so the rule is written and scored on
  driving and having a baby only.

---

## E3. Remove edges from the graph

| | |
|---|---|
| **Board item** | Remove edges from service graph |
| **Axis / priority** | Low hanging fruit / Y |
| **Hypothesis** | Without its RELATED edges, with each life event listing its services directly, the graph produces plans of the same quality as the current graph. |
| **Main measure** | F1 and relevance, as a non-inferiority test |
| **Current scope** | **One arm, D1: RELATED edges removed, services and ordering unchanged** |
| **Depends on** | P0 |

### What we're testing and why

The engine uses edges for three things:

1. **Discovery.** `plan_journey` searches outwards over *both* edge types from each life
   event's entry nodes, so the RELATED edges decide which services appear in a journey.
2. **Ordering.** The phases come from a topological sort over the **12 REQUIRES edges only**.
   RELATED edges have no effect on order.
3. **Hints.** The `enables` list in `plan_journey` and `relatedServices` in `get_service`
   include RELATED edges.

The 288 RELATED edges are 96% of the edges. They're written by hand, and they're the hardest
part of the graph to source and check, because a "related" link has no passage on GOV.UK to
point at. They also do discovery poorly: the driving journey reaches only 5 of the 13
driving-related nodes in the graph (see E2).

So the question is whether the RELATED edges earn their keep. If plans are just as good when
each life event simply lists its services, the graph is simpler to maintain, and E2's
inclusion rule only has to say which life events a node belongs to, not which edges to draw.

**For a fair test, the arm gives the planner exactly the same services in exactly the same
order.** Simply deleting the edges would shrink every journey to its entry points and fail
for the wrong reason. Holding the services constant means the only thing that changes is the
"related" hints the planner sees.

Success means no meaningful drop in quality, which makes this a non-inferiority test.

### Arms

| Arm | What changes | What it tells us | When |
|---|---|---|---|
| **D0** | Current graph (= R-SG) | Baseline | Now |
| **D1** | Each life event's `entryNodes` replaced by every service its journey reaches now; RELATED edges removed; REQUIRES edges kept | Whether the RELATED edges add anything beyond discovery | Now |
| **D2** | D1 with the REQUIRES edges removed too (fully flat) | Whether the 12 REQUIRES edges are needed for ordering | Later, optional. Needs an ordering measure. |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Main:** F1 and relevance, each no worse than D0 by more than a margin fixed before the
  run. Proposed: −0.03 F1 and −0.02 relevance, or the P0 noise floor if that's larger (see
  decision 7).
- **Also reported:** tokens and response time (the `plan_journey` response gets slightly
  smaller).
- **Decision:** if D1 passes, stop maintaining RELATED edges and list services on each life
  event instead. If it fails, keep them, and look at which hints the planner relied on.

### What needs building

**Graph variant** (`graph-variants.ts`)

- **`no-related`:** for each life event, run `buildJourney` on the unchanged graph, set
  `entryNodes` to every service it returns, then remove all RELATED edges. About 20 lines.
- **A check** that compares `buildJourney` output for D0 and D1 for every life event: the
  same services in the same phases, with only `enables` differing. Run it in CI or before
  deploying. A journey covering several life events gets the same services either way,
  because each life event's reach is computed separately and then combined.

**Planner:** no prompt change, to keep the comparison clean.

**Evaluation:** the existing metrics only. Ordering can't change in D1, so no new ordering
measure is needed.

**Deploying:** one arm, as in P0.

### Done when

- [ ] The D0-vs-D1 journey check passes for every life event.
- [ ] D1 has run on driving and having a baby.
- [ ] A keep or drop decision on RELATED edges is recorded.

### Questions

**Open**

- Is the margin (−0.03 F1, −0.02 relevance) acceptable, or should it come from the measured
  noise floor?
- Does the planner's prompt lean on `enables` or `relatedServices` anywhere? If so, note it
  when reading the results, but don't change the prompt for D1.

**Settled**

- Services are held constant, so the arm tests the edges, not coverage.
- "Just edges" (service content removed) tests a different question, so it's covered by E1's
  later arm A3, not here.
- Weighted edges (from synthetic-profile walks, public statistics or user data) are dropped
  for now. They only make sense if RELATED edges survive D1.

### Stickies from the board

- "Flat" SG: remove edges entirely *(D1 now; fully flat as D2, later)*
- Generate edge weights from user data *(dropped unless RELATED edges survive)*
- Experiment with a "just edges" SG? *(covered by E1 arm A3)*
- "Weighted" edges based on public stats: use synthetic profiles to walk the graph
  (node + context + stats ≈ edge weight) *(dropped unless RELATED edges survive)*

---

## E4. Make eligibility checkable

| | |
|---|---|
| **Board item** | Node schema and metadata review / definition |
| **Axis / priority** | Best bets / Y |
| **Hypothesis** | Turning the graph's free-text eligibility and deadlines into structured rules reduces wrong or impossible steps for unusual profiles, without lowering recall. *(Restated from "More structure will increase recall and precision"; driving recall is limited by coverage, not structure.)* |
| **Main measure** | Blocked and contradicted steps for rare profiles |
| **Current scope** | **Step 0 (diagnosis), then arm C1 only if Step 0 shows missing rules cause a real share of the errors** |
| **Depends on** | P0. Shares the quoted-source check with E6. |

### What we're testing and why

The evaluations show plans going wrong for unusual profiles:

- the planner mixes up the two 185-day residency rules;
- it lists tests people can't take yet;
- it suggests services a baby is too old for.

Most of the structure needed to stop this already exists. `rules.ts` has machine-checkable
rule types (comparison, boolean, enum, dependency, deadline, and combinations of these), and
`check_eligibility` returns eligible, ineligible or needs more information. The gap is in the
data:

- **221 of 244 nodes describe eligibility in free text (`criteria`), but only 127 have
  structured `rules`.** For example, the theory test node states the 185-day residency rule
  three times in text, but its rules check only age and the provisional licence.
- **51 nodes have a free-text `deadline`, but only 15 have a deadline rule.** The deadline
  rule can say "within N days of an event", but not "not until".

So E4 doesn't define a new schema. It tests whether **translating the existing free-text
eligibility into the existing rule types** stops those errors.

Errors could also come from the planner not using the rules, or from the conversation agent
not collecting the facts they need. So E4 starts with a diagnosis that needs no build, and
only builds C1 if the data is part of the problem.

### Step 0: Diagnose where the errors come from

Using existing runs (tool logs from `tool-log.ts`, plans, and the judge's verdicts), sort every
blocked or contradicted step for rare driving and having-a-baby profiles into one of three
gaps:

| Gap | Meaning | Fix |
|---|---|---|
| **Data gap** | The node has no rule for that condition | Arm C1 (this experiment) |
| **Usage gap** | A rule exists, but the planner didn't call `check_eligibility`, or ignored the result | Planner prompt, not the graph |
| **Fact gap** | The rule needs a fact the conversation agent never collected | Conversation agent, or `get_required_information` |

**Gate:** build C1 only if data gaps account for a real share of the errors; propose at least
a third. Otherwise, write up the usage and fact gaps as findings for the planner and
conversation agent, and close E4.

### Arms

These cover the driving and having-a-baby nodes only.

| Arm | What changes | What it tells us |
|---|---|---|
| **C0** | Current graph (= R-SG) | Baseline |
| **C1** | Every free-text criterion and deadline on the nodes those journeys reach, translated into rules. `rules.ts` returns "not yet, until X" for a temporal failure (age, or an earlier step not done). Plan format unchanged. | Whether structured eligibility alone reduces errors |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

**Avoiding bias.** C1 converts *every* criterion on the reached nodes, not just those behind
known errors, so the result reflects a process that could be applied to the whole graph.

### How we'll judge it

- **Main:** the number of blocked steps listed, and the contradicted rate, for rare profiles,
  unweighted.
- **Must not get worse:** recall, precision and tokens.
- **Also reported:** how many criteria translated cleanly, how many needed a person, and how
  many couldn't be expressed in the existing rule types.

### What needs building

**Step 0**

- A new `scripts/evaluation/plan-generation/metrics/error_gaps.py`. For each blocked or
  contradicted step, it looks up the node, whether it has a rule for the condition, whether
  `check_eligibility` was called with the relevant fact, and whether the fact was in the
  profile. It outputs a table of gap types per life event.
- Check the tool logs from existing runs record enough for this. If not, rerun R-SG with
  logging on.

**Translating criteria into rules (C1)**

- A new `mcp-servers/service-graph/scripts/translate-criteria.ts`. For each reached node, an
  LLM turns `criteria`, `ruleIn`, `ruleOut` and `deadline` into entries of the existing `Rule`
  types. Each rule cites a passage quoted from the GOV.UK page, fetched through the Content
  API.
- **Automatic checks** on every proposed rule:
  - it parses against the `Rule` type;
  - its field exists in `UserContext`, or is added on purpose (for example days lived in GB in
    the last 12 months, or meets the eyesight standard);
  - the quoted passage is found on the page; otherwise the rule is marked unverified in
    `provenance.json`.
- **Profile tests.** Run each rule against the existing rare profiles (for example, under 185
  days' residency, or a baby over the age limit) and check the verdict is what the profile
  should get. A person reviews only the rules that fail, or that can't be expressed.
- Add the rules behind a `structured-rules` variant in `graph-variants.ts`, so C0 and C1 run
  from the same code.

**Rules engine**

- `rules.ts`: report a failing age or dependency rule as "not yet", with the reason and when
  it stops applying. Add a "not before" option to the deadline rule if the translation needs
  it.

**Deploying:** one arm per variant, as in P0.

### Done when

- [ ] The Step 0 gap table is published, with a go or no-go on C1.
- [ ] If go: the driving and having-a-baby criteria are translated, checked and sourced.
- [ ] If go: C0 and C1 are reported.

### Later, depending on C1's results

| Arm | What | Run if |
|---|---|---|
| **C1b** | C1 plus a "Blocked" step status in the plan (`StepProgress`, frontend, judge and scoring) | C1 shows the planner gets "not yet" verdicts but still lists those steps as things to do now |
| **Wider rollout** | Run `translate-criteria.ts` across every node | C1 is adopted |

### Moved out of E4

- **Core metadata schema** (schema.org `GovernmentService` alignment, `action`,
  `serviceOutput`, `owner`). It doesn't fix a measured error, so it becomes a separate schema
  tidy-up. Much of it is already there or can be derived: the owner is `dept`, the channel is
  `agentInteraction.methods`, the jurisdiction is `nations`, and `content_id` comes from a
  Content API lookup by path. `audience` moves to E6.
- **Hierarchy and the granularity rule** ("book driving test" vs "book driving test for
  pupil"). These go to E5, whose tasks are effectively the top level of a hierarchy.

### Questions

**Open**

- Is "at least a third of errors are data gaps" the right gate for building C1?
- Do the existing tool logs record which facts were passed to `check_eligibility`?
- Some criteria may not fit the existing rule types. Extend the types, or leave those
  criteria as text?

**Settled**

- GOV.UK and the graph both say 185 days for the residency rules, so the sticky's 180 is out
  of date.
- The plan format stays unchanged for C1. A Blocked status is only tested later, in C1b.
- E4 uses the existing rule types rather than a new schema.

### Stickies from the board

- Establish node granularity (e.g. is "book driving test" separate from "book driving test for
  pupil"?) *(moved to E5)*
- Better track trigger event and deadline time windows (e.g. 180-day residency requirement)
- Define a manifest for each node *(moved to the schema tidy-up)*
- Identify the core metadata properties that transactions and services need across different
  use cases (e.g. role, action, time window + trigger event, owner). schema.org examples for
  GovernmentService, like jurisdiction. *(moved to the schema tidy-up; role to E6)*

---

## E5. Represent tasks in the graph (moonshot)

| | |
|---|---|
| **Board item** | Tasks represented in SG |
| **Axis / priority** | Moonshots / Y |
| **Hypothesis** | Representing tasks in nodes will increase recall, precision and content quality. |
| **Main measure** | Recall |
| **Depends on** | P0, and IA review time. Takes over the hierarchy and granularity question moved out of E4. |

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
- **Hierarchy.** Tasks are effectively the top level of a service hierarchy, so the hierarchy
  and granularity question moved out of E4 sits here.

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
- Should E5 also settle node granularity ("book driving test" vs "book driving test for
  pupil")?
- What rule matches tasks to guide steps when a task has no single URL?

### Stickies from the board

- We might get IA support on modelling entities
- Add a task layer to SG for selected life events
- Redefine nodes as tasks, not services

---

## E6. Represent different people (actors) (moonshot)

| | |
|---|---|
| **Board item** | Representing different actors in service graph |
| **Axis / priority** | Moonshots / Y |
| **Hypothesis** | Representing different actors in metadata will increase recall, precision and content quality. |
| **Main measure** | Contradicted steps for profiles where the user's role varies |
| **Depends on** | P0. Shares the quoted-source check with E4. Takes `audience` from E4's moved-out metadata. |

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

It needs evaluation profiles where the user's role varies. Driving barely involves other
people, so it runs on having a baby only, with new birth-parent and partner pairs.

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
  `graph-data.ts`. Fill them in with `scripts/extract-metadata.ts`, reusing E4's quoted-source
  check, and save the quoted source passage in `provenance.json`.
- An `actors` variant in `graph-variants.ts`. R0 removes the tags; R1 and R2 include them in
  `plan_journey` results.
- `user-context.ts`: add the user's role in the situation (for example birth parent, partner,
  executor), so `check_eligibility` can use it.

**Planner (R2 only)**

- `structured_outputs.py`: add `Task.actor`, a choice from the actor set.
- An arm prompt: assign an actor to each task.
- Frontend: show who each task is for.

**Evaluation**

- **Role-swap pairs.** A new `metrics/role_swap.py` takes having-a-baby profiles and swaps the
  user's role between birth parent and partner, keeping only results the questionnaire allows
  (reusing the validation in `plans.py`). Each pair records the steps expected to change.
- **Judge check.** Add the actor check to `relevance_prompt.md`, or create a separate
  `actor_attribution_prompt.md` judge.

**Deploying:** R1 and R2, as in P0.

### Done when

- [ ] The set of actors is agreed.
- [ ] Services for having a baby are tagged, with sources.
- [ ] R0 to R2 have run on the role-swap pairs.

### Questions

**Open**

- Is having a baby alone enough? Bereavement is the richest case (executors, attorneys), but
  it would need its own profiles and answer key.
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
| E1 | Complement SG with another source of content (chat store / Content API) | Best bets | Y | Adding a lookup against other sources of government content (a) improves recall and (b) improves content quality. | Graph as a wayfinder, plus GOV.UK lookups. **Current scope: A1 only** (graph + R-WEB's GOV.UK search and allowlisted fetch). Later, depending on A1's results: A2 (Content API), A3 (wayfinder-only graph), A4 (Chat store). |
| E2 | Review inclusion/exclusion criteria for SG | Not set | Y | Including more pages in the service graph improves recall without harming precision. | Audit driving and having a baby (pages not in the graph vs in the graph but not reached), write one general inclusion rule without using step-by-steps, freeze it, and score it on the same two life events (an optimistic estimate). Arms B0 (current) and B1 (rule-built graph). |
| E3 | Remove edges from service graph | Low hanging fruit | Y | A flat service graph will generate plans of the same quality as the current service graph. | Test whether the 288 RELATED edges add value, with each life event's services and their order held constant. Arms D0, D1 (RELATED edges removed); D2 (fully flat) later, optional. Non-inferiority test. |
| E4 | Node schema and metadata review / definition | Best bets | Y | More structure will increase recall and precision. *(Restated: structured rules reduce wrong or impossible steps for unusual profiles.)* | Most eligibility is free text (127 of 244 nodes have rules). Step 0 diagnoses whether errors come from missing rules, the planner or missing facts; if missing rules matter, C1 translates the existing text into the existing rule types for driving and having a baby. Arms C0, C1; C1b (Blocked status) later. Schema tidy-up and hierarchy moved out. |
| E5 | Tasks represented in SG | Moonshots | Y | Representing tasks in nodes will increase recall, precision and content quality. | Add a task layer grouping services and guidance, clustered by an LLM and reviewed by IA. Arms T0, T1, T1-upper (from step-by-steps), T2 (nodes as tasks, if T1 works). |
| E6 | Representing different actors in service graph | Moonshots | Y | Representing different actors in metadata will increase recall, precision and content quality. | Tag services with who does them, who they're for and who can act on their behalf. Arms R0, R1 (tags in graph results), R2 (+ actor on plan tasks). |
| | Broader evaluation of SG | Best bets | Y | Running over more life events will provide a stronger signal of which experiments to run. | **Descoped.** All experiments use driving and having a baby only. |
| | Add search terms, vocab to make SG easier to search | Low hanging fruit | N | | Not yet defined. |
| | Efficiency: compare approaches on latency and cost | Low hanging fruit | N | | Not yet defined. |
| | Establish highest impact use cases to prioritise coverage | Low hanging fruit | N | | Not yet defined. |
| | Integrate SG with some version of Local Answers knowledge store | Not set | N | | Not yet defined. |
| | Establish a graph maintenance model | Not set | N | | Not yet defined. |

### How and when

| ID | Stickies | What needs building | Open questions | Done when | Depends on |
|---|---|---|---|---|---|
| P0 | None | Graph variant and step-by-step blocking switches in the graph server; per-arm Lambda (deploy script), gateway and runtime in `agentcore.json`; per-arm prompts; arm label and `compare.py`; R-WEB tools copied from the POC; R-CHAT tool once access is agreed. | Baseline repeats affordable; cost ceiling per experiment; R-CHAT access and snapshot pinning; R-WEB fetch method. | R-SG and R-WEB run twice on driving and having a baby; one arm deployable and removable; `compare.py` table produced; Chat access requested. | None (R-CHAT needs Chat store access) |
| E1 | Edges + allowlisted web search; Chat knowledge bases; no content in the graph; track sources by content_id; metadata from the Content API. | A1: `graph-plus-web` variant reusing the R-WEB tools; wider allowlist; arm Lambda, gateway, runtime and prompt; recall by source; faithfulness judge. | Rate limits; guard against over-inclusion; is the 6,000-character page cut enough? (Start with web access, browser, content IDs and leakage settled.) | A0 and A1 run (A1 blocked and unblocked); recall by source; decisions on adopting A1 and on the later arms. | P0, including the R-WEB tools |
| E2 | None | `coverage_audit.py`; frozen `e2_inclusion_rule.md`; `candidate_pages.py` (no step-by-step inputs); curated, sourced nodes behind a `rule-v1` variant; `content_id` and possibly a `guidance` type on `ServiceNode`; ported `verify:*` checks. | Guidance in scope; candidate source; curation effort; try on a new life event before rollout? | Audit published; rule frozen; B0 and B1 run; adopt or reject decided. | P0 |
| E3 | Flat graph; edge weights from user data (dropped for now); just-edges graph (covered by E1 A3); weighted edges from public stats (dropped for now). | `no-related` variant (about 20 lines); a check that D0 and D1 journeys hold the same services and phases. | Margin vs noise floor; does the prompt lean on `enables` or `relatedServices`? | Journey check passes; D1 run; keep or drop decision on RELATED edges. | P0 |
| E4 | Node granularity (moved to E5); trigger events and time windows; node manifest and core metadata (moved to a schema tidy-up). | `error_gaps.py` (Step 0); `translate-criteria.ts` with quoted-source and profile checks; new user facts; "not yet" verdicts in `rules.ts`; `structured-rules` variant. | Gate threshold; do tool logs record facts passed; criteria that don't fit the rule types. | Gap table and go or no-go; if go, criteria translated and sourced, C0 and C1 reported. | P0; shares the quoted-source check with E6 |
| E5 | IA support; task layer for selected life events; nodes as tasks. | `cluster-tasks.ts`; `Task` type and `tasks` variant; arm prompt; task-to-step matching rule; content-quality judge calibrated on about 20 plans. | IA support and timing; content quality definition; node granularity (from E4); matching rule. | IA-reviewed task lists; T0 and T1 run; go or no-go on T2. | P0; IA review time |
| E6 | Acting on someone else's behalf; multiple people in one plan. | `Actor` type and `node.actors` via `extract-metadata.ts`; `actors` variant; user role in `user-context.ts`; `Task.actor`, prompt and frontend; `role_swap.py` pairs and judge check. | Is having a baby alone enough?; plans covering more than one person. (Actor source settled.) | Actors agreed; having-a-baby services tagged; R0 to R2 run on role-swap pairs. | P0 |
