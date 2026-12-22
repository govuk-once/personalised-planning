"""Make the planner importable as it is when run locally (README: `cd agent/app && PYTHONPATH=..`).

`agent/` gives `shared`, and `agent/app/` gives the planner's own modules. Tests that import
Strands need the agent's environment:

    cd agent && uv run pytest ../tests/agent

From the repo root (`uv run pytest tests/`) those tests are skipped; the rest still run.
"""

import os
import sys

from agent_env import AGENT_DIR, APP_DIR

for path in (AGENT_DIR, APP_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

# The planner reads its prompt at import, relative to the working directory by default.
os.environ.setdefault("SYSTEM_PROMPT_PATH", str(APP_DIR / "system_prompt.md"))
