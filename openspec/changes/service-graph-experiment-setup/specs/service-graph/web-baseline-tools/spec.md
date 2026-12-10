# Spec Delta

## Purpose

Gives the planner GOV.UK search and page-fetch tools that reproduce the original service graph
POC's no-graph control, so the R-WEB baseline (and E1 arms that reuse them) can show whether
the graph adds value over the planner finding GOV.UK content itself.

## ADDED Requirements

### Requirement: GOV.UK search tool
The `search_govuk(query)` tool SHALL query the GOV.UK Search API for the top 5 results and
return a numbered list giving each result's title, description and full gov.uk link.

#### Scenario: Search with results
- **WHEN** the planner calls `search_govuk` with "provisional driving licence"
- **THEN** it receives up to 5 numbered results, each with title, description and link

#### Scenario: Search API unavailable
- **WHEN** the Search API returns an error after retries
- **THEN** the tool returns an error message to the planner rather than an empty list

### Requirement: GOV.UK page-fetch tool
The `fetch_govuk_page(url)` tool SHALL download the page with a 10-second timeout and return
its text with scripts, styles and tags removed, basic entities decoded, whitespace collapsed,
and cut to 6,000 characters.

#### Scenario: Long page
- **WHEN** the planner fetches a page whose text exceeds 6,000 characters
- **THEN** it receives the first 6,000 characters of the cleaned text

#### Scenario: Slow page
- **WHEN** the page does not respond within 10 seconds
- **THEN** the tool returns a timeout error

### Requirement: Fetching is limited to allowed hosts
The fetch tool SHALL compare the URL's actual hostname with the `WEB_ALLOWED_HOSTS` setting
and refuse any URL whose hostname does not match. Entries SHALL support exact hosts and
`*.` subdomain wildcards. The default SHALL be `gov.uk`, `*.gov.uk` and `nidirect.gov.uk`.

#### Scenario: Allowed host
- **WHEN** the planner fetches `https://www.gov.uk/apply-first-provisional-driving-licence`
- **THEN** the page is fetched

#### Scenario: Look-alike host
- **WHEN** the planner fetches `https://gov.uk.example.com/page`
- **THEN** the tool refuses the URL without making a request

#### Scenario: Redirect off the allowlist
- **WHEN** an allowed URL redirects to a host not on the allowlist
- **THEN** the tool refuses to follow the redirect

### Requirement: Step-by-step pages blocked in blocked runs
When step-by-step blocking is on, the fetch tool SHALL refuse any path on the step-by-step
path list, and search SHALL exclude step-by-step pages from its results.

#### Scenario: Fetching a step-by-step guide while blocked
- **WHEN** blocking is on and the planner fetches `https://www.gov.uk/learn-to-drive-a-car`
- **THEN** the tool refuses the page and says it is unavailable

#### Scenario: Searching while blocked
- **WHEN** blocking is on and the planner searches
- **THEN** no result is a step-by-step page

### Requirement: Step-by-step path list is generated and versioned
A script SHALL list every step-by-step page from the GOV.UK Search API into a checked-in data
file, recording when it was generated. The tools SHALL read their block list from that file.

#### Scenario: Regenerating the list
- **WHEN** the script is run
- **THEN** the data file contains every current step-by-step path and its generation time

### Requirement: Web responses cached per run
Search and fetch responses SHALL be cached by run ID and request, so every plan in a run that
makes the same request sees the same content. Each cached response SHALL record when it was
retrieved. Requests SHALL back off and retry on HTTP 429.

#### Scenario: Repeated fetch in one run
- **WHEN** two plans in the same run fetch the same URL
- **THEN** both receive identical content and the page was downloaded once

#### Scenario: New run
- **WHEN** a later run with a different run ID fetches the same URL
- **THEN** the page is downloaded again

### Requirement: Web-only tool set
When `GRAPH_VARIANT` is `web-only`, the server SHALL expose only `search_govuk` and
`fetch_govuk_page`, and none of the graph tools.

#### Scenario: Listing tools in web-only mode
- **WHEN** a client lists tools from a server started with `GRAPH_VARIANT=web-only`
- **THEN** the list contains exactly `search_govuk` and `fetch_govuk_page`

#### Scenario: Listing tools in baseline mode
- **WHEN** a client lists tools from a server started with `GRAPH_VARIANT=baseline`
- **THEN** the web tools are not in the list
