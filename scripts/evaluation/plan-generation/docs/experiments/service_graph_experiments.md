# Service graph experiments

**Status:** draft for review, 10 December 2026.
**Source:** the priority (Y) items on the service graph Mural board.
**Audience:** the Personalised Planning team.
**Owner:** the data science function, which designs and runs the experiments.
**Decisions:** made by the Personalised Planning team.

This document sets out experiments to test whether changes to the service graph make the
planner's plans better, or the system less complex and easier to maintain without compromising
performance. For each experiment it covers:

- what we're testing and why;
- the variants we'll compare;
- how we'll judge the result;
- what needs building;
- when it's done;
- what's still open.

## Purpose

The service graph is the planner's main source of knowledge about government services. It's
built and maintained by hand, so it's worth knowing whether it earns its keep, and what shape
it should take. These experiments give the Personalised Planning team evidence for three
decisions:

1. **Is the service graph worth maintaining, compared with search alone?** Answered by
   comparing the final champion with R-WEB, a planner that only has GOV.UK search and page
   fetching. If the graph can't beat search alone, that's the headline finding.
2. **What shape should the graph be?** How it should get the content it's missing (search
   while planning, or a bigger graph), and how much of it can be removed (edges, stored
   content) without plans getting worse.
3. **Where should curation effort go?** Which additions are worth the hand work of sourcing and
   checking: new nodes (E2), structured eligibility rules (E4), tasks (E5) or actors (E6).

The initial focus will be on points 1 and 2.

The data science function runs the experiments and reports each result. The Personalised
Planning team decides whether each winner is adopted.

### Changes

| Date | Change |
|---|---|
| 8 December 2026 | First draft for review. |
| 10 December 2026 | The graph is maintained upstream and copied here, so winners are proposed upstream rather than edited into the copy, and every run records the upstream graph version. |
| 9 December 2026 | Tool results are now captured by the planner and stored by the harness with each plan, rather than logged by the graph server. Consistency fixes throughout. |

## TL;DR

**What we're testing.** The experiments fall into three stacks, each asking a different
question about the service graph:

- **Coverage: find more of the right steps.** What's the best way to give the planner the
  GOV.UK content the graph is missing? E1 (search GOV.UK while planning), E2 (grow the graph
  with a written rule) and E5 (tasks).
- **Simplification: same quality, less graph.** How much of the graph can we remove without
  plans getting worse? E3 (drop the loose RELATED edges, 96% of all edges).
- **Right for this person: no wrong steps for this user.** Does richer data on each node stop
  plans giving steps that don't apply to the user? E4 (checkable eligibility) and E6 (actors, a
  moonshot).

**What's judged, and what a winner looks like.** Every arm is scored on the same
[scorecard](#the-scorecard-what-every-arm-is-judged-on). Each stack has one primary measure:
full-guide recall for Coverage, wrong (blocked or contradicted) steps for Right for this
person, and the number of hand-maintained items removed for Simplification. An arm **wins**
if:

- its primary measure improves by more than the run-to-run noise, with a 95% interval that
  excludes zero, testing both life events together (pooled) and with neither life event
  getting worse;
- we can be confident that none of its stack's two or three guardrails got worse by more than
  an agreed margin (a non-inferiority test);
- it stays within the budget for tokens and response time.

A simplification arm wins if quality is no worse (within an agreed margin) and the graph is
genuinely smaller. See [what counts as a win](#what-counts-as-a-win).

**How winners stack: a strict ratchet.** The current graph (R-SG) is the first **champion**.
Challengers run one at a time, each against the current champion. A winner is merged and
becomes the new champion. A loser changes nothing. The order is:

1. **E3**, Simplification. The cheapest (one configuration arm), and it shrinks the graph
   before anything is added to it.
2. **E1 arm A1**, Coverage. The biggest expected gain. Recall is held back by what the graph
   covers (0.34 in driving, but 1.0 on the steps the graph does cover), and A1 lets the planner
   search and read GOV.UK for what's missing.
3. **E2 arm B1**, Coverage. Grows the graph by a written rule. Because it runs on the
   champion, it tells us whether growing the graph adds anything on top of search.
4. **E4 arm C1**, Right for this person. Turns free-text eligibility into checkable rules, if a
   diagnosis of existing runs shows missing rules cause a real share of the wrong steps.
5. **E5 arm T1**, Coverage (moonshot). Adds a task layer. Depends on review time from
   information architects (IA).
6. **E6 arms R1, then R2**, Right for this person (moonshot). Adds actors. Depends on time from
   subject matter experts (SMEs).

The final champion is compared with R-SG, to show the total change, and with **R-WEB** (no
graph, just GOV.UK search and page fetching, as in the original POC), to show what the graph
adds. A third reference, **R-CHAT** (the GOV.UK Chat vector store), will be added later.

All results come from driving and having a baby, the two life events that already have
answer keys and profiles. To fully evaluate these experiments, we'll need ground truth plans
for more life events; see [what we evaluate on](#what-we-evaluate-on).

## Contents

1. [Purpose](#purpose)
2. [TL;DR](#tldr)
3. [How to review this document](#how-to-review-this-document)
4. [The experimental framework](#the-experimental-framework)
5. [Risks and limitations](#risks-and-limitations)
6. [Terms used](#terms-used)
7. [What we know already](#what-we-know-already)
8. [P0. How every experiment is run](#p0-how-every-experiment-is-run)
9. [E1. Add other sources of GOV.UK content](#e1-add-other-sources-of-govuk-content)
10. [E2. Review what the graph includes](#e2-review-what-the-graph-includes)
11. [E3. Remove edges from the graph](#e3-remove-edges-from-the-graph)
12. [E4. Make eligibility checkable](#e4-make-eligibility-checkable)
13. [E5. Represent tasks in the graph](#e5-represent-tasks-in-the-graph-moonshot)
14. [E6. Represent different people (actors)](#e6-represent-different-people-actors-moonshot)
15. [Summary tables](#summary-tables)

---

## How to review this document

You don't need to read it all. A reviewer will most likely want to:

1. **Read** [the experimental framework](#the-experimental-framework): the three stacks, the
   scorecard, what counts as a win, and the order experiments run in.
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
| 7 | **Margins and sensitivity, one step after the A/A runs.** What loss would we accept on each non-inferiority measure, and can the evaluation set measure changes that small? The team proposes margins from what matters to users, not from the data. Starting proposal: −0.03 for recall, precision and F1; −0.02 for relevance; +0.02 for the irrelevant-step rate; +0.01 (one percentage point) for the contradicted-step rate. After the A/A runs, each margin, and the gains we expect (for example +0.1 recall), are checked against the measured noise. Where the data can't resolve them, we add plans or profiles, or widen the margin deliberately and record why. The margins are then locked before step 1. The same margins limit how far the champion may drift from R-SG. | P0, all |
| 8 | What's the budget for tokens and response time, measured against R-SG? Proposed: median tokens per plan no more than 1.5 times R-SG's, and 95th-percentile response time within a limit the product can accept. Without a budget, E1 A1 would lose simply for using more tokens. | All (mainly E1) |

Each experiment's own section lists further, smaller questions.

---

## The experimental framework

### Three stacks

The experiments are grouped by what a win means, not by how they work.

| Stack | Question | Challengers | Primary measure | What a winner looks like |
|---|---|---|---|---|
| **Coverage** | What's the best way to give the planner the content the graph is missing? | E1 A1 (search and read GOV.UK), E2 B1 (grow the graph by a rule), E5 T1 (tasks). Later: E1 A2 and A4. | Full-guide recall | Higher recall than the champion, with no guardrail breached and within budget |
| **Simplification** | How much of the graph can we remove without plans getting worse? | E3 D1 (drop RELATED edges). Later: E1 A3 (drop node content), E3 D2 (drop REQUIRES edges). | Hand-maintained items removed (edges, fields), with F1 and relevance no worse | A smaller graph that passes the non-inferiority test |
| **Right for this person** | Does richer data on each node stop plans giving steps that don't apply to this user? | E4 C1 (checkable eligibility), E6 R1 and R2 (actors). Later: E4 C1b. | Blocked and contradicted steps on rare and role-swapped profiles | Fewer wrong steps than the champion, with recall no lower |

- **E4 and E6 belong together.** Both add data that the planner checks against the user, both
  are judged on wrong steps for unusual profiles, and both use the same quoted-source check.
- **E5 is a Coverage challenger.** Its main measure is recall, and its task layer is another way
  of bringing guidance into the graph, in competition with E2.
- **Cross-links.** E1 A3 only makes sense if A1 is adopted. E3 makes E2 simpler: new nodes are
  attached to life events through their entry nodes, not through RELATED edges.

### The scorecard: what every arm is judged on

Each stack is decided by one primary measure and two or three guardrails. Tokens and response
time are a budget.

| Stack | Primary measure | Guardrails | Budget |
|---|---|---|---|
| **Coverage** | Full-guide recall | Precision, irrelevant-step rate, contradicted steps | Tokens, response time |
| **Simplification** | Hand-maintained items removed, with F1 and relevance no worse | Recall, contradicted steps | None (reported only) |
| **Right for this person** | Blocked and contradicted steps, on rare profiles | Recall, precision | Tokens, response time |

- **What the guardrails protect against.** Coverage: adding content mustn't bring in wrong or
  irrelevant steps. Simplification: removing structure mustn't lose steps or add wrong ones.
  Right for this person: cutting wrong steps mustn't cut right ones.
- **Everything else is reported, not decisive.** Every arm reports every measure, pooled and
  for each life event, weighted and unweighted. That includes faithfulness (available from
  step 2, and backfilled for earlier runs; see P0) and measures specific to one experiment,
  such as structure consistency in E5. These are read before a decision but don't decide it.
- **Sources.** Recall, precision and F1 come from the answer keys (Route 1). Relevance, the
  irrelevant-step rate, contradicted steps and faithfulness come from LLM judges (Route 2).
  Faithfulness is judged against the tool results stored with each plan. Tokens and response
  time come from the run statistics stored alongside them (see
  [tool-result capture](#what-needs-building)).

### What counts as a win

Two ideas are used throughout.

- **Pooling.** The two life events are tested together, as one set of 56 profiles. The
  bootstrap resamples within each life event, and the two life events count equally, so
  having a baby's larger profile set doesn't outweigh driving. Pooling gives one more
  sensitive test than two separate ones. It's paired with a **no-harm check**: neither life
  event's primary measure may get worse than the champion's by more than the margin, and both
  are reported. Where only one life event applies (E6, and E4 if its rare profiles are all in
  one life event), the test uses that one alone.
- **Non-inferiority.** Rather than asking whether a guardrail moved, it asks whether we can be
  confident it **didn't get worse by more than an agreed margin** (decision 7). The guardrail
  passes if the worst end of the 95% interval for the change is still within the margin. A
  small, certain loss inside the margin passes; an uncertain result that could hide a large
  loss fails, which tells us we need more data.

**Coverage and Right for this person.** A challenger wins if, compared with the current
champion:

- its primary measure, pooled, improves by more than the noise floor, and the 95% interval
  from a paired bootstrap excludes zero;
- it passes the no-harm check on each life event;
- each of its stack's guardrails passes a non-inferiority test, pooled;
- it stays within the budget for tokens and response time (decision 8).

**Simplification.** A challenger wins if:

- F1 and relevance, pooled, each pass a non-inferiority test against the champion;
- it passes the no-harm check on each life event;
- each of its stack's guardrails (recall and contradicted steps) passes a non-inferiority
  test, pooled;
- it removes a meaningful number of hand-maintained items.

**For every stack:**

- **Leakage.** For arms that can read step-by-step guides, the blocked run is the one that
  counts. The unblocked run is reported alongside it.
- **Drift.** Small allowed losses could add up over several steps. At every merge, the new
  champion is also checked against R-SG: each of the stack's guardrails must pass a
  non-inferiority test against R-SG, and the budget is always measured against R-SG.
- **A loss is still a result.** The champion stays as it is, and the section's "If it loses"
  note says what we learn.

### How winners stack: a strict ratchet

The current graph (R-SG) is the first champion. Challengers run **one at a time, in a fixed
order**, each against the current champion:

```mermaid
flowchart LR
  CH["Current champion"] --> RUN["Run the challenger<br/>against the champion"]
  RUN --> W{"Wins on the<br/>scorecard?"}
  W -- "Yes" --> M["Merge it; it becomes the champion.<br/>Run it once more to measure noise."]
  W -- "No" --> K["Keep the champion.<br/>Record the finding."]
  M --> N["Next challenger"]
  K --> N
```

```mermaid
flowchart LR
  R["R-SG<br/>first champion"] --> S1["1. E3 D1<br/>Simplification"] --> S2["2. E1 A1<br/>Coverage"] --> S3["3. E2 B1<br/>Coverage"] --> S4["4. E4 C1<br/>Right for this person"] --> S5["5. E5 T1<br/>Coverage"] --> S6["6. E6 R1, R2<br/>Right for this person"] --> F["Final champion<br/>vs R-SG and R-WEB"]
```

| Step | Challenger | Stack | Why it's here |
|---|---|---|---|
| 1 | E3 D1: RELATED edges removed | Simplification | The cheapest: one configuration arm. It shrinks the graph before anything is added, so later work (E2's rule, E4's rules) builds on the simpler graph. |
| 2 | E1 A1: graph plus GOV.UK search and fetch | Coverage | The biggest expected recall gain. It reuses the R-WEB tools that P0 builds anyway. |
| 3 | E2 B1: graph grown by a written rule | Coverage | If A1 was adopted, B1 asks whether growing the graph adds anything on top of search. |
| 4 | E4 C1: checkable eligibility (if Step 0 passes) | Right for this person | Step 0 reads the champion's existing runs, so it needs no new planner runs. |
| 5 | E5 T1: task layer | Coverage (moonshot) | Needs IA review of the task lists. |
| 6 | E6 R1, then R2: actors | Right for this person (moonshot) | Builds on E4's rules and quoted-source check. R2 challenges the champion after R1. |

**How the ratchet works in practice:**

- **Preparation can overlap; scored runs can't.** Building tools, the E2 audit, curating
  nodes and writing rules can start early. Only the runs that decide adoption happen in order.
  The faithfulness judge must be ready before step 2.
- **Every step runs on the current champion.** Each challenger is built on top of it, and its
  first arm (A0, B0, C0, D0, T0, R0) *is* the champion.
- **Results mean "on top of everything adopted so far".** For example, E2's result says what
  growing the graph adds to whatever E1 left. Each section reports it that way.
- **Challengers that are triggered later** (E1 A2, A3 and A4; E3 D2; E4 C1b) join the queue
  after the step whose results trigger them, and run against the champion at that point.
- **Leakage after E1.** Once the champion can read GOV.UK, every later challenger runs blocked.
  Unblocked runs are only needed at the step that first brings in GOV.UK access.
- **Things change outside the experiment.** Over months, the model, prompts, conversation
  agent, plan format, evaluation set or the upstream graph (a sync) may change. Either freeze them for the length of the
  programme, or, whenever one changes, rerun the champion (twice, for a fresh noise floor) and
  the reference baselines before the next challenger runs. A result is only comparable with
  the champion it ran against.
- **Order effects.** In a strict ratchet, a challenger can lose only because an earlier winner
  already covers the same ground. E2 losing after E1, because search already finds the pages
  E2 adds, is the obvious case. Record that as "redundant with the champion", not "doesn't
  work": it might win against a different champion. Optionally, finish with a
  **leave-one-out check**: remove each adopted change from the final champion in turn, to
  confirm it still earns its place.
- **The end point.** The final champion runs once against R-SG and R-WEB on every measure. It
  should beat R-SG on recall and on wrong steps, and it should beat R-WEB. If it can't beat
  R-WEB, that's the headline finding.

### Effort and runs

A rough guide, to be firmed up once P0 has measured the cost of one run. One **run** is every
profile on both life events at 3 plans each: 168 plans (54 driving, 114 having a baby), each
scored by the LLM judge. Run counts include blocked and unblocked runs where needed, plus the
extra run a winner needs to measure its noise floor.

| Step | Build effort | Scored runs | Main dependency |
|---|---|---|---|
| P0 | Large: variants, deploy script, R-WEB tools, `compare.py`, tool-result capture, faithfulness judge (before step 2) | 5 (R-SG twice, R-WEB twice blocked and once unblocked) | None |
| 1. E3 D1 | Small: one variant | 1 to 2 | P0 |
| 2. E1 A1 | Small to medium: reuses the R-WEB tools | 2 to 3 | P0 |
| 3. E2 B1 | Large: audit, rule and curated nodes | 1 to 2 | Curation time |
| 4. E4 C1 | Medium: translation script and checks | 0 if Step 0 fails, otherwise 1 to 2 | Step 0 gate |
| 5. E5 T1 | Large: task layer and new judge | 2 to 3 (T1 and T1-upper) | IA review |
| 6. E6 R1, R2 | Large: actor tags, role-swap pairs, plan change for R2 | 2 to 4, having a baby only | SME time |

Elapsed time is driven less by runs than by curation (E2) and review (E5, E6). Because the
ratchet is sequential, a delay in one step delays every step after it.

### The experiments at a glance

| ID | Experiment | Stack | Ratchet step | Question it answers | Primary measure |
|---|---|---|---|---|---|
| [P0](#p0-how-every-experiment-is-run) | How every experiment is run | All | Before step 1 | How do we make results comparable and trustworthy? | Not applicable |
| [E1](#e1-add-other-sources-of-govuk-content) | Add other sources of GOV.UK content | Coverage | 2 | Do plans improve if the planner can search and read GOV.UK as well as using the graph? | Full-guide recall |
| [E2](#e2-review-what-the-graph-includes) | Review what the graph includes | Coverage | 3 | Does a general inclusion rule, applied the same way to every life event, improve recall? | Full-guide recall |
| [E3](#e3-remove-edges-from-the-graph) | Remove edges from the graph | Simplification | 1 | Are plans just as good without the loose "related" links between services? | RELATED edges removed, with F1 and relevance no worse |
| [E4](#e4-make-eligibility-checkable) | Make eligibility checkable | Right for this person | 4 | Do structured eligibility rules, translated from the existing text, stop wrong or impossible steps? | Blocked and contradicted steps |
| [E5](#e5-represent-tasks-in-the-graph-moonshot) | Represent tasks in the graph | Coverage | 5 | Do task-level groupings make plans more complete? | Full-guide recall |
| [E6](#e6-represent-different-people-actors-moonshot) | Represent different people (actors) | Right for this person | 6 | Do plans get better when the graph knows who does each service, and for whom? | Contradicted steps, role-swapped profiles |

P0 isn't on the board; it was added because every experiment needs it. Experiments are
numbered in priority order; the ratchet order differs only in running E3 first, because it's
the cheapest and simplifies everything after it. The board item "Broader evaluation of SG" has
been descoped, so all experiments use driving and having a baby only. Board items that aren't
a priority have no definition yet; see the [summary tables](#summary-tables).

---

## Risks and limitations

| Risk or limitation | Why it matters | How we handle it |
|---|---|---|
| **Small evaluation set** | 18 driving and 38 having-a-baby profiles. A real improvement may not be detectable, so a good idea could be rejected. | The P0 sensitivity check measures the smallest detectable effect before step 1, and the team agrees whether it's good enough. |
| **Synthetic profiles only** | No real users or SMEs judge the plans, so a win shows the plans match the answer keys and the judge, not that people find them better. | Review a sample of the final champion's plans with SMEs before any production decision. |
| **Answer keys come from step-by-step guides** | They define "correct". A Coverage arm that adds useful guidance outside the guide could be penalised. | Before E1 and E2 run, check how out-of-guide steps are counted, and report them separately. |
| **LLM-judge reliability** | Relevance and contradicted steps come from an LLM judge, which has its own noise and can change. | Pin the judge model and prompt version, hide which arm a plan came from, and re-judge in the A/A runs so the judge's noise is part of the noise floor. |
| **All wrong steps count the same** | A missed legal deadline weighs the same as missed advice. Severity ratings were descoped. | Read the wrong steps behind each "Right for this person" result, and flag any with legal or financial consequences. |
| **Only two life events** | Results may not generalise; E2's are an optimistic estimate. | See [what we evaluate on](#what-we-evaluate-on): revisit decisions once more ground truth exists. |
| **Leakage** | The planner could read the step-by-step guide behind the answer key. | Arms that can read GOV.UK run blocked, and the blocked run is the one that counts. |
| **Live GOV.UK drift** | Search results and pages change between runs. | Responses are cached per run, and R-WEB is run twice. |
| **Order effects and outside changes** | A strict ratchet makes results depend on order and on everything staying fixed. | See [the ratchet](#how-winners-stack-a-strict-ratchet): record "redundant with the champion", and rerun the champion when anything outside the experiment changes. |
| **Upstream graph changes** | The graph is copied from upstream in whole files. A sync during the programme could change the baseline, or drop our accessor so every arm serves the baseline. | Syncs are frozen for the programme. Runs record the graph version and `compare.py` refuses to mix versions. A test fails if a sync removes the accessor. |
| **Dependencies on other people** | IA review (E5), SME time (E6) and Chat store access (R-CHAT) could stall the sequence. | Raise these early (decisions 2, 6), and agree what happens if a step isn't ready on time. |
| **Curation cost** | E2, E4 and E6 need sourced, checked data, which is slow to produce. | Each reports curation effort alongside its result, so the team can weigh the gain against the cost of maintaining it. |

---

## Terms used

| Term | Meaning |
|---|---|
| **Arm** | One variant in an experiment, for example "graph with no edges". Each arm runs as its own deployed planner. |
| **Stack** | A group of experiments that share a primary measure and a definition of a win: Coverage, Simplification, or Right for this person. |
| **Champion** | The best configuration so far. It starts as R-SG; each winning arm is merged and becomes the new champion. Every challenger is compared with it. |
| **Ratchet** | Running challengers one at a time, in a fixed order, each against the current champion. |
| **Guardrail** | One of the two or three measures per stack that must pass a non-inferiority test for an arm to win. |
| **Pooling** | Testing both life events together, with each counting equally, plus a check that neither gets worse on its own. |
| **Budget** | A limit on tokens and response time, measured against R-SG, rather than "no worse". |
| **Reference baselines** | Three fixed comparison points that every arm is measured against: **R-SG** (the current service graph), **R-WEB** (no graph; GOV.UK search and page fetching only) and **R-CHAT** (no graph; the GOV.UK Chat vector store only, added later). |
| **Route 1** | Scoring against an answer key built from a GOV.UK step-by-step guide. Gives precision and recall. |
| **Route 2** | Scoring with an LLM judge, without an answer key. Gives relevance and consistency. |
| **Recall** | The share of the steps a person needs that appear in their plan. "Full-guide recall" counts every applicable step in the guide. |
| **Precision** | The share of the steps in a plan that the person actually needs. |
| **F1** | A single score that balances precision and recall. |
| **Blocked step** | A step the person can't take yet, or at all (for example a test they're too young for), that their plan still lists as something to do. Counted from the answer keys, which mark these steps separately from ordinary misses (Route 1). |
| **Contradicted step** | A step on the right topic that a fact about the person rules out, as classified by the relevance judge (Route 2). The contradicted rate is the share of a plan's tasks judged this way. |
| **Irrelevant-step rate** | The share of a plan's tasks the relevance judge classifies as irrelevant to the person (Route 2). |
| **Faithfulness** | Whether the facts in a plan (fees, deadlines, eligibility) are supported by the tool results the planner received in that run. |
| **Tool results** | What each of the planner's tool calls returned in a run, with the call's arguments, stored with the plan together with the run's tokens and timings. |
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

### The graph is maintained upstream and copied here

The graph's data and server code are maintained in another repo and copied into this one in
whole files (the history shows full replacements of `graph-data.ts` and `graph-server.ts`), so
local edits to those files are lost at the next sync. Experiments therefore keep their
changes as variants in this repo, record which upstream commit each run used, and propose
winners upstream (see P0).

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
(`--agent-runtime-arn`). That fits our decision to deploy one runtime per arm. The harness
needs only two additions: an arm label, and storing each plan's tool results (see P0).

### Tool results aren't kept today

The hosted planner returns only the plan, and the harness stores only the plan. What the
planner's tools returned is lost when the run ends, so faithfulness can't be scored, and any
run made before that changes can never be scored for it.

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

Every arm is compared with the current **champion**, which decides adoption, and with three
fixed reference baselines. The references don't change between experiments, so each one is
run once per evaluation set and planner version and reused.

| Baseline | What it is | Role |
|---|---|---|
| **R-SG** | The current service graph, unchanged. It's the first champion, so it's the first arm of ratchet step 1. Run twice to measure noise. | **The fixed starting point.** Reported in every results table, to show the cumulative change and to check drift. Adoption is decided against the current champion (see [the ratchet](#how-winners-stack-a-strict-ratchet)). |
| **R-WEB** | No graph. The planner only has GOV.UK search and page fetching, copied from the POC's control setup. Same model, plan format and style rules as R-SG, so only the source of knowledge differs. Run twice blocked, because live search results drift (responses are cached within a run), and once unblocked to estimate the size of the leakage. | **Reported, not decisive.** If an arm can't beat R-WEB, the graph isn't adding value on that measure. |
| **R-CHAT** | No graph. The planner only has a search tool over the GOV.UK Chat vector store. **To be added later.** | Reported, not decisive. Results tables include an empty column for it from the start. |

### What we evaluate on

- **Driving:** car core v6.2, all 18 profiles, including those below the minimum weight, because
  the rare cases are where structural changes show.
- **Having a baby:** v2, the 38 most common profiles. These are the 38 heaviest of the
  960 common-path profiles, holding about 54% of the weight. Select them with
  `--min-weight 0.0075`. The plan-generation README ("Pinning the scope") lists the
  files and the commands that build them.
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

What counts as a win is set out once, in [the experimental framework](#what-counts-as-a-win).
P0 provides the mechanics:

- **Every measure is reported, weighted and unweighted.** Weighting is by how common each
  profile is.
- **Each experiment's results table** has a column per arm, plus the champion, R-SG, R-WEB and
  (later) R-CHAT.
- **Setting margins and checking sensitivity, after the A/A runs and before step 1**
  (decision 7). The evaluation set is small: 54 driving plans and 114 having-a-baby plans per
  arm. A margin (how much loss we'd accept) is a judgement about what matters to users; the
  noise only tells us whether we can measure a change that size. So:
  1. The team proposes a margin for each non-inferiority measure, before seeing any data.
  2. The A/A runs measure the noise.
  3. For each measure, pooled and for each life event, we work out the **smallest change we
     can reliably detect** (the minimum detectable effect, at 80% power and the 95% level).
     That shows whether a non-inferiority test could pass at the proposed margin, and whether
     the gains we expect (for example +0.1 recall) could be detected.
  4. Where they can't, we add plans per profile or profiles, or widen the margin deliberately
     and record why. Margins aren't set from the noise alone: that would mean accepting large
     losses just because a measure is noisy.
  5. The margins are locked before the first challenger runs, for E3's primary measures and
     for every guardrail, so they can't be adjusted to suit any arm's results.
- **Statistics.** Arms are compared with a paired bootstrap over profiles, resampling within
  each life event and weighting the two life events equally (pooling). Guardrails use
  non-inferiority tests against the margins in decision 7. The noise floor is
  measured for each champion: when an arm is merged, it runs once more, and the two runs give
  the new noise floor.

### What needs building

This document is the proposal. Most of the setup it needs is planned as one OpenSpec change,
`service-graph-experiment-setup`, whose parts can be delivered as separate pull requests. The
faithfulness metric and the R-CHAT tool are separate changes. This section outlines what each
part needs; the detail lives in the change itself.

**Prerequisites**

| Part | What it delivers | Needed before |
|---|---|---|
| Tool-result capture | The planner returns every tool call, with its full arguments and result, plus the run's tokens and timings, when the harness asks. The harness stores them with each plan. | The A/A runs. Without it, the baseline runs can't be scored for faithfulness later and would have to be rerun. |
| Graph variants and blocking | `GRAPH_VARIANT` and `GRAPH_BLOCK_STEP_BY_STEP` in the graph server | The A/A runs |
| Arm deployment | Deploy script, per-arm gateway and runtime in `agentcore.json`, per-arm prompts | The A/A runs |
| R-WEB tools | `search_govuk` and `fetch_govuk_page`, with the allowlist, blocklist, cache and logging | The A/A runs (R-WEB) |
| Comparison tooling | The `--arm` label in the harness, and `compare.py` with pooling and non-inferiority tests | The A/A runs |
| Faithfulness metric | `metrics/faithfulness.py`, spot-checked by hand, then backfilled onto the stored R-SG and step 1 runs | Step 2 (E1) |
| R-CHAT tool | Search over the GOV.UK Chat vector store | Later, once access is agreed |

Changes needed by only one experiment, such as E2's audit or E4's translation script, are
listed in that experiment's section and are also delivered separately.

**Tool-result capture** (planner and harness)

Tool results are captured in the planner, not logged by the graph server. The planner sees
exactly what the model received, from every tool (the R-WEB tools included), already joined
to the plan. A graph-server log would miss gateway errors and non-graph tools, would need
joining to runs through trace IDs, and can't hold a large `plan_journey` result in one log
entry.

- **Planner** (`agent/app`). A top-level payload flag, `include_tool_results: true`, makes the
  planner add two things to its reply:
  - `tool_results`: every tool call in order, with its arguments, status, full result,
    result size and duration;
  - `run_stats`: tokens, agent cycles, duration and tool calls per tool.

  Without the flag, the reply is unchanged. The backend never sends it, so production and the
  frontend aren't affected.
- **Harness.** `metrics.harness generate` always sends the flag. It writes each plan's tool
  results to a file next to the plans file, and records in the plan entry a pointer to it, the
  run statistics, and the response time it measured. A loader in `metrics/` reads them back
  for later metrics.
- **What it's used for:**
  - faithfulness (every arm);
  - the budget for tokens and response time, and the counts of tool calls;
  - recall by source in E1 (which tool returned the page);
  - the size of the `plan_journey` response (E2);
  - which facts were passed to `check_eligibility` (E4 Step 0);
  - checking that no step-by-step content reached a blocked run.

**Graph server** (`mcp-servers/service-graph`)

- A new `src/graph-variants.ts` with `applyVariant(name, {NODES, EDGES, LIFE_EVENTS})`, which
  returns a transformed copy of the graph.
  - `graph-engine.ts`, `graph-server.ts` and `rules.ts` currently import `graph-data.js`
    directly; switch them to the variant output.
  - Every edit to a file that a sync overwrites (the accessor, blocking, registering tools
    by variant, and per-call logging) is proposed upstream as one pull request, so syncs
    carry it. Experiment variants and the R-WEB tools stay in this repo.
  - The variant is chosen by a `GRAPH_VARIANT` environment variable, read at startup. It
    defaults to `baseline`, and an unknown name stops startup. It takes an ordered list, so a
    challenger's variant runs on top of the champion's adopted ones until those are in the
    upstream graph.
- A `GRAPH_BLOCK_STEP_BY_STEP` environment variable (true or false) for the blocked runs. All
  content tools respect it.
- **Graph version.** A `UPSTREAM.json` next to the copied files records where the copy came
  from and a hash of the graph data. That hash is the graph version: the server logs it at
  startup, every run records it, and `compare.py` refuses to compare runs made on different
  versions. A test fails if a sync removes the accessor, so a sync
  can't quietly turn every arm back into the baseline.
- **Syncs are frozen for the programme.** The current copy matches no upstream commit, and
  this repo has since changed several of upstream's files, including real product features.
  So the experiments run on the graph as it is now, and re-syncing is a separate change after
  the programme: propose the local edits upstream, sync from a named commit, then rerun the
  champion and baselines.
- Log every tool call through `src/tool-log.ts`, with the service IDs or URLs it returned, the
  variant, the blocking flag and the trace ID. This is for checking the server's behaviour.
  The full results used for scoring come from tool-result capture, above.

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
  the same Dockerfile and `ANTHROPIC_MODEL`, and bind the arm's gateway to it (`boundRuntime`,
  `discoveryPrefix: GRAPH_GATEWAY`), which sets its `GRAPH_GATEWAY_URL`. Give it the
  secret-read policy too (`scripts/experiments/README.md`). Names must not change later:
  renaming destroys and recreates the resource.
- **Per-arm prompts.** `agent/app/planner_agent.py:39` always reads `./system_prompt.md`. Add
  a `SYSTEM_PROMPT_PATH` environment variable, and keep arm prompts in
  `agent/app/prompts/<arm>.md`, so arms can use a different prompt without a separate image.
- **Deploy** with `agentcore build`, then `agentcore deploy`.
- **Tear down** when an experiment closes, with `scripts/experiments/teardown_arm.sh`: it runs
  `agentcore remove` for the runtime (which removes its bound gateway), builds and deploys,
  then deletes the Lambda and its log group.

**Evaluation tooling** (`scripts/evaluation/plan-generation`)

- `metrics/harness.py`: add an `--arm` label, and save it with `GRAPH_VARIANT` and the prompt
  path in the plans file config (the config dict around line 220).
- A new `metrics/compare.py`. It compares two arms with a paired bootstrap (weighted and
  unweighted), works out the noise floor per measure, and prints a table per experiment.
- **Faithfulness (separate change, needed before step 2).** Wrong fees, deadlines or
  eligibility are worse than a missing step, and no other measure catches them. A judge checks
  each factual claim in a plan against that plan's stored tool results, and marks it supported,
  contradicted, or not in the tool results. The contradicted share is the headline. It
  applies to every arm. Because the tool results are stored, it backfills onto earlier runs
  using judge calls only. The design, prompt and hand-check are specified in its own change.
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

- [ ] R-SG and R-WEB have each run twice on driving and having a baby. R-WEB's two runs are
      blocked, and it has also run once unblocked on each.
- [ ] The noise floor is known for every measure.
- [ ] The smallest detectable effect is known for every measure, and the margins have been
      checked against it and locked (decision 7).
- [ ] Every run records the graph version, all baselines used the same one, and the sync
      check passes.
- [ ] Tool-result capture is deployed, and every A/A run has its tool results and run
      statistics stored with its plans.
- [ ] Before step 2: the faithfulness judge is built, spot-checked by hand, and has scored the
      stored R-SG runs and the step 1 runs.
- [ ] One arm can be deployed, run and torn down using the deploy script and `agentcore.json`.
- [ ] `compare.py` produces a table with columns for the arm, the champion, R-SG, R-WEB and an
      empty R-CHAT column, a pass or fail against the champion, and the drift check against
      R-SG.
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
- Upstream owns the graph, and we can propose changes there. We don't edit the copied
  `graph-data.ts`. Arms run as variants in this repo. A winning arm becomes the new champion,
  as an upstream commit plus its enabled variants, and is run once more to measure its noise
  floor. Its data changes are proposed upstream, and once they're synced the variant is
  retired.
- Winners stack as a strict ratchet: one challenger at a time, in a fixed order.

---

## E1. Add other sources of GOV.UK content

| | |
|---|---|
| **Board item** | Complement SG with another source of content (chat store / Content API) |
| **Axis / priority** | Best bets / Y |
| **Hypothesis** | Adding a lookup against other sources of government content improves recall, without bringing in wrong or irrelevant steps. *(Restated from "(a) improves recall and (b) improves content quality"; E1 doesn't measure content quality.)* |
| **Main measure** | Full-guide recall |
| **Current scope** | **Arm A1 only.** The other arms come later, and whether we run them depends on A1's results. |
| **Stack** | Coverage. Ratchet step 2. |
| **Winner looks like** | A1 lifts full-guide recall above the champion (pooled, blocked runs), with neither life event worse, precision, irrelevant and contradicted steps holding, and tokens and response time within budget. |
| **Depends on** | P0, including the R-WEB tools that A1 reuses. Runs on the champion after E3. Needs the faithfulness measure, built before this step (see P0). |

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

Every plan is stored with its tool results, including each page a lookup returned (see P0).
That shows whether a correct step came from the graph or from a lookup, and lets us check the
plan's facts against the source.

We expect recall to rise most, because the steps plans miss today are guidance pages that
aren't in the graph. The main risk is plans picking up irrelevant pages.

### Arms

**Current focus: A0 and A1 only.** The arms marked "later" are candidates. We'll decide which,
if any, to run once we have A1's results.

| Arm | What changes | What it tells us | When |
|---|---|---|---|
| **A0** | Nothing (= current champion) | Baseline | Now |
| **A1** | Graph + R-WEB's `search_govuk` and `fetch_govuk_page` tools, with the allowlist widened to gov.scot, mygov.scot and gov.wales (these aren't under `.gov.uk`) | Whether scoped web access alongside the graph lifts recall | **Now** |
| **A2** | As A1, but pages are read through the GOV.UK Content API: cleaner text, a stable `content_id`, and links to the step-by-steps each page belongs to | Whether a cleaner, structured page source improves on HTML fetching | Later. Run if A1 shows HTML text is noisy or cut short, or that facts are wrong because of it |
| **A3** | "Wayfinder" graph (IDs, names, URLs and edges only; content removed) + A1's tools | Whether the graph needs to store content at all | Later. Run if A1 shows most correct steps come from lookups rather than the graph |
| **A4** | Graph + the GOV.UK Chat vector store | Whether the Chat store is a better content source than web access | Later. Needs R-CHAT access first (see P0) |

- **Leakage.** Every arm that can read GOV.UK runs twice, blocked and unblocked.
- **Link to R-WEB.** A1 is R-WEB plus the graph, so comparing A1 with R-WEB shows what the
  graph adds on top of search and fetch. Comparing A1 with the champion shows what web access
  adds on top of the graph. One difference to bear in mind: A1's allowlist also includes the
  devolved sites, which only affects profiles in Scotland and Wales.
- **Also compared with** R-CHAT, once it exists (see P0). Baseline runs are reused.

### How we'll judge it

- **Primary:** full-guide recall, split by where each step's page came from: the graph, a tool
  lookup, or neither.
- **Guardrails:** precision, the irrelevant-step rate and contradicted steps.
- **Reported:** fact consistency and faithfulness (claims checked against the tool results).
  These are read before a decision, because wrong facts from fetched pages are A1's main
  risk.
- **Budget:** tokens and response time, against R-SG (decision 8). A1 is expected to use more;
  it only loses on this if it goes over the budget. Tool calls are reported.
- **Wins if:** it meets [the win rules](#what-counts-as-a-win) on the blocked runs.
- **If it loses:** the champion is unchanged. Recall by source shows why: lookups that didn't
  find the page, or found it but weren't used. That decides whether A2 is worth trying.
- **What A1's results also decide:** which later arms, if any, join the queue.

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

- `truth.py score`, or a wrapper around it, reads each plan's stored tool results (P0's
  loader) and labels each matched step's URL:
  - in the graph (it's a `govuk_url` in `graph-data`);
  - retrieved (a web tool returned it);
  - or neither.
- Faithfulness comes from P0's `metrics/faithfulness.py`. For A1 it also covers facts taken
  from fetched pages, which are in the stored tool results.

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
| **Stack** | Coverage. Ratchet step 3. |
| **Winner looks like** | B1 lifts full-guide recall above the champion (pooled), with neither life event worse, precision, irrelevant and contradicted steps holding, and tokens and response time within budget. Labelled an optimistic estimate, because the rule was written on the same life events. |
| **Depends on** | P0. Runs on the champion after E1, so if A1 was adopted, B1 tests whether growing the graph adds anything on top of search. |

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
| **B0** | Current champion | Baseline |
| **B1** | Current champion plus the nodes and life-event links chosen by the frozen rule | Whether a general inclusion rule improves plans |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

Hand-picked "ceiling" arms (adding exactly the pages that close known misses) were considered
and dropped. They would show how much coverage could buy at best, but not whether a general
rule works.

### How we'll judge it

- **Primary:** full-guide recall, pooled, compared with the champion.
- **Guardrails:** precision, the irrelevant-step rate and contradicted steps.
- **Reported:** relevance, and recall for each life event.
- **Budget:** tokens and response time (decision 8). The size of the `plan_journey` response,
  which grows with the new nodes, is reported.
- **Wins if:** it meets [the win rules](#what-counts-as-a-win). Results are labelled an
  optimistic estimate.
- **If it loses:** the champion is unchanged. The audit labels show whether the rule missed the
  right pages or found them without improving plans.
- **Also reported:** graph growth (nodes added per life event), curation effort per node, and,
  if E1 A1 is in the champion, how many of B1's newly covered steps search was already finding.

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
  event. Nodes are attached through the life event's entry nodes only, not RELATED edges, so
  the rule works whatever E3 finds.
- A new `scripts/evaluation/plan-generation/candidate_pages.py` that applies the mechanical
  parts of the rule and lists candidate pages for any life event.
  - Its inputs must not include step-by-step guides. A test fails the build if any candidate
    was found through a `step_by_step_nav` page.
  - Check how the existing `data/subgraphs/` files were built. If they start from the
    step-by-steps, they can't be the candidate source.

**3. Curating the new nodes**

- Add the candidates the upstream way, but in a data file in this repo that the `rule-v1`
  variant loads, not in the copied `graph-data.ts`. Follow the upstream CLAUDE.md steps (node,
  entry nodes, type checks), with every field pointing at a source. If B1 is adopted, the same
  nodes are proposed upstream as a pull request. Add a REQUIRES edge
  only where a source states the dependency; add no RELATED edges.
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
- [ ] An adopt or reject decision is recorded.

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

- Upstream owns the graph. Arms run as variants in this repo, and a winner's nodes are
  proposed upstream.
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
| **Main measure** | RELATED edges removed, with F1 and relevance no worse (a non-inferiority test) |
| **Current scope** | **One arm, D1: RELATED edges removed, services and ordering unchanged** |
| **Stack** | Simplification. Ratchet step 1. |
| **Winner looks like** | D1 passes non-inferiority on F1 and relevance (pooled), with neither life event worse, so the 288 RELATED edges no longer need maintaining. |
| **Depends on** | P0. The first challenger, run against R-SG. |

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
| **D0** | Current champion | Baseline | Now |
| **D1** | Each life event's `entryNodes` replaced by every service its journey reaches now; RELATED edges removed; REQUIRES edges kept | Whether the RELATED edges add anything beyond discovery | Now |
| **D2** | D1 with the REQUIRES edges removed too (fully flat) | Whether the 12 REQUIRES edges are needed for ordering | Later, optional. Needs an ordering measure. |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Primary:** hand-maintained items removed (the 288 RELATED edges), provided F1 and
  relevance each pass a non-inferiority test against the champion, using the margins locked
  before step 1 (decision 7).
- **Guardrails:** recall and contradicted steps.
- **Reported:** precision, tokens and response time (the `plan_journey` response gets slightly
  smaller).
- **Wins if:** it meets [the simplification win rules](#what-counts-as-a-win). We then stop
  maintaining RELATED edges and list services on each life event instead.
- **If it loses:** keep the edges, and look at which hints the planner relied on.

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

- Are the proposed margins (−0.03 F1, −0.02 relevance; decision 7) acceptable? They're set
  from what matters to users, then checked against the measured noise after the A/A runs.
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
| **Stack** | Right for this person. Ratchet step 4. |
| **Winner looks like** | C1 cuts blocked and contradicted steps for rare profiles below the champion's, with recall no lower and tokens and response time within budget. |
| **Depends on** | P0. Runs on the champion after E2. Step 0 reads the champion's existing runs. Shares the quoted-source check with E6. |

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

Using the champion's existing runs (their plans, stored tool results and the judge's
verdicts), sort every blocked or contradicted step for rare driving and having-a-baby profiles
into one of three gaps:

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
| **C0** | Current champion | Baseline |
| **C1** | Every free-text criterion and deadline on the nodes those journeys reach, translated into rules. `rules.ts` returns "not yet, until X" for a temporal failure (age, or an earlier step not done). Plan format unchanged. | Whether structured eligibility alone reduces errors |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

**Avoiding bias.** C1 converts *every* criterion on the reached nodes, not just those behind
known errors, so the result reflects a process that could be applied to the whole graph.

### How we'll judge it

- **Primary:** the number of blocked steps listed, and the contradicted rate, for rare
  profiles, unweighted.
- **Guardrails:** recall and precision.
- **Budget:** tokens and response time.
- **Reported:** relevance.
- **Wins if:** it meets [the win rules](#what-counts-as-a-win), pooled across the life events
  that have rare profiles.
- **If it loses, or Step 0 doesn't pass the gate:** the champion is unchanged, and the usage
  and fact gaps go to the planner and conversation agent work.
- **Also reported:** how many criteria translated cleanly, how many needed a person, and how
  many couldn't be expressed in the existing rule types. If the champion includes web search,
  wrong steps are also split by source, because rules only cover graph nodes.

### What needs building

**Step 0**

- A new `scripts/evaluation/plan-generation/metrics/error_gaps.py`. For each blocked or
  contradicted step, it looks up the node, whether it has a rule for the condition, whether
  `check_eligibility` was called with the relevant fact, and whether the fact was in the
  profile. It outputs a table of gap types per life event.
- It reads each `check_eligibility` call's arguments and verdict from the stored tool results
  (P0's loader). Every run from the A/A runs onwards has them, so no new planner runs are
  needed.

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
- Some criteria may not fit the existing rule types. Extend the types, or leave those
  criteria as text?

**Settled**

- GOV.UK and the graph both say 185 days for the residency rules, so the sticky's 180 is out
  of date.
- The plan format stays unchanged for C1. A Blocked status is only tested later, in C1b.
- E4 uses the existing rule types rather than a new schema.
- *Which facts were passed to `check_eligibility`?* P0's tool-result capture stores each
  call's arguments and verdict, so Step 0 can see them.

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
| **Main measure** | Full-guide recall |
| **Stack** | Coverage (moonshot). Ratchet step 5. |
| **Winner looks like** | T1 lifts full-guide recall above the champion (pooled), with neither life event worse, precision, irrelevant and contradicted steps holding, and tokens and response time within budget. |
| **Depends on** | P0, and IA review time. Runs on the champion after E4. Takes over the hierarchy and granularity question moved out of E4. |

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
| **T0** | Current champion | Baseline |
| **T1** | + a task layer (ID, name, description, services, guidance pages). `plan_journey` returns tasks with their services inside. | Whether tasks help |
| **T1-upper** | Tasks taken from the step-by-step steps. *Reported separately, as an upper bound.* | The most tasks could achieve |
| **T2** | *Only if T1 works.* Nodes redefined as tasks, with services as attributes. | Whether going further helps |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Primary:** full-guide recall.
- **Guardrails:** precision, the irrelevant-step rate and contradicted steps.
- **Budget:** tokens and response time.
- **Reported:** structure consistency and a content-quality score from an LLM judge.
  Structure consistency is the share of pairs of plans for the same profile that a judge finds
  structurally the same (the same number of steps, covering the same things, in the same
  order), from 0 to 1. It's 0.03 for having a baby today. T1-upper is
  reported as an upper bound only; it can't win, because it's built from the answer keys.
- **Wins if:** T1 meets [the win rules](#what-counts-as-a-win).
- **If it loses:** the champion is unchanged, and T2 isn't attempted.

### What needs building

**Task data**

- A new `scripts/cluster-tasks.ts`. An LLM groups the life event's pages (title, description,
  type) into tasks and writes `data/tasks/<event>.json`. IA reviewers edit that file.

**Graph**

- Add a `Task` type and a `tasks` list on each life event, in this repo's variant data, with
  the type proposed upstream if T1 is adopted.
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
| **Hypothesis** | Recording who does each service, and for whom, reduces wrong steps for people whose role varies, without lowering recall. *(Restated from "Representing different actors in metadata will increase recall, precision and content quality"; E6 is judged on wrong steps, with recall and precision as guardrails.)* |
| **Main measure** | Contradicted steps for profiles where the user's role varies |
| **Stack** | Right for this person (moonshot). Ratchet step 6. |
| **Winner looks like** | R1 (then R2) cuts contradicted steps on role-swapped having-a-baby profiles below the champion's, with recall and precision holding, and tokens and response time within budget. |
| **Depends on** | P0. Runs on the champion after E5; R2 runs on the champion after R1. Shares the quoted-source check with E4. Takes `audience` from E4's moved-out metadata. |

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
| **R0** | Current champion | Baseline |
| **R1** | Actor tags (performer, subject, on behalf of) included in `plan_journey` results | Whether the planner uses actor information |
| **R2** | R1 + an actor field on each task in the plan, so plans say who does what | Whether plans need to show it explicitly |

Also compared with R-WEB, and later R-CHAT (see P0). Baseline runs are reused.

### How we'll judge it

- **Primary:** the contradicted rate on role-swapped having-a-baby profiles.
- **Guardrails:** recall and precision.
- **Budget:** tokens and response time.
- **Reported:** relevance, recall on steps specific to one person's role, and a new judge
  check: "task attributed to the right person".
- **Wins if:** it meets [the win rules](#what-counts-as-a-win), on having a baby alone (no
  pooling). R1 is tried first; R2 then challenges the champion, which includes R1 if R1 won.
- **If it loses:** the champion is unchanged. If R1 loses, R2 isn't attempted.

### What needs building

**Graph**

- Add an `Actor` type and `node.actors` (`performer`, `subject`, `onBehalfOf[]`) in this
  repo's variant data, with the type proposed upstream if R1 is adopted. Fill them in with `scripts/extract-metadata.ts`, reusing E4's quoted-source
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

| ID | Stack | Ratchet step | Board item | Axis | Priority | Hypothesis | Description and arms |
|---|---|---|---|---|---|---|---|
| P0 | All | Before 1 | Shared experiment protocol (added) | Not set | Y | None | Common method. Change one thing per arm, deploy one runtime per arm, measure noise first, and run arms at risk of leakage blocked and unblocked. Three reference baselines, run once and reused: R-SG (current graph), R-WEB (search and fetch only, as in the POC), R-CHAT (Chat vector store, later). |
| E1 | Coverage | 2 | Complement SG with another source of content (chat store / Content API) | Best bets | Y | Adding a lookup against other sources of government content improves recall, without bringing in wrong or irrelevant steps. *(Restated: content quality isn't measured.)* | Graph as a wayfinder, plus GOV.UK lookups. **Current scope: A1 only** (graph + R-WEB's GOV.UK search and allowlisted fetch). Later, depending on A1's results: A2 (Content API), A3 (wayfinder-only graph), A4 (Chat store). |
| E2 | Coverage | 3 | Review inclusion/exclusion criteria for SG | Not set | Y | A general, written inclusion rule, applied the same way to every life event, improves recall without harming precision. | Audit driving and having a baby (pages not in the graph vs in the graph but not reached), write one general inclusion rule without using step-by-steps, freeze it, and score it on the same two life events (an optimistic estimate). Arms B0 (current) and B1 (rule-built graph). |
| E3 | Simplification | 1 | Remove edges from service graph | Low hanging fruit | Y | Without its RELATED edges, with each life event listing its services directly, the graph produces plans of the same quality as the current graph. | Test whether the 288 RELATED edges add value, with each life event's services and their order held constant. Arms D0, D1 (RELATED edges removed); D2 (fully flat) later, optional. Non-inferiority test. |
| E4 | Right for this person | 4 | Node schema and metadata review / definition | Best bets | Y | More structure will increase recall and precision. *(Restated: structured rules reduce wrong or impossible steps for unusual profiles.)* | Most eligibility is free text (127 of 244 nodes have rules). Step 0 diagnoses whether errors come from missing rules, the planner or missing facts; if missing rules matter, C1 translates the existing text into the existing rule types for driving and having a baby. Arms C0, C1; C1b (Blocked status) later. Schema tidy-up and hierarchy moved out. |
| E5 | Coverage | 5 | Tasks represented in SG | Moonshots | Y | Representing tasks in nodes will increase recall, precision and content quality. | Add a task layer grouping services and guidance, clustered by an LLM and reviewed by IA. Arms T0, T1, T1-upper (from step-by-steps), T2 (nodes as tasks, if T1 works). |
| E6 | Right for this person | 6 | Representing different actors in service graph | Moonshots | Y | Representing different actors in metadata will increase recall, precision and content quality. *(Restated: recording who does each service, and for whom, reduces wrong steps for people whose role varies.)* | Tag services with who does them, who they're for and who can act on their behalf. Arms R0, R1 (tags in graph results), R2 (+ actor on plan tasks). |
|  |  |  | Broader evaluation of SG | Best bets | Y | Running over more life events will provide a stronger signal of which experiments to run. | **Descoped.** All experiments use driving and having a baby only. |
|  |  |  | Add search terms, vocab to make SG easier to search | Low hanging fruit | N | | Not yet defined. |
|  |  |  | Efficiency: compare approaches on latency and cost | Low hanging fruit | N | | **Partly covered.** Every arm reports tokens and response time, and the Coverage and Right for this person stacks hold them to a budget (decision 8). No separate experiment. |
|  |  |  | Establish highest impact use cases to prioritise coverage | Low hanging fruit | N | | Not yet defined. |
|  |  |  | Integrate SG with some version of Local Answers knowledge store | Not set | N | | Not yet defined. |
|  |  |  | Establish a graph maintenance model | Not set | N | | Not yet defined. |

### How and when

| ID | Stickies | What needs building | Open questions | Done when | Depends on and ratchet step |
|---|---|---|---|---|---|
| P0 | None | Tool-result capture in the planner and harness (before the A/A runs); graph variant and step-by-step blocking switches in the graph server; faithfulness judge (before step 2); per-arm Lambda (deploy script), gateway and runtime in `agentcore.json`; per-arm prompts; arm label and `compare.py`; R-WEB tools copied from the POC; R-CHAT tool once access is agreed. | Baseline repeats affordable; cost ceiling per experiment; R-CHAT access and snapshot pinning; R-WEB fetch method. | Tool results stored for every run; R-SG and R-WEB run twice on driving and having a baby; margins locked; one arm deployable and removable; `compare.py` table produced; Chat access requested. | None (R-CHAT needs Chat store access) |
| E1 | Edges + allowlisted web search; Chat knowledge bases; no content in the graph; track sources by content_id; metadata from the Content API. | A1: `graph-plus-web` variant reusing the R-WEB tools; wider allowlist; arm Lambda, gateway, runtime and prompt; recall by source. | Rate limits; guard against over-inclusion; is the 6,000-character page cut enough? (Start with web access, browser, content IDs and leakage settled.) | A0 and A1 run (A1 blocked and unblocked); recall by source; decisions on adopting A1 and on the later arms. | P0, including the R-WEB tools; ratchet step 2, after E3 |
| E2 | None | `coverage_audit.py`; frozen `e2_inclusion_rule.md`; `candidate_pages.py` (no step-by-step inputs); curated, sourced nodes behind a `rule-v1` variant; `content_id` and possibly a `guidance` type on `ServiceNode`; ported `verify:*` checks. | Guidance in scope; candidate source; curation effort; try on a new life event before rollout? | Audit published; rule frozen; B0 and B1 run; adopt or reject decided. | P0; ratchet step 3, after E1 |
| E3 | Flat graph; edge weights from user data (dropped for now); just-edges graph (covered by E1 A3); weighted edges from public stats (dropped for now). | `no-related` variant (about 20 lines); a check that D0 and D1 journeys hold the same services and phases. | Are the proposed margins acceptable (decision 7)?; does the prompt lean on `enables` or `relatedServices`? | Journey check passes; D1 run; keep or drop decision on RELATED edges. | P0; ratchet step 1, first |
| E4 | Node granularity (moved to E5); trigger events and time windows; node manifest and core metadata (moved to a schema tidy-up). | `error_gaps.py` (Step 0); `translate-criteria.ts` with quoted-source and profile checks; new user facts; "not yet" verdicts in `rules.ts`; `structured-rules` variant. | Gate threshold; criteria that don't fit the rule types. (Facts passed to `check_eligibility` settled: they're in the stored tool results.) | Gap table and go or no-go; if go, criteria translated and sourced, C0 and C1 reported. | P0; ratchet step 4, after E2; shares the quoted-source check with E6 |
| E5 | IA support; task layer for selected life events; nodes as tasks. | `cluster-tasks.ts`; `Task` type and `tasks` variant; arm prompt; task-to-step matching rule; content-quality judge calibrated on about 20 plans. | IA support and timing; content quality definition; node granularity (from E4); matching rule. | IA-reviewed task lists; T0 and T1 run; go or no-go on T2. | P0; IA review time; ratchet step 5, after E4 |
| E6 | Acting on someone else's behalf; multiple people in one plan. | `Actor` type and `node.actors` via `extract-metadata.ts`; `actors` variant; user role in `user-context.ts`; `Task.actor`, prompt and frontend; `role_swap.py` pairs and judge check. | Is having a baby alone enough?; plans covering more than one person. (Actor source settled.) | Actors agreed; having-a-baby services tagged; R0 to R2 run on role-swap pairs. | P0; ratchet step 6, after E5 |
