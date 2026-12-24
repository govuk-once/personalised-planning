# e1-a1: c1 against R-SG

Stack: coverage. Primary: recall. Guardrails: precision, irrelevant_rate, contradicted_rate. Judged unweighted, on c1: driving unblocked, having-a-baby unblocked; R-SG: driving unblocked, having-a-baby unblocked.

Margins: `<lab>/margins.json` (locked, sha256:<hash>). Bootstrap: 300 resamples, seed 20261208.

## Values

Each cell is the unweighted mean, then the weighted mean in brackets.

| Scope | Measure | Challenger c1 | Champion R-SG | R-SG | R-WEB (blocked) | R-CHAT |
|---|---|---|---|---|---|---|
| pooled | recall | 0.701 (0.701) | 0.599 (0.599) | 0.599 (0.599) | 0.602 (0.602) |  |
| pooled | precision | 0.798 (0.798) | 0.798 (0.798) | 0.798 (0.798) | 0.800 (0.800) |  |
| pooled | f1 | 0.687 (0.687) | 0.689 (0.689) | 0.689 (0.689) | 0.690 (0.690) |  |
| pooled | blocked_steps | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| pooled | relevance | 0.898 (0.898) | 0.900 (0.900) | 0.900 (0.900) | 0.901 (0.901) |  |
| pooled | irrelevant_rate | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) |  |
| pooled | contradicted_rate | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| pooled | fact_consistency | — | — | — | — |  |
| pooled | structure_consistency | — | — | — | — |  |
| pooled | service_stability | — | — | — | — |  |
| driving | recall | 0.698 (0.698) | 0.599 (0.599) | 0.599 (0.599) | 0.604 (0.604) |  |
| driving | precision | 0.796 (0.796) | 0.796 (0.796) | 0.796 (0.796) | 0.800 (0.800) |  |
| driving | f1 | 0.685 (0.685) | 0.688 (0.688) | 0.688 (0.688) | 0.691 (0.691) |  |
| driving | blocked_steps | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| driving | relevance | 0.897 (0.897) | 0.900 (0.900) | 0.900 (0.900) | 0.900 (0.900) |  |
| driving | irrelevant_rate | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) |  |
| driving | contradicted_rate | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| driving | fact_consistency | — | — | — | — |  |
| driving | structure_consistency | — | — | — | — |  |
| driving | service_stability | — | — | — | — |  |
| having-a-baby | recall | 0.704 (0.704) | 0.599 (0.599) | 0.599 (0.599) | 0.601 (0.601) |  |
| having-a-baby | precision | 0.801 (0.801) | 0.800 (0.800) | 0.800 (0.800) | 0.800 (0.800) |  |
| having-a-baby | f1 | 0.690 (0.690) | 0.690 (0.690) | 0.690 (0.690) | 0.690 (0.690) |  |
| having-a-baby | blocked_steps | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| having-a-baby | relevance | 0.900 (0.900) | 0.900 (0.900) | 0.900 (0.900) | 0.902 (0.902) |  |
| having-a-baby | irrelevant_rate | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) | 0.100 (0.100) |  |
| having-a-baby | contradicted_rate | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) | 0.000 (0.000) |  |
| having-a-baby | fact_consistency | — | — | — | — |  |
| having-a-baby | structure_consistency | — | — | — | — |  |
| having-a-baby | service_stability | — | — | — | — |  |

## Challenger minus champion

Each change is the mean, with its 95% interval; positive means a higher value.

| Measure | Role | Scope | Change (unweighted) | Change (weighted) | Margin | Noise floor | Detectable effect | Profiles left out |
|---|---|---|---|---|---|---|---|---|
| recall | primary | pooled | +0.102 [+0.098, +0.106] | +0.102 [+0.098, +0.106] | -0.03 | 0.006 | 0.005 | 0 |
| recall | primary | driving | +0.099 [+0.092, +0.105] | +0.099 [+0.092, +0.105] | -0.03 | 0.008 | 0.009 | 0 |
| recall | primary | having-a-baby | +0.106 [+0.101, +0.110] | +0.106 [+0.101, +0.110] | -0.03 | 0.007 | 0.006 | 0 |
| precision | guardrail | pooled | +0.000 [-0.004, +0.004] | +0.000 [-0.004, +0.004] | -0.03 | 0.004 | 0.006 | 0 |
| precision | guardrail | driving | -0.001 [-0.007, +0.006] | -0.001 [-0.007, +0.006] | -0.03 | 0.006 | 0.010 | 0 |
| precision | guardrail | having-a-baby | +0.001 [-0.003, +0.005] | +0.001 [-0.003, +0.005] | -0.03 | 0.007 | 0.008 | 0 |
| f1 | reported | pooled | -0.002 [-0.007, +0.003] | -0.002 [-0.007, +0.003] | -0.03 | 0.004 | 0.006 | 0 |
| f1 | reported | driving | -0.003 [-0.011, +0.006] | -0.003 [-0.011, +0.006] | -0.03 | 0.007 | 0.010 | 0 |
| f1 | reported | having-a-baby | -0.001 [-0.004, +0.004] | -0.001 [-0.004, +0.004] | -0.03 | 0.006 | 0.008 | 0 |
| blocked_steps | reported | pooled | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.1 | 0.000 | 0.000 | 0 |
| blocked_steps | reported | driving | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.1 | 0.000 | 0.000 | 0 |
| blocked_steps | reported | having-a-baby | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.1 | 0.000 | 0.000 | 0 |
| relevance | reported | pooled | -0.002 [-0.007, +0.003] | -0.002 [-0.007, +0.003] | -0.02 | 0.005 | 0.006 | 0 |
| relevance | reported | driving | -0.003 [-0.011, +0.005] | -0.003 [-0.011, +0.005] | -0.02 | 0.010 | 0.010 | 0 |
| relevance | reported | having-a-baby | -0.001 [-0.004, +0.003] | -0.001 [-0.004, +0.003] | -0.02 | 0.008 | 0.008 | 0 |
| irrelevant_rate | guardrail | pooled | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.02 | 0.000 | 0.000 | 0 |
| irrelevant_rate | guardrail | driving | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.02 | 0.000 | 0.000 | 0 |
| irrelevant_rate | guardrail | having-a-baby | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.02 | 0.000 | 0.000 | 0 |
| contradicted_rate | guardrail | pooled | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.01 | 0.000 | 0.000 | 0 |
| contradicted_rate | guardrail | driving | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.01 | 0.000 | 0.000 | 0 |
| contradicted_rate | guardrail | having-a-baby | +0.000 [+0.000, +0.000] | +0.000 [+0.000, +0.000] | +0.01 | 0.000 | 0.000 | 0 |
| fact_consistency | reported | pooled | — | — | — | — | — | 56 |
| fact_consistency | reported | driving | — | — | — | — | — | 18 |
| fact_consistency | reported | having-a-baby | — | — | — | — | — | 38 |
| structure_consistency | reported | pooled | — | — | — | — | — | 56 |
| structure_consistency | reported | driving | — | — | — | — | — | 18 |
| structure_consistency | reported | having-a-baby | — | — | — | — | — | 38 |
| service_stability | reported | pooled | — | — | — | — | — | 56 |
| service_stability | reported | driving | — | — | — | — | — | 18 |
| service_stability | reported | having-a-baby | — | — | — | — | — | 38 |

## Budget (against R-SG)

- challenger: median tokens per plan 10000, 95th-percentile response time 60.0s
- R-SG: median tokens per plan 10000, 95th-percentile response time 60.0s
- limits: {'max_tokens_ratio': 1.5, 'max_p95_response_time_s': 600}

## Result

**Pass.**
