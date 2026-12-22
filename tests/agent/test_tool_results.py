"""Tool results and run stats from the planner's message history (tasks 4.6 and 4.7).

tool_results doesn't import Strands, so these run in either environment. The message list
is written by hand in the shape Strands records (Bedrock Converse content blocks).
"""

import json

from tool_results import build_run_stats, extract_tool_results

BIG = "x" * 120_000


def tool_use(tool_use_id, name, tool_input):
    return {"toolUse": {"toolUseId": tool_use_id, "name": name, "input": tool_input}}


def tool_result(tool_use_id, content, status="success"):
    return {"toolResult": {"toolUseId": tool_use_id, "status": status, "content": content}}


MESSAGES = [
    {"role": "user", "content": [{"text": "Situation: I want to learn to drive"}]},
    {
        "role": "assistant",
        "content": [
            {"text": "Let me look that up."},
            tool_use("t1", "list_life_events", {}),
            tool_use("t2", "plan_journey", {"life_event_ids": ["driving"]}),
        ],
    },
    {
        "role": "user",
        # Results can come back in a different order from the calls.
        "content": [
            tool_result("t2", [{"text": BIG}]),
            tool_result("t1", [{"text": "line one"}, {"text": "line two"}]),
        ],
    },
    {
        "role": "assistant",
        "content": [
            tool_use("t3", "get_service", {"service_id": "nope"}),
            tool_use(
                "t4", "check_eligibility", {"life_event_ids": ["driving"], "user_context": {}}
            ),
            tool_use("t5", "get_service", {"service_id": "dvsa-driving-test"}),
            tool_use("t6", "get_required_information", {"life_event_ids": ["driving"]}),
        ],
    },
    {
        "role": "user",
        "content": [
            tool_result("t3", [{"text": "Error: no such service"}], status="error"),
            tool_result("t4", [{"json": {"summary": {"eligible": 1}, "name": "café"}}]),
            tool_result(
                "t5", [{"text": "Driving test"}, {"image": {"format": "png", "source": {}}}]
            ),
            tool_result("t6", []),
        ],
    },
    {
        "role": "assistant",
        "content": [tool_use("t7", "ResultPayload", {"plan": {"steps": []}})],
    },
    {"role": "user", "content": [tool_result("t7", [{"text": "Successfully validated"}])]},
]


def results():
    return extract_tool_results(MESSAGES, exclude_tool="ResultPayload")


def test_one_entry_per_call_in_call_order():
    entries = results()
    assert [e["tool_use_id"] for e in entries] == ["t1", "t2", "t3", "t4", "t5", "t6"]
    assert [e["index"] for e in entries] == list(range(6))
    assert entries[1]["tool_name"] == "plan_journey"
    assert entries[1]["input"] == {"life_event_ids": ["driving"]}


def test_entry_shape():
    assert set(results()[0]) == {
        "index",
        "tool_use_id",
        "tool_name",
        "input",
        "status",
        "result",
        "result_chars",
        "duration_ms",
    }
    assert results()[0]["duration_ms"] is None


def test_text_items_are_joined_with_newlines():
    assert results()[0]["result"] == "line one\nline two"
    assert results()[0]["result_chars"] == len("line one\nline two")


def test_an_error_result_keeps_its_status_and_text():
    error = results()[2]
    assert error["status"] == "error"
    assert error["result"] == "Error: no such service"


def test_json_content_is_serialised():
    entry = results()[3]
    assert json.loads(entry["result"]) == {"summary": {"eligible": 1}, "name": "café"}
    assert "café" in entry["result"]


def test_images_become_a_placeholder():
    assert results()[4]["result"] == "Driving test\n[image omitted]"


def test_an_empty_result_still_gets_an_entry():
    empty = results()[5]
    assert empty["result"] == ""
    assert empty["result_chars"] == 0
    assert empty["status"] == "success"


def test_a_120000_character_result_is_kept_whole():
    assert results()[1]["result"] == BIG
    assert results()[1]["result_chars"] == 120_000


def test_the_structured_output_tool_is_excluded():
    assert "ResultPayload" not in [e["tool_name"] for e in results()]
    assert "ResultPayload" in [e["tool_name"] for e in extract_tool_results(MESSAGES)]


def test_a_call_with_no_result():
    messages = [{"role": "assistant", "content": [tool_use("a", "plan_journey", {})]}]
    [entry] = extract_tool_results(messages)
    assert entry["status"] is None
    assert entry["result"] is None
    assert entry["result_chars"] == 0


def test_nothing_to_extract():
    assert extract_tool_results([]) == []
    assert extract_tool_results([{"role": "user", "content": [{"text": "hi"}]}, "junk"]) == []


# ─── run stats ────────────────────────────────────────────────────────────────


def test_run_stats_with_full_usage():
    usage = {
        "inputTokens": 1000,
        "outputTokens": 200,
        "totalTokens": 1200,
        "cacheReadInputTokens": 50,
        "cacheWriteInputTokens": 10,
    }
    summary = {"total_cycles": 4, "total_duration": 12.34567}
    assert build_run_stats(usage, summary, "eu.anthropic.claude-sonnet-5", results()) == {
        "model_id": "eu.anthropic.claude-sonnet-5",
        "input_tokens": 1000,
        "output_tokens": 200,
        "total_tokens": 1200,
        "cache_read_tokens": 50,
        "cache_write_tokens": 10,
        "cycles": 4,
        "agent_duration_s": 12.346,
        "tool_calls_by_name": {
            "list_life_events": 1,
            "plan_journey": 1,
            "get_service": 2,
            "check_eligibility": 1,
            "get_required_information": 1,
        },
    }


def test_run_stats_with_missing_keys():
    stats = build_run_stats({"inputTokens": 5}, None, None, [])
    assert stats["input_tokens"] == 5
    assert stats["output_tokens"] is None
    assert stats["cache_read_tokens"] is None
    assert stats["cycles"] is None
    assert stats["agent_duration_s"] is None
    assert stats["model_id"] is None
    assert stats["tool_calls_by_name"] == {}


def test_tool_counts_match_the_list():
    entries = results()
    counts = build_run_stats({}, {}, "m", entries)["tool_calls_by_name"]
    assert sum(counts.values()) == len(entries)
