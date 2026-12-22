# Evaluation pipeline: synthetic users, ground truth, and scoring

## Overview

This is a four-stage pipeline for testing a personalised-plan generator
against a programmatically generated ground-truth set of plans, to evaluate the performance of the plan generator. It runs via the following steps:

1. **Generate synthetic users** (`plans.py`) — read a GOV.UK life-event subgraph (provided by the user, derived from the GOV.UK Knowledge Graph), derive a questionnaire, and produce a batch of synthetic user profiles that cover every answer the questionnaire can give.
2. **Generate ground truth** (`truth.py map` + `truth.py build`) — fetch the matching GOV.UK step by step(s), derive a small mapping from its steps onto the questionnaire, have a human review it, then apply that mapping to every profile to produce an answer key: which steps each synthetic user should
   see.
3. **Generate plans with your app** (`run_app.py`) — call the Personalised Planning agent for each synthetic profile, map the returned tasks back onto spine step numbers, and score the plans against the ground truth.
4. **Evaluate** (`truth.py score`) — compare the app's plans against the answer key and get precision/recall-style scoring, with legally-blocked steps tracked separately from ordinary misses.

Stages 1 and 2 each make a small number of Bedrock calls, reviewed by a
human before being trusted. Stage 3 invokes the hosted planner agent once per
profile and maps results onto step numbers using the spine — no judge model, no
AI in the scoring path. Stage 2's `build` step and stage 4 are pure code — no AI,
no network — so re-running them costs nothing and reruns deterministically.

## Dependency map

```
driving_subgraph.json ──────┐
                             ├──▶ plans.py ──▶ data/driving_model.json ──┬──▶ data/driving_profiles.json
                             │                                          │
        GOV.UK step-by-step  │                                          │
        URL(s) ─── OR ───────┼──▶ truth.py map ──▶ data/mapping.json    │
        local spine file     │                                          │
                             │        (needs driving_model.json)        │
                             │                                          │
                             │        you review data/mapping.json      │
                             │                                          │
                             └────────────────┬─────────────────────────┘
                                               ▼
                                    truth.py build ──▶ data/truth.json
                                    (needs driving_profiles.json,
                                     driving_model.json, mapping.json)

                        data/driving_profiles.json
                                    │
                                    ▼
                      situations.py (adds `situation` to
                      each profile, in place; needs
                      data/situations.json)
                                    │
                  ┌─────────────────┴───────────────┐
                  ▼                                 ▼
    run_app.py (needs truth.json)       weights.py (optional; adds `weight`,
                  │                     writes a NEW profiles file; needs
                  ▼                     data/weights/*.json)
        app_plans.json (stdout)                     │
                  │                                 ▼
                  ▼                     metrics.harness generate (Part 4): run
     truth.py score (needs truth.json)  it on the weighted file, or on the
                  │                     situations.py output if you skip weights
                  ▼                                 │ plans file
            scoring report                          ▼
                                        metrics.harness score ──▶ results.json
                                        (weights come from the file generate read)
```

`plans.py` runs first — everything downstream needs `driving_model.json` and
`driving_profiles.json`. `truth.py map` needs `driving_model.json` plus
GOV.UK URL(s); it does not need the subgraph. `truth.py build` needs the
profiles, the model, and the reviewed mapping. `run_app.py` needs the
profiles and `truth.json` — it uses the spine embedded in `truth.json` to
map the agent's cited URLs onto step numbers. `truth.py score` is the only
stage that touches the app's output directly.

The metrics harness (Part 4) needs only profiles that have a `situation`, so it
runs after `situations.py` and needs no `truth.json`. For a weighted run the order is
`situations.py`, then `weights.py`, then `metrics.harness generate`, then
`metrics.harness score`; see "Order of a weighted run" below. `dashboard.py` then
turns the results into a browser page; see "Viewing results" in Part 4.

---

# Part 1 — Generating synthetic user scenarios (`plans.py`)

## What this is for

GOV.UK has 92 pages about learning to drive. Nobody needs all 92. Someone
learning in a car at seventeen and a farmer wanting a tractor licence share
almost nothing.

So the aim is to ask a person a few questions, then show them only the steps
that apply to them. This code works out **what those questions should be** — by
reading the content, rather than by someone guessing.

It then generates **synthetic users**: made-up people, each with a valid set of
answers, so you can check the plans hold up before showing them to anyone real.
And for each one it produces a **review packet**: the specific claims that
person's plan has to satisfy, so a reviewer has something concrete to judge
against.

## How it works

One file, four stages, one command.

**It reads the content.** The whole corpus is flattened into a single prompt
and handed to Claude, which is asked to find every fact about a person that
changes what they have to do — and to ignore anything the guidance treats the
same for everyone. What comes back is a questionnaire: the questions, the
answers, and the rules for when each question should be asked.

**It checks the questionnaire works.** Ordinary code, no AI. It invents
thousands of imaginary people, runs them through, and looks for things that
are broken — a question nobody could ever be asked, an answer that can never
appear, a rule that never does anything. Anything it finds goes back to Claude
to fix, and it checks again. Up to three rounds before it gives up and tells
you.

**It builds the test users.** It walks the questionnaire twenty thousand
times, answering differently each run, and keeps one example of each genuinely
different journey. It also works out each person's age from their answers —
because someone who passed a driving test before 1997 can't be nineteen — and
optionally asks Claude to write them a name and a life.

**It writes the review packets.** For each person, the claims their plan must
satisfy, sorted so the users most likely to break a plan come first.

## Why it's built this way

**The content decides the questions, not us.** Every question has to point at
the page that justifies it. If the guidance doesn't say two people are treated
differently, it isn't a question. This is what keeps the thing honest, and what
lets the same code work for a completely different topic — hand it content
about having a baby and you get questions about due dates and employment
instead, with no changes.

**Anything checkable is checked by code, not by a model.** Claude decides what
the questions are. Ordinary code decides whether they work — whether every
question can be reached, whether the rules contradict each other, whether a
person's age is possible given their other answers. Models are inconsistent at
applying the same five-part rule across hundreds of cases, which is exactly the
workload here.

**Test users are built by code, personas by Claude.** The questionnaire is a
formal object, so valid answer sets can be worked out with guarantees. Asking a
model for "50 diverse users" gets you plausible-looking people clustered around
the obvious cases, sometimes answering questions they'd never be asked, and
missing the rare situations you built the thing to find. Claude writes the part
code can't: a name, a life, a reason they're stuck.

**A reviewer needs something to judge against.** A profile is enough to
_generate_ a plan and not enough to _check_ one. Asking someone "is this plan
right?" gets an opinion; giving them the specific claims the plan must satisfy
gets a finding.

## What you get, and why it can be trusted

_The figures below are illustrative — one representative run against the 92
driving pages, not a fixed guarantee. Regenerating the model, editing it by hand, or pointing the pipeline at different content will move every count, so treat them as an order-of-magnitude sketch rather than numbers to reconcile against the committed data files._

Run against the 92 driving pages, one run produced a questionnaire of roughly **twenty questions**, a handful of **derived facts** (things worked out from the answers, like "this person doesn't need a theory test"), a few **rules** hiding answers that don't apply in a given nation, and a set of **age constraints**.

From that it found **several hundred genuinely different journeys** through the content, in about ten seconds.

Four things make those results representative rather than merely plentiful.

**Every option gets used.** Every possible answer appears at least once. Nothing is left untested because it was rare — and rare is where personalised plans usually go wrong.

**Difference is measured by the answers.** Two profiles count as the same only when they answer every question identically (the order of options within a multi-select doesn't count); one representative of each distinct answer set is kept. Without this you get tens of thousands of near-duplicates and no more real coverage.

Answers are the unit because answers are what the plan generator consumes: it is sent the answers as question ids and option codes, plus age and the profile's `situation` sentence, and never the derived facts. So two profiles that differ in any answer may produce different plans and both are worth keeping — deduplicating on facts instead would collapse genuinely different inputs (a moped and a motorcycle share one vehicle fact) and under-test the generator. Facts are computed and carried on each profile only for review: the assertions a plan is graded against are built from them, and
they show at a glance why a plan came out the way it did. Because they never reach the generator, it must derive routing from the answers itself, exactly as it would for a real user.

**Dead ends are caught, not hidden.** The questionnaire is tested against thousands of invented answer sets to confirm every question can be reached,
every answer can appear, and every derived fact does real work. A question nobody could ever be asked is a bug, and models produce them regularly. Two of the faults this catches — a rule that never fires, a citation to a page that doesn't exist — produce output that otherwise looks perfect.

**People who couldn't exist are rejected.** Age isn't asked for, but it's constrained by the answers: someone who passed a driving test before 1997 is at least 46 today. Ages are calculated from the answers and handed to Claude as fixed, rather than invented alongside the persona. Across every journey found, zero produce an impossible person, and ages span the full legal range with a median that looks like a real learner population rather than a uniform draw.

The honest limitation: this tells you which journeys **exist**, not how **common** they are. The content can say a tractor journey is possible; it cannot say how many people take it. Frequency has to come from analytics or research.

---

## Reference

Takes a GOV.UK life-event content subgraph and produces a machine-executable
elicitation model — `questions`, `facts`, `option_filters`,
`numeric_constraints` — via Claude on Amazon Bedrock, then synthetic profiles
and review packets from that model.

Nothing in the file is specific to any life event. The only domain signal that
reaches the model is the corpus itself plus the `life_event` string from the
input JSON.

## Install

```bash
pip install -U boto3
export AWS_REGION=eu-west-2        # or use a profile / SSO / instance role
```

You need Bedrock model access enabled for the model you intend to use.

## Run

Two stages, with a human review checkpoint between them.

**1. Generate a questionnaire model to review:**

```bash
python plans.py model data/driving_subgraph.json \
    -o data/driving_model.json
```

This writes the model plus `data/driving_model.md`, a readable summary of every
question, fact and numeric constraint with its source. Review and amend
`data/driving_model.json` by hand.

| `model` flag       | Default            | Purpose                                                                                                                                                                               |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-o`, `--out`      | `data/model.json`  | Where to write the generated questionnaire                                                                                                                                            |
| `--summary`        | `--out` with `.md` | Where to write the readable summary                                                                                                                                                   |
| `--repairs`        | 3                  | Validation rounds before giving up                                                                                                                                                    |
| `--seed`           | 0                  | Random seed for the sampling validation uses                                                                                                                                          |
| `--region`         | `eu-west-2`        | AWS region                                                                                                                                                                            |
| `--main-goal`      | `required`         | `required`: the first, always-asked question must be `q_main_goal` (which service or help the person wants). `none`: no such question; people are routed on their circumstances alone |
| `--rationale`      | off                | Ask for a one-sentence rationale on every question                                                                                                                                    |
| `--shuffle-seed`   | —                  | Present the corpus pages in a seeded random order (default: subgraph order)                                                                                                           |
| `--max-page-chars` | no cap             | Per-page cap on the parsed page text                                                                                                                                                  |

`--main-goal required` suits a corpus covering services a person chooses
between, such as driving (learn to drive, renew a licence, tell DVLA about a
medical condition and so on). `none` suits a life
event where what someone needs follows from their circumstances, such as having
a baby. An `optional` mode, letting the model decide whether to ask
`q_main_goal`, was tried and removed: the model added it as the first question
anyway.

**2. Sample profiles from the reviewed model:**

```bash
python plans.py profiles data/driving_subgraph.json \
    --model data/driving_model.json \
    --profiles data/driving_profiles.json \
    --review data/driving_review.json \
    --personas
```

| `profiles` flag | Default     | Purpose                                                    |
| --------------- | ----------- | ---------------------------------------------------------- |
| `--model`       | _required_  | The reviewed / amended questionnaire to sample             |
| `--profiles`    | —           | Write synthetic profiles here                              |
| `--review`      | —           | Write review packets here                                  |
| `--personas`    | off         | Have Claude write a name and life for each profile         |
| `--pins`        | —           | Sample only inside a scope (see "Pinning the scope" below) |
| `--seed`        | 0           | Random seed, for reproducible profile sets                 |
| `--region`      | `eu-west-2` | AWS region                                                 |

The `profiles` stage **refuses to run if the amended model no longer
validates**, printing the specific issues so you can fix them before sampling —
generation guarantees a clean model, but a hand-edit does not. Sampling itself
is instant; only `--personas` calls Bedrock. The subgraph is still required,
because the validator needs it to check that every cited page exists.

Every Bedrock call prints its token usage to stderr as it happens, with a
running total, plus a final `total tokens` line once the run finishes — worth
watching, since one repair round-trip can dwarf every other call combined.

Exit code is 1 if validation issues remain, so this can gate a build.

## The model it produces

```json
{
  "meta":        { "life_event": "driving", "validation": "clean" },
  "questions":   [ { "id", "order", "text", "type", "ask_if", "options", "source" } ],
  "facts":       [ { "id", "description", "value" | ("type":"map","from","values"), "source" } ],
  "option_filters":     [ { "question_id", "option_id", "show_if" } ],
  "numeric_attributes": [ { "id", "unit", "description" } ],
  "numeric_constraints":[ { "attribute", "kind", "applies_if", "min", "max", "reason", "source" } ]
}
```

Conditions use a JsonLogic subset — `==`, `!=`, `>=`, `in`, `and`, `or`, `not`
— plus `any_option_has`, for a question that branches on a flag carried by
another question's options. A bare string resolves as a question or fact id.
`true` means always ask.

**Facts are what stop the model becoming a tree.** A rule like "does this
person need a theory test?" depends on five answers at once. In a decision tree
you would write it out at every leaf where it applies and keep all the copies
in step forever. Written once as a named fact, it is referenced wherever
needed.

**A fact may be a map** — `{"type": "map", "from": <question_id>, "values":
{...}}` — collapsing many answers into a few groups, so a question can be gated
on "any motorbike" rather than on six separate categories.

**Numeric constraints** bound attributes the questions never ask about. Three
kinds: `eligibility` where the corpus states it, `derived` where arithmetic
forces it, and `editorial` where it is your assumption and carries no source. A
derived bound is written as a date rather than a number —
`{"date_derived": {"date": "1997-01-01", "min_age_at_event": 17}}` — so it
resolves to 46 this year and 47 next year without anyone editing it.

An exception uses `overrides` to name the rule it replaces. This matters: a
rule letting a 16-year-old start early is not an additional floor to be
combined with the ordinary one, and an exception that only intersects is
silently swallowed by the stricter rule it was written to escape.

## The profiles it produces

```json
{
  "id": "P024",
  "situation": "I want to learn to drive or ride, from getting my provisional licence to passing my test.",
  "answers": { "q1_vehicle": "car", "q9_theory_support": ["audio_english"] },
  "readable": { "What do you want to learn to drive or ride?": "Car (category B)" },
  "numeric": {
    "age": {
      "value": 43,
      "range": [42, 85],
      "floor_because": "42 [derived] Passed a car test before February 2001..."
    }
  },
  "facts": { "theory_exempt": false, "vehicle_group": "car_like" },
  "questions_asked": 11,
  "questions_skipped": 8,
  "persona": {
    "name": "...",
    "circumstances": "...",
    "what_they_want": "...",
    "likely_friction": "..."
  }
}
```

`answers` is the payload — that is what a downstream plan generator consumes.
Everything else exists so a human can review the batch and so failures are
diagnosable: `readable` for eyeballing, `facts` for understanding why a plan
came out the way it did, `floor_because` for checking an age isn't nonsense.

Age draws decay from the minimum rather than spreading evenly, because uniform
across a legal range of `[17, 85]` gives a median learner driver of 51, which
describes nobody. Values sitting exactly on a legal boundary are over-sampled
on purpose — that is where plans break.

`persona` only appears with `--personas`, and not on every profile: personas
are written for the highest-risk profiles first, up to a cap that grows with
the square root of the profile count rather than linearly, so a model with far
more genuine branches doesn't multiply persona cost along with it.

`situation` is not written by `plans.py`; add it with `situations.py` (next
section).

## Pinning the scope (`--pins`)

A full model can cover far more than one evaluation needs. Having a baby
yields 9,023 distinct profiles, most of them in branches such as pregnancy
loss, the devolved nations or adoption. Pinning limits sampling to a chosen
scope without changing the model:

```bash
python plans.py profiles data/subgraphs/having_a_baby_subgraph.json \
    --model data/examples_baby/baby_model_v2.json \
    --pins data/examples_baby/baby_common_path_pins.json \
    --profiles data/profiles/baby_common_path_v2.json \
    --review data/review/baby_common_path_v2.json
```

The model and pins file are committed examples; `data/examples_baby/baby_model_v2_notes.md`
says how the model was made. The subgraph is not committed: build it with
`src/utils/build_subgraph.py`. Sampling doesn't need the pruned subgraph the
notes describe. `profiles` only checks that every page the model cites is in
the subgraph, and the unpruned one has them all. Re-running `plans.py model`
does need the pruned one.

This gives 960 profiles. The having-a-baby evaluation set is built from them
like this:

```bash
python situations.py data/profiles/baby_common_path_v2.json \
    data/examples_baby/baby_situations_v2.json
python weights.py data/profiles/baby_common_path_v2.json \
    data/examples_baby/baby_weights_v2.json -o data/profiles/baby_common_path_v2_w.json
python truth.py build data/profiles/baby_common_path_v2_w.json \
    data/examples_baby/baby_model_v2.json data/examples_baby/baby_v2_mapping.json \
    > data/ground_truth/baby_truth_v2_common_path.json
```

Run `situations.py` before `weights.py`, so the weighted file has the
situations. The evaluation uses the 38 heaviest profiles, about 54% of the
weight. Pass `--min-weight 0.0075` to `metrics.harness generate` to select
them: the default of 0.005 keeps 49.

The pins file maps question ids to the answers allowed for them. Keys starting
with `_` are notes:

```json
{
  "_note": "Common path for having a baby",
  "q_nation": ["england"],
  "q_pregnancy_outcome": ["ongoing_or_born_alive"],
  "q_relationship_to_baby": ["giving_birth", "partner"]
}
```

**Approach.** The scope is fixed first, then sampling stays uniform inside it.
Each walk answers a pinned question only from its pinned answers, and every
other question at random as usual. A walk is discarded if a pinned question is
not asked, or none of its pinned answers is shown, so every profile is inside
the scope. Deduplication then keeps one profile per distinct journey, so every
journey in the scope appears exactly once, however rare it is. Realism is added
afterwards and separately: `weights.py` gives each profile a weight so answer
shares match sourced targets (see "Weighting the profiles" below). Validation
still samples the whole model, so options outside the scope are not reported as
unreachable.

**Benefits.**

- The whole sampling budget goes into the scope, rather than only the share of
  a full run that happens to land there. Coverage of the scope is complete:
  if different `--seed` values give the same number of profiles, nothing was
  missed.
- The scope is a few whole-answer rules, not a hand-picked list of profiles or
  pages.
- Coverage ("is every case handled?") and representativeness ("how well does
  it do for typical users?") stay separate. Unweighted and weighted scores can
  be reported side by side.
- The model is not changed and is still validated in full.

**Disadvantages.**

- Journeys outside the scope are not tested at all.
- Weights describe people inside the scope, not the whole population.
  `weights.py` drops targets for answers no profile gives (with a warning) and
  rescales the rest, so weighted scores are not population figures.
- Unweighted scores give rare combinations as much say as common ones.
- Weights can concentrate on a few profiles, leaving many below
  `metrics.harness`'s default `--min-weight` of 0.005. Check the effective
  sample size `weights.py` prints.
- Raking matches each question's shares separately, so links between answers
  are not modelled.
- Widening the scope means regenerating the profiles, weights, ground truth and
  plans.

**Where each run's decisions are stored.** Every location is a command-line
argument; by convention files sit under `data/`, one directory per kind, named
after the life event and scope (e.g. `baby_common_path`):

| Decision                         | Stored in                                                                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Questionnaire                    | the model JSON; its `meta` records how it was generated or merged                                                                                             |
| Scope                            | the pins file (e.g. `data/pins/baby_common_path.json`), copied into `meta.pins` and `meta.pins_file` of the profiles and review files, together with `--seed` |
| Situations                       | the situations file given to `situations.py`                                                                                                                  |
| Weight targets and their sources | the weights file (e.g. `data/weights/driving_weights_v2.json`), whose `meta` and `_source` notes cite each target                                             |
| Weights per profile              | the weighted profiles file written by `weights.py` (e.g. `data/profiles/baby_common_path_w.json`)                                                             |
| Spine mapping                    | `mapping.json`, reviewed by hand                                                                                                                              |
| Answer key                       | `truth.json`, built from the pinned profiles                                                                                                                  |

## Adding a situation to each profile (`situations.py`)

In production the planner is sent a `situation` (one first-person sentence
saying what the person wants help with) as well as their context. Sending the
same sentence for every profile would contradict profiles that want something
else, so each profile gets its own.

```bash
python situations.py data/driving_profiles.json data/situations.json
```

`data/situations.json` is written by hand. It names a question and gives one
sentence for each of its option ids:

```json
{
  "question": "q_main_goal",
  "situations": {
    "learn_to_drive": "I want to learn to drive or ride, ...",
    "change_name_gender": "I need to change the name or gender on my driving licence."
  }
}
```

The script looks up each profile's answer to that question and writes the
sentence into the profile as `situation`, in place. Nothing else in the profile
changes, so ground truth stays valid. It stops without writing anything if a
profile's answer has no sentence. Running it again overwrites `situation`.
`run_app.py` and the metrics harness refuse to run on profiles without one.

## Weighting the profiles to represent real users (`weights.py`)

The profiles cover every journey through the questionnaire once, so a rare
journey counts as much as a common one. To report scores for a realistic mix of
users instead, give each profile a weight.

```bash
python weights.py data/profiles/driving_profiles_v5.json data/weights/driving_weights_v2.json \
    -o data/profiles/driving_profiles_v5_w2.json
```

`data/weights/driving_weights_v2.json` is written by hand. For each question it
gives the share of people who give each answer, among those asked that question
(the numbers need not sum to 1, and `_source` keys are notes):

```json
{
  "targets": {
    "q_vehicle_type": {
      "_source": "DVSA test volumes",
      "car": 0.85,
      "motorcycle": 0.08,
      "moped": 0.06,
      "upgrade_auto_to_manual": 0.01
    }
  }
}
```

The script rescales the profiles' weights, one targeted question at a time and
repeating until nothing moves, until every answer holds its target share of the
profiles asked that question. Questions without a target keep the spread they
already have. It prints each target against the share achieved and the
effective sample size (`1 / Σw²`), and writes the profiles with a `weight` on
each (summing to 1). If the effective sample size is below about 15, a handful
of profiles carry the result; add profiles on the heavily weighted branches.

`--sample N --seed S` instead draws N profiles by weight and writes only the
distinct ones, each with weight draws / N, for a smaller representative run.

Pass the weighted file to `metrics.harness generate` (Part 4), which skips
profiles whose weight is below `--min-weight` (default 0.005, i.e. 0.00 at
2 d.p.) rather than spend agent calls on them, and `score` then adds a
`weighted_aggregate` next to each aggregate, using the weights in the file `generate`
read (or the file you give to `score --weights`). Limits: a target applies to
everyone asked the question, across every branch that asks it; answers are
weighted separately, so links between them are not modelled; `numeric.age` is
not reweighted. `driving_weights_placeholder.json` holds placeholder numbers;
`driving_weights_v2.json` is sourced (see `driving_weights_v2_methodology.md`).

### Order of a weighted run

Weights are added before plans are generated, because `generate` reads them to
decide which profiles to skip, and `score` picks them up from the same file:

1. `plans.py` writes the profiles, and `situations.py` adds a `situation` to
   each, in place. Do this first: `weights.py` copies each profile as it finds
   it, so a weighted file made from profiles without a `situation` has none, and
   `generate` refuses it.
2. `weights.py profiles.json weights.json -o profiles_w.json` writes a new file
   with a `weight` on every profile. The input is not changed.
3. `python -m metrics.harness generate profiles_w.json -o plans.json` skips
   profiles weighted below `--min-weight` and records the file it read.
4. `python -m metrics.harness score plans.json` reads the weights back from that
   file, so it needs no `--weights`.

If you change the profiles, their situations or the weights file, re-run
`weights.py` and then `generate`. `score` reads the profiles file as it is when
you score, not as it was at `generate` time. If you generated from an unweighted
file and only weighted afterwards, pass the weighted file to `score --weights`:
without it, `score` finds no weights and reports unweighted aggregates only.

## The review packets it produces

Each packet holds the profile, plus:

- **`assertions`** — the claims the plan must satisfy, each with the content
  path that justifies it. Around twelve per packet. Built from facts rather
  than question sources: a question's `source` is the same whichever answer was
  given, so it says nothing about this person, whereas a fact is computed from
  their answers. A `must_not_reflect` assertion matters as much as a positive
  one — a false exemption means the step stays in the plan, and a plan that
  drops it is wrong.
- **`risk`** — a score and its reasons, used to sort the file so limited human
  attention goes to the profiles most likely to expose a defect. Rare outcomes,
  boundary ages, and profiles where most questions were skipped all score
  higher.
- **`review_id`** — a hash of the plan shape rather than a sequential number,
  so review notes survive regeneration of the profile set.
- **`plan`** and **`review`** — empty slots for the generated plan and the human
  and LLM verdicts, so one file carries the work end to end.

`meta.rubric` holds the instructions for an LLM reviewer: judge against the
assertions rather than its own taste, then check the three things assertions
cannot cover — step order, omissions, and whether anything reads as written for
a different person.

### Write fact descriptions for reviewers

A fact's `description` becomes the reviewer-facing claim, so the prompt asks
for what a fact means for the _person_ rather than how it is computed. "This
person does not need a theory test" is checkable; "collapses twelve options
into four groups" is not. Worth spot-checking on a new life event, because a
developer-facing description makes its assertion useless without making it look
wrong.

## Limits

Everything happens in one call per stage, with no checkpointing, caching or
batching. A failed run restarts from the beginning, and a corpus much larger
than driving's 92 pages (~90,000 tokens) may not fit a single prompt. If you
hit that ceiling, the multi-module version handles it.

The content cannot tell you how common a journey is, only that it exists.

---

# Part 2 — Ground truth and scoring (`truth.py`)

## What this is for

You are generating personalised plans and need to know whether they are any
good. That needs an answer key: for a given person, which steps should their
plan contain?

The obvious approach — ask a model to write the correct plan, then compare —
does not work. You end up comparing one model's prose against another's, with
no reason to believe either. The answer key has no more authority than the
thing it is judging.

This code takes a different route. GOV.UK already publishes step by steps:
ordered, hand-authored, editorially approved plans. "Learn to drive a car" has
seven steps. So the answer key is not new prose — it is that published spine,
with each step marked **required**, **not_required** or **blocked** for one
synthetic user.

## How it works

One file, three commands.

**`map` works out the rules.** It fetches a step by step live from GOV.UK and
asks Claude, once per guide, how the steps relate to your questionnaire: which
fact or answer decides each step, which answers stop part of the plan, and who
the guide covers. This is the only stage that calls a model.

**You review the mapping.** For the example driving mapping it is eight
decisions — four step rules, two blockers, two scope conditions. That is small
enough to check against the published guide in a sitting, which is the entire
point.

**`build` applies it.** Pure code, no AI, no network. Every profile gets a
verdict per step, each naming the fact or answer that produced it. A thousand
answer keys inherit one reviewed judgement rather than a thousand unreviewed
ones.

**`score` compares your plans.** Set arithmetic against the answer key,
reporting what was missed, what was added, and — counted separately — how many
people were shown a step they are not permitted to take.

## Why it's built this way

**Anchoring to a published spine avoids circularity.** The answer key inherits
GDS's editorial judgement about what the steps are and what order they come
in. Nothing in this repository decides that. The only judgement added is which
steps apply to whom, and that judgement is written down where you can see it.

**The AI writes a small artefact, not the output.** One mapping per guide,
reviewed once, then applied deterministically. This is the difference between
checking eight decisions and spot-checking hundreds of generated plans. It also
means a mapping error is systematic and visible rather than sporadic and
buried.

**A fixed step set makes scoring meaningful.** Precision and recall need a
closed universe of things that could have been included. Prose against prose
cannot be scored; sets of steps can.

**Blocked is not the same as not required.** A person who cannot legally
proceed — no permission to live in the UK for long enough, say — is different
from one who has already done a step. Presenting a blocked step is the most
damaging failure mode and the least likely to look wrong at a glance, so it is
tracked and reported separately from the F1 score rather than averaged into it.

## What you get, and why it can be trusted

_As in Part 1, the figures here are illustrative — one run against the driving
corpus, not a fixed guarantee. The exact counts move with the model, the
mapping and the profile set, so read them as a sketch rather than numbers to
reconcile against the committed data files._

Against the driving corpus, the mapping produces answer keys for the subset of
profiles the "Learn to drive a car" guide covers, marking each of the guide's
**seven steps** required, not_required or blocked for that person.

Three things make those verdicts defensible.

**Every verdict names its evidence.** Not "step 4 was dropped" but
`theory_ahead=false`. A reviewer checks one named fact against the mapping
rather than re-deriving the reasoning, and a wrong verdict points straight at
the rule that caused it.

**The mapping is validated before it is used, twice.** `map` runs a structural
check — a rule naming a fact that does not exist, a rule carrying both a `fact`
and a `question`, a fact-form rule missing its boolean `drop_when`, a
question-form rule missing its `answers`, a step number out of range, two rules
on one step, an unknown question or answer in a blocker or in the scope, a
blocker pointing at a missing step, and the common slip of giving a question's
_text_ where its _id_ was meant. `build` re-runs that same structural check —
because a mapping can be hand-edited after `map` wrote it — and then adds two
checks that need the profile set: a rule or block keyed on a question no
in-scope profile ever reaches, and a block that fires for all or none of the
in-scope profiles (usually a sequencing prerequisite mistaken for a legal
gate). A failing check aborts the build rather than writing bad ground truth. A
mapping is small and applied silently to thousands of records, so a dangling
reference would otherwise fail invisibly.

**Blocks follow the guide's own dependencies.** The driving guide states that a
provisional licence is needed before lessons and a theory pass before booking
the practical. So blocking the provisional cascades forward. The cascade is in
the mapping, not hardcoded, and it is one of the things worth checking during
review.

The honest limitation: **a guide covers who it covers**. The driving step by
step is car-only and Great Britain only, so it produces answer keys for only
the car / Great Britain subset of profiles. Motorbike, lorry and tractor
journeys have no published spine.
Inventing one would reintroduce exactly the circularity this design exists to
avoid, so those profiles are out of scope rather than covered badly.

---

## Reference

Fetches GOV.UK step by steps by URL, maps them onto an elicitation model
produced by `plans.py`, and emits per-profile answer keys plus a scoring
command. Requires `plans.py` alongside it — it imports the model's fact
resolver.

Nothing is specific to any life event. The mapping stage adapts to whatever
guide and questionnaire it is given.

## Install

```bash
pip install -U boto3
export AWS_REGION=eu-west-2        # or use a profile / SSO / instance role
```

## Run

```bash
# 1. derive a mapping — one model call per guide
python truth.py map data/driving_model.json \
    --url https://www.gov.uk/learn-to-drive-a-car > data/mapping.json

# ... review data/mapping.json ...

# 2. apply it to every profile
python truth.py build data/driving_profiles.json data/driving_model.json data/mapping.json \
    > data/truth.json

# 3. score your app's plans
python truth.py score my_plans.json data/truth.json
```

Several guides at once, inline or from a file:

```bash
python truth.py map data/model.json --url https://www.gov.uk/a --url https://www.gov.uk/b
python truth.py map data/model.json --urls-file guides.txt
```

The URL file takes one per line; blank lines and `#` comments are ignored.
Full URLs, `www.gov.uk/...` and bare paths all work. A URL that fails is
reported and skipped rather than aborting the run, and the exit code is
non-zero if anything failed, so this can gate a build.

Guides are read from the GOV.UK content API
(`https://www.gov.uk/api/content/<slug>`), which returns the step structure as
JSON. No scraping, no dependence on page markup.

### Using a local spine file

For life events where the spine is a local JSON file rather than a published
GOV.UK step by step, pass `--spine-file` and `--base-path` instead of
`--url` / `--urls-file` (the two sources are mutually exclusive):

```bash
python truth.py map data/model.json \
    --spine-file data/having_a_baby_sbs.json \
    --base-path /having-a-baby > data/mapping.json
```

The file must be a JSON array of step objects. Each step needs at least
`step`, `title` and `links`; extra fields are preserved in the mapping.
`--base-path` is the identifier used throughout the pipeline to name this
guide (e.g. in truth records and scoring output).

Two optional step fields change how plans are scored:

| Field | Effect |
|---|---|
| `"optional": true` | The guide's own "only if you choose to" steps. Where such a step applies to a person, the answer key marks it `optional` instead of `required`, and scoring ignores it (see [Scoring](#scoring)). |
| `"match_terms": [...]` | Words or phrases that identify a task for this step when its links are shared with other steps, e.g. `["tell your employer", "due date"]` for "Tell your employer you're expecting". See [How it works](#how-it-works-2) in Part 3. |

```json
{"step": 2, "title": "Tell your employer you're expecting",
 "links": ["/maternity-pay-leave", "/paternity-pay-leave", "/working-when-pregnant-your-rights"],
 "optional": false,
 "match_terms": ["tell your employer", "notify your employer", "due date"]}
```

Spines fetched from GOV.UK have neither field, so they score exactly as before.
`match_terms` matter only when several steps link the same page: a guide whose
steps each have their own links does not need them. `data/examples_baby/` does
not include the having-a-baby spine; the terms used for it are recorded in the
mapping's `revisions`.

The mapping carries its own copy of the spine (`spine`), so editing the spine
file changes nothing until you either re-run `map` or copy the new fields into
the mapping's `spine`, then re-run `build`.

## The mapping

```json
{"mappings": [{
  "step_by_step": "/learn-to-drive-a-car",
  "rules": [
    {"step": 4, "fact": "theory_ahead", "drop_when": false,
     "why": "no theory test ahead"},
    {"step": 6, "question": "q1_vehicle", "answers": ["car"], "exclude": true,
     "why": "only relevant to car learners"}],
  "blocks": [
    {"question": "q6_permission_to_live", "answers": ["no", "unsure"],
     "steps": [2, 3, 4, 5, 6], "why": "cannot apply for a provisional"}],
  "scope": [
    {"question": "q1_vehicle", "answers": ["car"]},
    {"question": "q4_nation", "answers": ["northern_ireland"], "exclude": true}],
  "spine": [ ... the steps as fetched ... ]
}]}
```

**A rule comes in one of two forms.** A _fact-form_ rule (`fact` + `drop_when`)
drops its step when a derived fact resolves to the given boolean — the right
choice when a step's relevance combines several answers, which is exactly what a
fact exists to capture. A _question-form_ rule (`question` + `answers`, with an
optional `exclude`) drops its step based on a single raw answer, for the cases
where one question settles it and no fact is needed; `exclude` inverts the match,
so the example above keeps step 6 only for car learners. Exactly one form per
rule — carrying both is a validation error.

**A step can have several rules, one per condition it needs.** It drops out if
any of them drops it, so it stays only for people who meet every condition, and
its `why` names each rule that fired. A step in the having-a-baby guide, for
example, needs the person to be the birth parent or partner, to be still
expecting, and to have an employer: three rules. Rules only combine this way.
A step that applies when _either_ of two different questions is satisfied
needs a fact in the model that captures it.

**`drop_when` is the field to check hardest.** Fact polarity has no convention:
`theory_ahead=true` means the theory steps apply, `theory_exempt=true` means
they do not. Same shape, opposite meaning. This cannot be inferred — an earlier
version guessed it from facts and steps citing the same pages and got one rule
in four right, while confidently suggesting `theory_exempt` where the answer
was `theory_ahead`.

**`scope` is a list because narrowing to a route is rarely enough.** The
driving guide covers cars, and also only Great Britain. One condition includes,
another excludes.

**`spine` is embedded**, so `build` and `score` need neither the network nor
the subgraph. The mapping is the complete artefact.

Hand-writing a mapping is entirely reasonable — it is eight decisions, and
`example_mapping_driving.json` shows the format. The rest of the pipeline does
not care where it came from.

## The answer keys

```json
{
  "profile_id": "P024",
  "step_by_step": "/learn-to-drive-a-car",
  "verdicts": [
    {
      "step": 4,
      "title": "Prepare for your theory test",
      "verdict": "not_required",
      "why": "theory_ahead=false"
    }
  ]
}
```

Each step gets one verdict, in this order of precedence:

| Verdict | When |
|---|---|
| `blocked` | A block applies: the person is not permitted to take this step |
| `not_required` | A rule drops it: the step does not apply to this person |
| `optional` | It applies, but the spine marks it `"optional": true` |
| `required` | It applies |

An optional step that does not apply to someone is still `not_required`.

## Scoring

```json
{
  "summary": {
    "profiles": 83,
    "plans_without_ground_truth": 0,
    "mean_f1": 0.984,
    "perfect": 77,
    "presented_a_blocked_step": 0,
    "missed_a_required_step": 6
  }
}
```

`presented_a_blocked_step` is deliberately outside the F1 average: it is a
different class of failure and should not be traded off against coverage.

**Optional steps are neutral.** Leaving one out is not a miss, and showing one
is neither a hit nor an extra, so it counts towards neither recall nor
precision. Each profile's score lists the optional steps its plan showed in
`optional_present`, so you can still see how often the app includes them.

Plans are matched to answer keys by `profile_id`. A total mismatch is reported
as a mismatch and exits non-zero, rather than silently producing a mean F1 of
zero that reads like a broken app.

## Limits

One model call per guide, with no caching or retry. The mapping stage needs
network access to GOV.UK; nothing else does.

A guide is only as current as the moment you fetched it. Re-run `map` and
diff the mapping if GDS reorders a step.

---

# Part 3 — Calling the planner agent (`run_app.py`)

## What this is for

The planner agent returns free-text steps, not step numbers. Ground truth uses
step numbers from the GOV.UK spine. `run_app.py` bridges them: it invokes the
hosted agent for each synthetic profile that has a ground-truth entry, maps the
returned tasks back onto spine step numbers by URL, and emits the plans in
the format `truth.py score` expects.

It also scores inline — comparing each plan against the ground truth as it
runs and writing aggregate metrics to `results.json` — so you get headline
numbers without a separate invocation.

## How it works

**It only calls the agent for profiles with ground truth.** The driving guide
covers a subset of all profiles (car / Great Britain only). Calling the agent
for profiles outside that scope produces plans that cannot be scored.

**It calls the agent the way the backend does.** It invokes the deployed
AgentCore runtime with each profile's `situation` and a `user_context` of its
answer codes and age, and adds today's date to the context as the backend Worker does — without it the planner works out
deadlines from its training cutoff. Each call uses a fresh session.

**It maps tasks to step numbers by URL.** Each task the agent returns carries a
`gov_service_url`. The spine embedded in `truth.json` carries the GOV.UK
paths for each step. No model call sits in this path: the mapping is
deterministic. For each task:

1. **A URL linked from one step** counts that step as covered.
2. **A sub-page counts as its parent page.** `/maternity-pay-leave/pay` matches
   a step that links `/maternity-pay-leave`.
3. **A URL linked from several steps** is decided by the task's title. It
   credits every one of those steps whose `match_terms` appear in the title,
   as whole words or phrases, ignoring case. A task can do more than one stage:
   "Check and claim Statutory Maternity Pay" credits both the "check" and the
   "give notice" steps.
4. **If no term matches,** it credits the earliest of those steps, as matching
   on URL alone does.

Some guides need step 3 more than others. In the having-a-baby step by step,
`/maternity-pay-leave` is linked from six steps (check what you can get, tell
your employer, give notice, start leave, after the birth, claim money), so
without `match_terms` every citation of it would count as the first.

**It scores as it runs.** After mapping each plan it calls the same scoring
function `truth.py score` uses and accumulates the per-profile results.
Aggregate precision, recall and F1 are ready by the time all profiles are
processed, with no second pass needed.

## Why it's built this way

**URL matching keeps the scoring path model-free.** Comparing the API's prose
step descriptions to spine step titles would need a model, introducing a
non-deterministic judgement between the app and its score. URL matching is
exact, repeatable, and cheap. Where a URL alone cannot say which step a task
does, a short list of terms reviewed alongside the guide decides, so the
judgement is written down and applied the same way every time.

**Scoring uses the same function as `truth.py score`.** `run_app.py` imports
`score` from `truth.py` directly, so the inline metrics and the standalone
scorer cannot diverge.

---

## Reference

Invokes the hosted planner agent for each in-scope synthetic profile, maps
returned tasks onto spine step numbers, and writes scored plans to stdout and
aggregate metrics to `results.json`.

## Install

```bash
pip install -U boto3
export AGENT_RUNTIME_ARN=arn:aws:bedrock-agentcore:<region>:<account>:runtime/<planner-id>
```

Run with AWS credentials that allow `bedrock-agentcore:InvokeAgentRuntime` on
that ARN (for example, get them with `gds-cli aws [PROFILE] -e` and copy them
into your shell). The region is taken from the ARN.
`agentcore status` shows the deployed runtime ARN. If the deployed endpoint is
not `DEFAULT`, set `AGENT_ENDPOINT_NAME`, as the backend does.

`run_app.py` calls no judge model. For LLM-based metrics (relevance,
consistency), see the [metrics harness](#llm-based-metrics-metricsharnesspy).

## Run

```bash
# Run all profiles and emit plans to stdout
python run_app.py data/driving_profiles.json data/truth.json > data/app_plans.json

# Test a single profile
python run_app.py data/driving_profiles.json data/truth.json --profile P011 --verbose

# Re-match and re-score saved responses, without calling the agent
python run_app.py data/driving_profiles.json data/truth.json \
    --from-raw data/raw_part1.json data/raw_part2.json > data/app_plans.json

# Score every plan in a metrics.harness plans file, without calling the agent
python run_app.py data/driving_profiles.json data/truth.json \
    --from-plans data/plans.json --results-out data/results_quality.json > data/app_plans.json
```

`truth.json` is required — it carries the per-guide spine used to map the
agent's cited URLs onto step numbers.

**Scoring the harness's plans.** `python -m metrics.harness generate` (Part 4)
writes G plans per profile, saving after each profile and retrying failed
calls. `--from-plans` scores every one of them against the answer key, so plan
quality and the LLM metrics are measured on the same plans. The results record
the plans file and its `generated_at` as `metrics.harness score` does, which is
how the two results files can be paired.

| Flag | Default | Purpose |
|---|---|---|
| `--agent-runtime-arn` | `$AGENT_RUNTIME_ARN` (required unless `--from-raw` or `--from-plans`) | Hosted planner runtime |
| `--profile` | — | Run one profile id only, for testing |
| `--raw` | — | Save full agent responses, and how each task was matched, here (with `--from-plans`, only how each task was matched) |
| `--from-raw` | — | Use responses saved with `--raw` (one or more files) instead of calling the agent |
| `--from-plans` | — | Score every plan in a `metrics.harness generate` plans file instead of calling the agent |
| `--verbose` | off | Print per-task URL trace to stderr |
| `--results-out` | `results.json` | Where to write scoring results |

**Save responses with `--raw`.** Each agent call takes minutes. With the
responses saved, a change to matching, to `match_terms` or to the answer key
can be re-scored with `--from-raw` in seconds, at no cost. In the saved file,
each task's trace records the steps it matched (`steps`, a list) and how they
were decided (`how`: `url`, `terms`, `fallback` or `unmatched`).

**A long run can be split.** To generate plans with live calls, use
`metrics.harness generate` (Part 4): it saves after every profile and continues
with `--resume`. `run_app.py` writes its outputs only when it finishes, and each
call can take a few minutes, so a long run may outlast your credentials. Split the profiles file into parts, run each part with its own
`--raw`, `--results-out` and output files, and score the merged plans with
`truth.py score`. Running parts in parallel is faster but can slow every call
past the 5-minute timeout; one part at a time is more reliable.

## The plans it produces

Emitted to stdout; pipe to a file and pass to `truth.py score` for the full
per-profile breakdown:

```json
{
  "plans": [
    { "profile_id": "P024", "step_by_step": "/learn-to-drive-a-car", "steps": [2, 4, 5, 6] }
  ]
}
```

```bash
python truth.py score data/app_plans.json data/truth.json
```

## The results file

`results.json` (or `--results-out`) is written on every run:

```json
{"generated_at": "...",
 "config": {
   "source": "plans", "plans_file": "/…/data/plans.json", "plans_generated_at": "...",
   "profiles_file": "/…", "weights_file": "/…", "truth_file": "/…", "truth_sha256": "…",
   "G": 2, "matcher": "url; sub-page as parent; match_terms on task title for shared urls"},
 "steps": {"/having-a-baby": [{"step": 1, "title": "Check what leave, pay and support you can get", "optional": false}]},
 "scoring": {
   "aggregate": {
     "precision": 0.90, "recall": 0.57, "f1": 0.70,
     "mean_precision": 0.93, "mean_recall": 0.60, "mean_f1": 0.71,
     "profiles_scored": 59, "plans_scored": 59,
     "perfect": 1, "presented_a_blocked_step": 0, "missed_a_required_step": 55},
   "weighted_aggregate": {"mean_precision": 0.89, "mean_recall": 0.60, "mean_f1": 0.69, "weight_scored": 1.0},
   "per_profile": [
     {"profile_id": "P003", "plan": 1, "step_by_step": "/having-a-baby",
      "precision": 1.0, "recall": 0.5, "f1": 0.667, "missing": [1, 10], "extra": [],
      "optional_present": [4], "counts": {"required": 6, "covered": 3, "shown": 3},
      "step_detail": [{"step": 8, "verdict": "required", "covered": true,
                       "tasks": [{"title": "Register the birth", "url": "…", "how": "url"}]}],
      "unmatched_tasks": [{"title": "Apply for Tax-Free Childcare", "url": "…"}]}]}}
```

- **`config`** says what was scored: the plans (or raw responses), the
  profiles and weights, and the answer key with its hash, so runs scored
  against different answer keys are not mistaken for comparable. The agent's
  ARN is never recorded.
- **`steps`** copies the step titles, and which are optional, from the answer
  key, so old results keep the titles they were scored against.
- **`aggregate`** has two kinds of figure. `precision`, `recall` and `f1` are
  pooled: counts summed over every plan, then divided once. `mean_*` average
  each plan's own score, as `truth.py score` does; quote `mean_f1` when
  comparing with it.
- **`weighted_aggregate`** appears when the profiles carry a `weight`
  (`weights.py`): per-plan scores averaged by profile weight, split evenly
  across a profile's plans.
- **`per_profile`** has one row per plan (`plan` numbers them, as the harness
  does). `step_detail` gives each step's verdict, whether the plan covered it
  and the tasks that did, and how they matched; `unmatched_tasks` lists tasks
  that cite nothing in the guide.

As with `truth.py score`, `presented_a_blocked_step` is kept outside the F1
average — it is a different class of failure and should not be traded off
against coverage.

## Limits

The hosted agent must be deployed and your credentials must be allowed to
invoke it. A failed invocation is reported on stderr and the profile is skipped
rather than retried. Each call waits up to 5 minutes for a plan. Do not
interrupt a run: plans, `--raw` and `--results-out` are all written at the end.

Matching is per step, not per item within a step. `match_terms` look at the
task title only, so a title with no stage word ("Arrange Statutory Paternity
Pay") falls back to the earliest step linking its URL. A task that cites a page
outside the guide is never credited, even if it does what a step describes.

URLs cited by the app that are not in any guide's spine are reported on
stderr. They may be legitimate GOV.UK pages outside the step-by-step, or
miscited URLs that will never score — worth investigating if the unmatched
count is unexpectedly high.

---

# Part 4 — LLM-based metrics (`metrics/harness.py`)

## What this is for

`run_app.py` scores plans structurally — coverage of spine steps, precision,
recall, F1. Those metrics do not capture whether a plan is relevant to the
specific person, or consistent across multiple runs.

The metrics harness adds two LLM-judged metrics that run **independently of
the main pipeline** — no truth file, no spine, no F1:

- **Relevance** — are the plan's tasks genuinely relevant to this person's
  situation? Each task is classified `relevant`, `contradicted` (the right topic, but a
  fact about the person rules it out) or `irrelevant`.
- **Consistency** — given `G` plan generations for the same profile, does the
  user get the same plan each time? Three measures, each covering something the
  others do not: which services the plans recommend (computed, no judge), what
  they say about those services (LLM-judged), and the plans' steps and summary
  (LLM-judged).

## How it works

The harness runs in two steps, so the slow part happens once:

1. **`generate`** invokes the hosted planner agent (`--agent-runtime-arn`) `G`
   times per profile and saves the plans to a plans file. Each agent call can take
   minutes.
2. **`score`** reads a plans file, runs each judge `N` times per profile to smooth
   variance, and writes a `results.json` with per-profile and aggregate scores.
   Judging is fast, so you can rescore the same plans as often as you like, for
   example after editing `metrics/relevance_prompt.md`,
   `metrics/structure_consistency_prompt.md` or `metrics/fact_consistency_prompt.md`.

The plans file records the generation settings (`G`, the runtime ARN, the
profiles file, and the experiment arm as `config.arm` if `--arm` was used), every
requested profile, the plans with the situation and
context each was generated from (including `today`, so a rescore judges against
the same date), and any profiles that failed. `generate` saves it after every profile, so an
interrupted run keeps the profiles already done. Each `results.json` records which
plans file it came from (`plans_file`, `plans_generated_at`), the profile it was
limited to if `--profile` was used (`scored_profile`, a list), and the judge settings.

The plans file contains the runtime ARN, which includes your AWS account ID, so
check it before sharing. `results.json` never records the ARN: the key is dropped,
and the ARN is replaced with `<runtime-arn>` if an error message quotes it.

Two knobs control cost and statistical quality:

- `G` — plan generations per profile (consistency needs G≥2 to be meaningful).
- `N` — judge repeats per metric per profile.

**Relevance** per profile: a plan's score is the share of its tasks judged
`relevant`; average the `N` repeats within each plan, then average
across the plans. The profile's `scores_by_plan`, `min` and `max` show how much its
plans differ. Plans with no scoreable result are left out of the average.

**Relevance** also reports `repeat_range`: the lowest and highest score the
profile got across the `N` judge repeats.

**Consistency** per profile. Each score is a share between 0 and 1. The judged
scores are the mean over the `N` repeats, with `*_range` giving the lowest and
highest repeat. A smaller `G` gives noisier scores.

- `service_stability` (no judge) is the mean pairwise Jaccard overlap of the
  services (by URL) each plan recommends. Its range is the lowest and highest
  pair of plans. With 3–4 services per plan, one extra service moves a pair's
  overlap by about 0.25, so treat small differences between runs as noise.
  `services_not_in_every_plan` lists the services that some plans recommend and
  others do not.
- `fact_consistency` is the share of services, among those in two or more plans,
  where the judge finds no contradiction in what the plans say about them. For
  each such service it makes one call (`metrics/fact_consistency_prompt.md`),
  comparing every plan's task for it: cost, department, deadline, requirements,
  how to apply and so on. Wording and extra detail are not contradictions.
  `fact_checks` lists each judgement, with the contradictions and plan numbers.
- `structure_consistency` is the share of pairs of plans with the same
  structure. It makes one call per pair (`G×(G−1)/2` per repeat) using
  `metrics/structure_consistency_prompt.md`. The judge sees the person's
  situation and facts and, for each plan, the summary and the title and summary
  of each step, and lists every difference in step count, what the steps cover,
  their order, or what the summary tells the person. A pair is the same if it
  lists none, so an extra step counts as a difference, but wording does not.
  The services in the steps, and what is said about them, are left to the other
  two measures. Each pair is shown in a random order, seeded by the repeat and
  pair so reruns match, to cancel position bias. `pairs` lists every pair's
  differences.

A judge call that fails (for example Bedrock throttling) or whose reply cannot be
parsed is tried again, up to twice (see **Judge retries** below). If it still fails,
the pair or service is marked `unjudged`, with an `error`, and left out of the
score. Relevance works the same way: a task with no usable verdict is `unjudged`,
with the reason as its `rationale`. The judge makes one call per plan, so a failed
call leaves all of that plan's tasks unjudged. A reply that skips only some of a
plan's tasks is not retried; just those tasks are `unjudged`.

The overall aggregate for each metric is the mean of the per-profile scores.
Consistency scores from before this change (`holistic`, `order_agreement`,
`field_mismatches`, `modal_plan_share` and so on) are not comparable.

**Retries and coverage.** A failed plan generation is retried up to
`--max-attempts` times (default 3), waiting 5s, then 10s, and so on up to 60s.
Only transient failures are retried: throttling, server errors, timeouts,
connection errors and empty or malformed replies. A timeout is
`--timeout` seconds (default 900) with no reply. Permanent errors (access
denied, bad request, missing or expired credentials) fail at once. The plans file
is always written, and `generate` exits 1 if any profile was skipped or short, so a
script can tell. `score` carries this into a `coverage` block in `results.json`
listing `profiles_requested`, `profiles_scored`, `skipped_profiles` (each with its
last error), `plans_per_profile` and `profiles_short` (profiles that got fewer than
`G` plans). `score` prints a warning for an incomplete plans file but exits 0.

Profiles `generate` skipped for being under `--min-weight` are not failures: they
are saved in the plans file as `below_min_weight` and listed in
`coverage.profiles_below_min_weight`. When `score` is weighted, their weight counts as
unscored in `coverage.weight_scored`, so it shows the share of weight actually
covered.

Two env vars keep the models separate, with no fallback between them:
`ANTHROPIC_MODEL` is the model the _hosted app_ uses to generate plans (set in
`agentcore.json`; the harness never reads it), and `EVAL_ANTHROPIC_MODEL` is the judge model. The
harness exits if `EVAL_ANTHROPIC_MODEL` (or `--judge-model`) is not set.

## Run

```bash
cd scripts/evaluation/plan-generation

# Unweighted: generate 3 plans per profile, once, then score them
python -m metrics.harness generate data/profiles/driving_profiles_v5.json -G 3 -o data/plans.json
python -m metrics.harness score data/plans.json -N 2 --results-out results.json

# Weighted, in this order (weights.py after situations.py, before generate).
# Profiles weighted below 0.005 are skipped by generate; score finds the weights
# in the file generate read, so it needs no --weights.
python weights.py data/profiles/driving_profiles_v5.json data/weights/driving_weights_v2.json \
    -o data/profiles/driving_profiles_v5_w2.json
python -m metrics.harness generate data/profiles/driving_profiles_v5_w2.json -G 3 -o data/plans.json
python -m metrics.harness score data/plans.json -N 2

# Plans already generated from an unweighted file: add the weights at score time
python -m metrics.harness score data/plans.json -N 2 --weights data/profiles/driving_profiles_v5_w2.json

# Score one profile, relevance only, while iterating on the prompt
python -m metrics.harness score data/plans.json --profile P013 --metrics relevance

# Generate and score a few profiles, weighted (the weights file may hold more profiles)
python -m metrics.harness generate data/profiles/driving_profiles_v5.json --profile P001 P013 P087 -o data/plans.json
python -m metrics.harness score data/plans.json --profile P001 P013 --weights data/profiles/driving_profiles_v5_w2.json

# Generate against an explicit runtime
python -m metrics.harness generate data/profiles/driving_profiles_v5.json -G 3 -o data/plans.json \
    --agent-runtime-arn arn:aws:bedrock-agentcore:<region>:<account>:runtime/<planner-id>

# Generate for an experiment arm: its runtime and settings come from data/experiments/arms.json
python -m metrics.harness generate data/profiles/driving_profiles_v5_w2.json -G 3 \
    --arm r-web -o data/experiments/r-web/plans.json
```

`generate` needs `AGENT_RUNTIME_ARN` (or `--agent-runtime-arn`) and credentials
with `bedrock-agentcore:InvokeAgentRuntime` on the runtime. As in `run_app.py`,
today's date is added to each profile's context and `AGENT_ENDPOINT_NAME` selects
a non-`DEFAULT` endpoint. `score` needs `EVAL_ANTHROPIC_MODEL` (or `--judge-model`)
and Bedrock model access for the judge, but not the agent. If using AWS SSO, get
credentials with `gds-cli aws [PROFILE] -e` and copy them into your shell.

`generate` flags:

| Flag | Default | Purpose |
|---|---|---|
| `--profile` | — | Generate for these profile ids only (one or more; put it after the positional arguments) |
| `-G` | 3 | Plan generations per profile |
| `--agent-runtime-arn` | `$AGENT_RUNTIME_ARN` (required unless `--arm`) | Hosted planner runtime used to generate plans |
| `--arm` | — | Label the plans with an experiment arm from the arms file, and use its runtime (see below) |
| `--arms-file` | `data/experiments/arms.json` | Where `--arm` looks the arm up |
| `--max-attempts` | 3 | Tries per plan generation, including the first |
| `--timeout` | 900 | Seconds to wait for each plan before the attempt fails, recorded as `config.timeout_s`. AgentCore allows 15 minutes; R-WEB takes about 5 on a heavy having-a-baby profile, so a shorter wait drops its slowest runs. `--resume` warns if the file was started with a different wait |
| `--min-weight` | 0.005 | Skip profiles whose `weight` (from `weights.py`) is below this, which is 0.00 at 2 d.p.; profiles with no weight are never skipped; `0` keeps all |
| `-o`, `--plans-out` | `plans.json` | Where to write the plans file |
| `--resume` | off | Continue `--plans-out` if it exists instead of overwriting it (see below) |

**Long runs: `--resume`.** `generate` saves after every profile, so when
credentials expire or a run is interrupted, the plans made so far are kept. Run
the same command again with `--resume` and it carries on:

- profiles that already have G plans are kept as they are;
- a profile with fewer than G is topped up, and one that failed is tried again;
- the file keeps its original `generated_at`, so results already scored against
  it still pair with it on the dashboard; each resume is recorded in
  `config.resumed_at`.

The file must have been made with the same `-G`, profiles file and arm (the
same label and settings, or no arm); otherwise `--resume` stops with an error
rather than mixing two runs. If the file does not
exist yet, `--resume` starts it. Without `--resume`, an existing plans file is
overwritten, with a warning. `--profile` and `--min-weight` can change between
resumes, for example to add profiles to a file.

**Experiment arms: `--arm`.** For the service graph experiments, each arm is a
deployed planner runtime with its own graph variant, prompt or tools. The arms
file, `data/experiments/arms.json`, is written by hand after an arm is deployed,
with one entry per arm label:

```json
{
  "r-web": {
    "runtime_arn": "arn:aws:bedrock-agentcore:eu-west-2:<account>:runtime/<planner-id>",
    "variant": ["web-only"],
    "blocked": false,
    "prompt_path": "prompts/baseline-web.md",
    "image_digest": "sha256:…",
    "model_id": "eu.anthropic.claude-…",
    "graph_version": "sha256:…",
    "web_cache_run_id": "r-web-2026-12-10"
  }
}
```

Every field but `web_cache_run_id` (web arms only) is required. `graph_version`
is the `graph_version` the arm's graph server logs at startup. `--arm r-web` uses
the arm's `runtime_arn`, so `--agent-runtime-arn` is not needed; giving both with
different ARNs is an error. The plans file records the label and settings, without
the ARN, as `config.arm`, and both results files copy it: `score`'s `results.json`
and `run_app.py --from-plans --results-out`. `generate` stops with an error naming
the problem if the arms file is missing or invalid, the arm is not in it, or a
field is missing. Plans made without `--arm` have no `config.arm`, as before.

`score` flags:

| Flag | Default | Purpose |
|---|---|---|
| `--profile` | — | Score these profile ids only (one or more; put it after `plans`) |
| `-N` | 1 | Judge repeats per metric per profile |
| `--metrics` | all | Space-separated subset: `consistency relevance` |
| `--judge-model` | `$EVAL_ANTHROPIC_MODEL` (required) | Bedrock model for LLM judging |
| `--judge-region` | `eu-west-1` | AWS region for judge model |
| `--weights` | the weights in the profiles file `generate` read | Profiles file written by `weights.py`; adds `weighted_aggregate` and `coverage.weight_scored` to the results. Without it, `score` uses the plans file's `config.profiles_file` if it has a weight for every scored profile, and otherwise scores unweighted (with a note if the file is unreadable or only partly weighted). `results.json` records the file used as `weights_file` |
| `--results-out` | `results.json` | Where to write metric results |
| `--resume` | off | Continue a run that stopped part-way (see below) |

**Long runs: `--resume`.** `score` writes `--results-out` only when every
profile has been judged, but it saves each profile's judgements as it goes, to
`<results-out>.partial`. If a run stops part-way (expired credentials, say), run
the same command again with `--resume`: profiles already judged are not judged
again, and the results are the same as from one uninterrupted run. The
`.partial` file is removed once the results are written. A resume must use the
same plans file, `-N`, `--metrics` and judge model and region; otherwise it stops
with an error rather than mixing judgements. Without `--resume`, a leftover
`.partial` is discarded, with a warning. A profile cut off part-way is judged
again in full.

## Viewing results

`dashboard.py` turns results files into one HTML page you open in a browser. It
reads two kinds: the relevance and consistency results that `metrics.harness score`
writes, and the plan-quality results that `run_app.py --from-plans --results-out`
writes (Part 3). It reads files already on disk, so it needs no AWS credentials,
no judge model and no install beyond Python's standard library.

```bash
cd scripts/evaluation/plan-generation

# 1. Score into data/results/ (the dashboard's default folder). Without
#    --results-out, score writes results.json to the current directory instead.
python -m metrics.harness score data/plans.json -N 2 --results-out data/results/results_w2.json

#    Optionally, score plan quality for the same plans file, into the same folder
python run_app.py data/profiles/profiles.json data/truth.json \
    --from-plans data/plans.json --results-out data/results/quality_w2.json > /dev/null

# 2. Build the page from every results file in that folder
python dashboard.py                    # writes data/results/dashboard.html

# 3. Open it (macOS; on Linux use xdg-open, or double-click the file)
open data/results/dashboard.html
```

To read results kept elsewhere, or to write the page somewhere else:
`python dashboard.py <results-dir> -o <out.html>`. The argument is a directory, not
a single file. Re-run step 2 after every `score` run to add the new file.
`dashboard_template.html` must stay next to `dashboard.py`, which fills it in.

**Evaluations.** Results files that scored the same plans (the same plans file
name and `plans_generated_at` in their `config`) are shown together as one
evaluation. A file with no partner is shown on its own. A dropdown at the top
switches between evaluations (newest first; the evaluation's first file is also in
the URL, for example `dashboard.html#results_w2.json`).

**Views.** Each evaluation has up to three views; a view whose results are
missing is greyed out.

- **Overview** (needs both kinds): headline scores in two groups, "what's in the
  plans" (relevance and consistency) and "what's missing" (plan quality against
  the answer key), each with a mean and a weighted mean; one row per profile with
  every score, its spread across plans, and the steps missed in every plan; and
  **judge against the answer key**, a table of every task by the judge's majority
  verdict across repeats (a tie is "split") and by whether it covers a step that
  applies, only steps that do not apply, or nothing in the guide. Highlighted cells
  are where the two disagree, such as a task the answer key counts but the judge
  says a deadline rules out, or where the planner goes beyond the guide; click a
  count to list its tasks with the judge's reasons. Picking a profile shows each
  plan's steps against the answer key, the task that covered each step and how it
  was matched, with the judge's verdict on each task.
- **Plan quality**: F1, recall and precision (mean and weighted mean), plan counts
  (blocked steps shown first, in red when above 0); coverage by step, with how
  often each step is shown to someone it does not apply to; a profile by step grid
  with one square per plan; and the same profile drill-down.
- **Relevance and consistency**: the harness results, as below.

The relevance and consistency view shows:

- the run's settings and coverage, with warnings for skipped or short profiles, profiles
  below the minimum weight, and judge calls that returned nothing (left out of the
  scores);
- a mean and a weighted mean for each metric, with the lowest-scoring profile;
- per-profile scores with their spread (click a column heading to sort, hover a
  profile ID for its answers);
- relevance verdicts by profile, and the services most often flagged
  contradicted or irrelevant;
- the judge's evidence, in tabs: flagged tasks with rationales (tick "Include
  relevant tasks" to see all), fact contradictions, structure differences
  between pairs of plans, and services missing from some plans;
- for a profile you pick (click its row, or use the Profile dropdown): its answers,
  which services each plan contains, and each plan's tasks with their verdicts.

Situations, answers and weights are not in the results files. The dashboard reads
them from the profiles file the run recorded (`weights_file`, else `profiles_file`),
and falls back to the same file name in `data/profiles/` if the recorded path no
longer exists. If neither is found the page still works but omits them, with a
warning. Files in other formats in the folder (`truth.py score` output, review
packets, plan-quality results written before `run_app.py` recorded a `config`)
are skipped with a message.

The page embeds the full contents of the results files and works offline. Like the
results files, it contains local file paths and the judge's text about each plan, so
check it before sharing. It never contains the runtime ARN.

## Tool results

`generate` also keeps what the planner's tools returned for each plan, for
faithfulness and the experiment measures that check a plan against what the
planner saw. It asks the runtime for them, and each generation's go in a folder
next to the plans file, named after it:

```
data/plans.json
data/plans.tool-results/<session_id>.json    # one per generation
```

Each file holds `{session_id, tool_results, run_stats}`. `tool_results` lists
every tool call in order, each with `tool_name`, `input`, `status`, the `result`
text and its length (`result_chars`). `run_stats` has the model, token counts
(including cache reads and writes), agent loop cycles, the agent's own run time
and the calls per tool. The file is written before its plan is added to the plans
file, so every plan in a stopped run has its file.

Each plan in the plans file gains:

| Field | What it holds |
|---|---|
| `tool_results_file` | The generation's file, relative to the plans file (`plans.tool-results/<session_id>.json`); `null` if the runtime sent none |
| `run_stats` | As in the file |
| `tool_call_count` | Number of tool calls |
| `tool_result_chars` | Total length of the tool results |
| `response_time_s` | How long the successful call took, without earlier failed attempts or the waits between them |

Read the results with the loader, not by opening the file yourself:

```python
from metrics.tool_results import load_tool_results

found = load_tool_results("data/plans.json", generation)  # one entry from doc["plans"][pid]
if found is not None:
    found["tool_results"], found["run_stats"]
```

It returns `None` for a plan with no tool results, and raises
`ToolResultsError`, naming the path, if the recorded file is missing or not valid
JSON. Paths are relative, so move or copy the plans file and its folder together.

A runtime deployed before tool results were added returns only the plan. Its
plans are saved as before, marked `no_tool_results: true`, and counted in
`config.generations_without_tool_results`; `generate` warns once per run. Plans
files made before this change have none of these fields, and `score`,
`run_app.py --from-plans`, `--resume` and the dashboard read them as before.

**Size.** A generation's tool results are typically 100–250 KB, so a full run
(about 170 generations) adds tens of MB. The folder sits in `data/`, which git
ignores, like the plans and results files. Check it before sharing, as you would
the plans file.

## Limits

Consistency needs at least two plans. With `G < 2` it is null for every profile, and
a profile that ends up with only one plan after retries is null for that profile
(a plan cannot be compared against itself).

Each generation is one invocation of the hosted agent, which runs a full agent
loop and can take minutes. Calls run one after another. At the default `G=3`, a
16-profile run makes 48 invocations before any judging, plus any retries. Use
`--profile` for development iteration.

**Judge retries.** `--max-attempts` covers plan generation only. A judge call that
fails with a transient error (throttling, server error, timeout, connection error)
or returns an empty or unparseable reply is tried again up to twice, waiting 5s,
then 10s, with a line on stderr for each retry. Other permanent errors (such as a
bad request) are not retried. If the last try fails, the call does not stop
`score`: what it judged is marked `unjudged` and left out of the scores.
`score` prints a line per metric for each profile, and at the end the number left
unjudged, which the dashboard also shows. If there are many, rerun `score`, which
costs only the judge calls. The plans are already saved.

The exception is a credentials or permissions problem: access denied, or AWS
credentials that are missing or expired (including an expired SSO login). Every
later call would fail the same way, so `score` stops at once with an error and
exits non-zero instead of marking anything `unjudged`. `results.json` is written
only when judging finishes, so a stopped run writes nothing; fix the credentials
and rerun `score`.

Faithfulness (checking a plan against the knowledge-graph results the planner
saw) is not implemented yet. The tool results it needs are saved by `generate`
(see **Tool results** above) for plans from a runtime deployed after tool results
were added.


## Comparing experiment arms (`metrics/compare.py`)

For the service graph experiments (`docs/experiments/service_graph_experiments.md`).
`compare.py` judges a challenger arm against the current champion from runs already
generated and scored; it calls no model.

```bash
# 1. Store each scored run, with its metadata. Generate with --arm, score by both routes first.
python -m metrics.compare store data/plans.json \
    --results data/results.json --quality data/quality.json --eval-set driving \
    --to data/experiments/baselines/driving/R-SG/run-1

# 2. Measure the noise from the champion's two runs (A/A), pooled and per life event
python -m metrics.compare noise R-SG -o data/experiments/noise-r-sg

# 3. Once the team has agreed the margins: lock them (once, before step 1)
python -m metrics.compare lock

# 4. Judge a challenger
python -m metrics.compare compare e3-d1 \
    --challenger data/experiments/challengers/e3-d1 --champion R-SG
```

**Where runs live.** Each run is one arm's plans for one evaluation set, scored by both
routes, in its own directory:

```
data/experiments/baselines/<eval set>/<R-SG|R-WEB|R-CHAT>/run-<N>[-blocked]/
data/experiments/champions/<step>-<arm>/<eval set>/run-<N>[-blocked]/
data/experiments/challengers/<arm>/<eval set>/run-<N>[-blocked]/
```

Each holds `plans.json` (with its `plans.tool-results/` folder), `results.json`
(`metrics.harness score`), `quality.json` (`run_app.py --from-plans --results-out`) and
`meta.json`. `store` copies the three files in and writes `meta.json`: the arm's label,
variant, blocking flag, prompt path, image digest, model ID and graph version (from the
plans file's `config.arm`), the evaluation set, the run number, the profile weights,
SHA-256 hashes of the arm's prompt, the shared prompt (`agent/app/system_prompt.md`) and
the plan format (`agent/app/structured_outputs.py`), and `--items-removed` for a
Simplification arm. Store a run soon after making it, from the same checkout, because the
hashes are taken then. `store` refuses a plans file with no `config.arm`, results scored
from a different plans file, or a directory name whose `-blocked` doesn't match the arm.

The evaluation set name is the life event, and must match `life_events` in the stacks
file: for example `driving` and `having-a-baby`.

**What it refuses to compare.** A baseline with a different model ID, shared-prompt hash
or plan format, naming the field; a champion on a different graph version, naming both;
and any run whose graph version is `unknown`.

**Stacks: `data/experiments/stacks.json`.** One entry per experiment:

```json
{
  "experiments": {
    "e3-d1": {
      "stack": "simplification",
      "primary": ["f1", "relevance"],
      "guardrails": ["recall", "contradicted_rate"],
      "budget": null,
      "life_events": ["driving", "having-a-baby"]
    },
    "e1-a1": {
      "stack": "coverage",
      "primary": ["recall"],
      "guardrails": ["precision", "irrelevant_rate", "contradicted_rate"],
      "budget": {"max_tokens_ratio": 1.5, "max_p95_response_time_s": 600},
      "life_events": ["driving", "having-a-baby"]
    }
  }
}
```

`stack` is `coverage`, `simplification` or `right-for-this-person`, and picks the
adoption rule. `budget` is `null` (reported only) or limits measured against R-SG: median
tokens per plan as a multiple of R-SG's, and 95th-percentile response time in seconds.
`decide_on` is `unweighted` (the default) or `weighted`.

The measures are `recall`, `precision`, `f1` and `blocked_steps` (Route 1: mean blocked
steps presented per plan), and `relevance`, `irrelevant_rate`, `contradicted_rate` (the
shares of judged tasks with that verdict), `fact_consistency`, `structure_consistency` and
`service_stability` (Route 2). Each is a per-profile value, averaged over the profile's
plans and over the arm's runs.

**Margins: `data/experiments/margins.json`.** The worst change allowed for each measure,
signed: negative for measures where higher is better, positive for the rates and
`blocked_steps`.

```json
{"margins": {"recall": -0.03, "precision": -0.03, "f1": -0.03, "relevance": -0.02,
             "irrelevant_rate": 0.02, "contradicted_rate": 0.01}}
```

`lock` adds `locked_at` and writes the file's SHA-256 to `margins.lock`; it refuses to
lock twice unless you pass `--force` (record why). Without a lock, `compare` reports the
measures with no pass or fail; if the file has changed since it was locked, it refuses to
judge and names the file. The output records the hash.

**How it judges.** Profiles are paired across the two arms; only profiles in both count,
and the number left out is reported. A paired bootstrap (10,000 resamples, seed 20261208,
both recorded) resamples profiles within each life event, and the pooled result is the
mean of the life events' results, so each life event counts equally. Everything is
reported pooled and per life event, weighted and unweighted. `--single-event` judges on
one life event with no pooling (E6).

- **Noise floor:** the 95th percentile of the absolute bootstrapped difference between the
  champion's two runs (the largest pair, with more runs). With only one run, `compare`
  refuses to judge.
- **Smallest detectable effect:** 2.80 times the A/A bootstrap standard error (80% power,
  95% level). A margin smaller than it is flagged: that measure can't pass non-inferiority
  at this sample size.
- **Coverage and Right for this person:** the pooled primary measure must improve by more
  than the noise floor, with its 95% interval excluding zero; no life event's primary
  measure may be worse than the margin (no-harm); each guardrail must pass non-inferiority
  pooled (the worst end of its interval within the margin); and the budget must hold.
- **Simplification:** each primary measure (F1 and relevance) must pass non-inferiority
  pooled, and the no-harm check per life event; each guardrail must pass non-inferiority.
  The items removed are reported.
- **Drift, for every stack:** each guardrail must also pass non-inferiority against R-SG.
- **Blocked runs decide** where an arm has them; the unblocked runs get their own column.

R-SG, R-WEB and R-CHAT are read from `data/experiments/baselines/`. A baseline with no
stored runs (R-CHAT, for now) is an empty column and doesn't change the result.

**Output.** A Markdown table, printed and saved as
`<challenger>/compare-<experiment>.md`, and the same as JSON (`-o` sets another path).
The table has a column per arm, rows for pooled and each life event, the changes with
their intervals, margin, noise floor and detectable effect, the budget, and the result:
**Pass**, **Fail** with every failed rule named, or **Not judged** with the reason.
`compare` exits 0 whenever it writes a report, and 1 with an error if it can't compare.

---

# Part 5 — Scoring on AWS with AgentCore Evaluations (`metrics/agentcore.py`)

Optional, and run on demand. AgentCore scores each plan's relevance from the planner's traces.

```bash
# Once, and after editing a judge's prompt
python -m metrics.agentcore setup --judge-model eu.anthropic.claude-sonnet-5-5
# Plans, as in Part 4; then wait 5 minutes for the traces
python -m metrics.harness generate data/examples_ltd/driving_profiles_v5_w2.json --profile P032 P071 -G 2 -o data/plans.json
# Each judge's average
python -m metrics.agentcore evaluate data/plans.json
```
