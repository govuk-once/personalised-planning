"""Per-arm system prompts (task 4.3): the R-WEB prompt changes only the tool section."""

from agent_env import APP_DIR

SECTION_START = "### TOOL INSTRUCTIONS (MANDATORY)"
SECTION_END = "### Output Format"
GRAPH_TOOLS = ["list_life_events", "plan_journey", "get_service", "check_eligibility"]


def split(prompt: str) -> tuple[str, str, str]:
    start, end = prompt.index(SECTION_START), prompt.index(SECTION_END)
    return prompt[:start], prompt[start:end], prompt[end:]


def test_baseline_web_keeps_everything_outside_the_tool_section():
    graph_before, _, graph_after = split((APP_DIR / "system_prompt.md").read_text())
    web_before, _, web_after = split((APP_DIR / "prompts" / "baseline-web.md").read_text())
    assert web_before == graph_before
    assert web_after == graph_after


def test_baseline_web_uses_the_poc_control_instruction_and_web_tools():
    _, tools, _ = split((APP_DIR / "prompts" / "baseline-web.md").read_text())
    assert (
        "Use GOV.UK web search and fetch tools to find accurate, up-to-date information before "
        "responding. Always check GOV.UK for current eligibility rules, deadlines, and "
        "application links."
    ) in tools
    assert "search_govuk" in tools and "fetch_govuk_page" in tools
    assert "gov_service_url" in tools
    for tool in GRAPH_TOOLS:
        assert tool not in tools
