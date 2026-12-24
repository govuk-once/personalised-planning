"""Load the tool results `metrics.harness generate` stored for a generation.

Faithfulness, recall by source and similar metrics read tool results through
this loader only, so the storage layout can change in one place.
"""

import json
import pathlib


class ToolResultsError(OSError):
    """A generation records a tool-result file that is missing or unreadable."""


def load_tool_results(plans_path, generation: dict) -> dict | None:
    """The tool results and run stats for one generation in a plans file.

    Args:
        plans_path: The plans file the generation comes from. Its
            `tool_results_file` is relative to this file.
        generation: The generation's entry from the plans file
            (`doc["plans"][profile_id][n]`).

    Returns:
        ``{"tool_results": [...], "run_stats": {...}}``, or None if the
        generation has no tool results recorded (written before they were
        added, or by a runtime that didn't return them).

    Raises:
        ToolResultsError: If the recorded file is missing or isn't valid JSON;
            the message names the path.
    """
    relative = generation.get("tool_results_file")
    if not relative:
        return None
    path = pathlib.Path(plans_path).resolve().parent / relative
    try:
        data = json.loads(path.read_text())
    except FileNotFoundError as exc:
        raise ToolResultsError(f"tool-result file is missing: {path}") from exc
    except (OSError, ValueError) as exc:
        raise ToolResultsError(f"cannot read tool-result file {path}: {exc}") from exc
    if not isinstance(data, dict) or not isinstance(data.get("tool_results"), list):
        raise ToolResultsError(f"not a tool-result file: {path}")
    return {"tool_results": data["tool_results"], "run_stats": data.get("run_stats")}
