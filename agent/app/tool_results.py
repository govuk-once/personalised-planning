"""What the planner's tools returned, as the model received it, for evaluation.

Only built when the caller asks (`include_tool_results: true` in the payload). The content
comes from the agent's message history, so it's what the model saw; the planner's hooks add
how long each call took. Nothing is truncated or parsed: faithfulness scoring works on the
full text.

No import-time side effects, and no Strands import, so tests can load it anywhere.
"""

import json
from collections import Counter
from typing import Any


def _blocks(messages: list) -> list[dict]:
    """Every content block of every message, in order."""
    blocks = []
    for message in messages:
        content = message.get("content", []) if isinstance(message, dict) else []
        blocks.extend(block for block in content if isinstance(block, dict))
    return blocks


def _result_text(content: list) -> str:
    """One string from a tool result's content items: text joined with newlines, JSON
    serialised, and a placeholder for anything else (images, documents)."""
    parts = []
    for item in content or []:
        if not isinstance(item, dict):
            continue
        if "text" in item:
            parts.append(item["text"])
        elif "json" in item:
            parts.append(json.dumps(item["json"], ensure_ascii=False))
        else:
            kind = next(iter(item), "unknown")
            parts.append(f"[{kind} omitted]")
    return "\n".join(parts)


def extract_tool_results(messages: list, exclude_tool: str | None = None) -> list[dict[str, Any]]:
    """One entry per tool call, in call order, pairing each `toolUse` with its `toolResult`
    by `toolUseId`. Calls to `exclude_tool` (the structured-output tool) are left out.

    A call with no result still gets an entry, with `status` and `result` as None.
    `duration_ms` is None here; the runner fills it in from the hooks.
    """
    blocks = _blocks(messages)
    results = {
        block["toolResult"].get("toolUseId"): block["toolResult"]
        for block in blocks
        if "toolResult" in block
    }

    entries = []
    for block in blocks:
        if "toolUse" not in block:
            continue
        tool_use = block["toolUse"]
        if exclude_tool is not None and tool_use.get("name") == exclude_tool:
            continue

        tool_use_id = tool_use.get("toolUseId")
        tool_result = results.get(tool_use_id)
        text = _result_text(tool_result.get("content", [])) if tool_result else None
        entries.append(
            {
                "index": len(entries),
                "tool_use_id": tool_use_id,
                "tool_name": tool_use.get("name"),
                "input": tool_use.get("input"),
                "status": tool_result.get("status") if tool_result else None,
                "result": text,
                "result_chars": len(text) if text is not None else 0,
                "duration_ms": None,
            }
        )
    return entries


def build_run_stats(
    usage: dict | None,
    summary: dict | None,
    model_id: str | None,
    tool_results: list[dict],
) -> dict[str, Any]:
    """Token use, cycles and duration from Strands' metrics, with the tool calls per tool
    counted from `tool_results`. Anything Strands didn't report is None."""
    usage = usage or {}
    summary = summary or {}
    duration = summary.get("total_duration")
    return {
        "model_id": model_id,
        "input_tokens": usage.get("inputTokens"),
        "output_tokens": usage.get("outputTokens"),
        "total_tokens": usage.get("totalTokens"),
        "cache_read_tokens": usage.get("cacheReadInputTokens"),
        "cache_write_tokens": usage.get("cacheWriteInputTokens"),
        "cycles": summary.get("total_cycles"),
        "agent_duration_s": round(duration, 3) if isinstance(duration, int | float) else None,
        "tool_calls_by_name": dict(Counter(entry["tool_name"] for entry in tool_results)),
    }
