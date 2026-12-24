"""Make the plan-generation scripts importable, as when run from their folder (README Part 4)."""

import sys

from plan_files import PLAN_GENERATION_DIR

if str(PLAN_GENERATION_DIR) not in sys.path:
    sys.path.insert(0, str(PLAN_GENERATION_DIR))
