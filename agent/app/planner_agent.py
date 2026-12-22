import os
import time

from botocore.config import Config as BotocoreConfig
from dotenv import load_dotenv
from mcp import StdioServerParameters, stdio_client
from mcp.client.streamable_http import streamable_http_client
from shared.invocation_log import session_label
from shared.log_utils import StructuredLogger
from shared.retry import BedrockRetryStrategy
from strands import Agent
from strands.hooks import (
    AfterInvocationEvent,
    AfterToolCallEvent,
    BeforeInvocationEvent,
    BeforeToolCallEvent,
    HookProvider,
    HookRegistry,
)
from strands.models import BedrockModel
from strands.tools.mcp import MCPClient
from strands.tools.structured_output.structured_output_tool import StructuredOutputTool
from strands.types.exceptions import StructuredOutputException
from structured_outputs import ResultPayload
from tool_results import build_run_stats, extract_tool_results

load_dotenv()

MODEL_ID = os.getenv("ANTHROPIC_MODEL", "eu.anthropic.claude-sonnet-5")
BEDROCK_REGION = os.getenv("BEDROCK_REGION", "eu-west-2")

MCP_MODE = os.getenv("MCP_MODE", "remote")

if MCP_MODE == "local":
    GRAPH_MCP_URL = os.getenv("GRAPH_SERVER_PATH")
else:
    GRAPH_MCP_URL = os.getenv("GRAPH_GATEWAY_URL")

DEFAULT_SYSTEM_PROMPT_PATH = "./system_prompt.md"


def load_system_prompt(path: str | None = None) -> str:
    """Read the system prompt from SYSTEM_PROMPT_PATH, so each experiment arm can use its own.

    Relative paths resolve from the working directory, as `./system_prompt.md` always has
    (agent/app locally, /app/app in the image). A missing or empty file stops startup.
    """
    path = path or os.getenv("SYSTEM_PROMPT_PATH") or DEFAULT_SYSTEM_PROMPT_PATH
    try:
        with open(path, encoding="utf-8") as f:
            prompt = f.read()
    except FileNotFoundError as e:
        raise RuntimeError(f"System prompt not found: {path} (SYSTEM_PROMPT_PATH)") from e
    if not prompt.strip():
        raise RuntimeError(f"System prompt is empty: {path} (SYSTEM_PROMPT_PATH)")
    return prompt


SYSTEM_PROMPT_PATH = os.getenv("SYSTEM_PROMPT_PATH") or DEFAULT_SYSTEM_PROMPT_PATH
SYSTEM_PROMPT = load_system_prompt(SYSTEM_PROMPT_PATH)


class PlannerObservabilityHooks(HookProvider):
    """
    Strands fires typed hook events instead of
    streaming raw message blocks, so tool-use / tool-result / timing logging
    becomes a handful of callbacks rather than an if/elif ladder.
    """

    def __init__(self, logger: StructuredLogger):
        self.logger = logger
        self._invocation_start: float | None = None
        self._last_tool_result_at: float | None = None
        self._tool_started: dict[str, float] = {}
        self._tool_ended: dict[str, float] = {}

    def durations_ms(self) -> dict[str, int]:
        """How long each tool call took, by toolUseId, for calls that started and ended."""
        return {
            tool_use_id: round((self._tool_ended[tool_use_id] - started) * 1000)
            for tool_use_id, started in self._tool_started.items()
            if tool_use_id in self._tool_ended
        }

    def register_hooks(self, registry: HookRegistry, **kwargs) -> None:
        registry.add_callback(BeforeInvocationEvent, self._on_invocation_start)
        registry.add_callback(AfterInvocationEvent, self._on_invocation_end)
        registry.add_callback(BeforeToolCallEvent, self._on_tool_start)
        registry.add_callback(AfterToolCallEvent, self._on_tool_end)

    def _on_invocation_start(self, event: BeforeInvocationEvent) -> None:
        self._invocation_start = time.perf_counter()
        self.logger.log("INFO", "Agent invocation started", step="invocation_start")

    def _on_invocation_end(self, event: AfterInvocationEvent) -> None:
        elapsed = (
            round(time.perf_counter() - self._invocation_start, 2)
            if self._invocation_start is not None
            else None
        )
        self.logger.log(
            "INFO", "Agent invocation complete", elapsed_s=elapsed, step="invocation_end"
        )

    def _on_tool_start(self, event: BeforeToolCallEvent) -> None:
        tool_use = event.tool_use
        self._tool_started[tool_use.get("toolUseId")] = time.perf_counter()
        self.logger.log(
            "INFO",
            f"TOOL USE: {tool_use.get('name')}",
            tool_use_id=tool_use.get("toolUseId"),
            tool_name=tool_use.get("name"),
            input=str(tool_use.get("input"))[:200],
            step="tool_use",
        )

    def _on_tool_end(self, event: AfterToolCallEvent) -> None:
        elapsed_since_last = (
            round(time.perf_counter() - self._last_tool_result_at, 2)
            if self._last_tool_result_at is not None
            else None
        )
        self._last_tool_result_at = time.perf_counter()
        self._tool_ended[event.tool_use.get("toolUseId")] = self._last_tool_result_at
        self.logger.log(
            "INFO",
            "Tool result received",
            tool_use_id=event.tool_use.get("toolUseId"),
            elapsed_since_last_tool_result_s=elapsed_since_last,
            step="tool_result",
        )


def _build_mcp_client_service_graph() -> MCPClient:
    """
    Stdio for local dev against the TS graph-server directly, streamable HTTP for the deployed AgentCore
    Gateway URL.
    """
    if GRAPH_MCP_URL and GRAPH_MCP_URL.startswith("http"):
        return MCPClient(lambda: streamable_http_client(GRAPH_MCP_URL))

    return MCPClient(
        lambda: stdio_client(
            StdioServerParameters(
                command="npx",
                args=["tsx", f"{GRAPH_MCP_URL}/src/graph-server.ts"],
                env=_local_graph_server_env(),
            )
        )
    )


# Settings the graph server reads to choose an experiment arm (mcp-servers/service-graph
# README). Deployed arms set them on the Lambda; locally they're passed through from here.
GRAPH_SERVER_SETTINGS = (
    "GRAPH_VARIANT",
    "GRAPH_BLOCK_STEP_BY_STEP",
    "WEB_ALLOWED_HOSTS",
    "WEB_CACHE_TABLE",
    "WEB_CACHE_RUN_ID",
)


def _local_graph_server_env() -> dict[str, str]:
    env = {"PATH": os.environ.get("PATH", "")}
    env.update({name: os.environ[name] for name in GRAPH_SERVER_SETTINGS if name in os.environ})
    return env


# The tool Strands generates from ResultPayload to return the plan. Its call isn't a tool
# result the plan draws on, so it's left out of tool_results.
STRUCTURED_OUTPUT_TOOL = StructuredOutputTool(ResultPayload).tool_name


def _evaluation_fields(agent: Agent, hooks: PlannerObservabilityHooks) -> dict:
    """tool_results and run_stats, for a caller that asked for them."""
    tool_results = extract_tool_results(
        getattr(agent, "messages", None) or [], exclude_tool=STRUCTURED_OUTPUT_TOOL
    )
    durations = hooks.durations_ms()
    for entry in tool_results:
        entry["duration_ms"] = durations.get(entry["tool_use_id"])

    metrics = getattr(agent, "event_loop_metrics", None)
    usage = getattr(metrics, "accumulated_usage", None) if metrics else None
    summary = metrics.get_summary() if metrics else None
    return {
        "tool_results": tool_results,
        "run_stats": build_run_stats(usage, summary, MODEL_ID, tool_results),
    }


class PlannerAgentRunner:
    """
    Runs the personalised planning agent using the UK government services
    graph MCP server to generate a personalised service journey plan.
    """

    def __init__(self, auth_token: str = None, logger: StructuredLogger | None = None):
        self.logger = logger
        self.auth_token = auth_token

        if logger:
            logger.log("INFO", f"Utilising Model: {MODEL_ID}")
            logger.log(
                "INFO", "System prompt loaded", system_prompt_path=SYSTEM_PROMPT_PATH, step="prompt"
            )
            logger.log(
                "INFO",
                f"Configuring MCP ({MCP_MODE})",
                mcp_target=GRAPH_MCP_URL,
                step="mcp_config",
            )

    async def run(
        self, prompt: str, date_today: str = "", include_tool_results: bool = False
    ) -> dict:
        """Generate a plan. With include_tool_results, the reply also has tool_results and
        run_stats (for evaluation), on every path that returns."""
        boto_config = BotocoreConfig(read_timeout=180)
        model = BedrockModel(
            model_id=MODEL_ID,
            region_name=BEDROCK_REGION,
            boto_client_config=boto_config,
            max_tokens=64000,
            additional_args=session_label(self.logger),
        )
        mcp_client = _build_mcp_client_service_graph()

        system_prompt = (
            f"{SYSTEM_PROMPT}\n\n### Known context\n{date_today}" if date_today else SYSTEM_PROMPT
        )

        hooks = PlannerObservabilityHooks(self.logger)
        # Managed integration — passing the MCPClient into tools=[] handles
        # connection lifecycle automatically, no `with mcp_client:` needed.
        agent = Agent(
            model=model,
            tools=[mcp_client],
            system_prompt=system_prompt,
            hooks=[hooks],
            retry_strategy=BedrockRetryStrategy(),
        )

        def reply(fields: dict) -> dict:
            return (
                {**fields, **_evaluation_fields(agent, hooks)} if include_tool_results else fields
            )

        self.logger.log("INFO", "Starting Planner Agent", model=MODEL_ID, prompt_length=len(prompt))

        try:
            # structured_output_model=ResultPayload asks Strands to generate a
            # tool directly from ResultPayload's schema and force the model to call it
            result = await agent.invoke_async(prompt, structured_output_model=ResultPayload)

            usage = result.metrics.accumulated_usage
            summary = result.metrics.get_summary()
            self.logger.log(
                "INFO",
                "Agent token usage",
                input_tokens=usage.get("inputTokens"),
                output_tokens=usage.get("outputTokens"),
                total_tokens=usage.get("totalTokens"),
                cache_read_tokens=usage.get("cacheReadInputTokens"),
                cache_write_tokens=usage.get("cacheWriteInputTokens"),
                total_cycles=summary.get("total_cycles"),
                total_duration=summary.get("total_duration"),
                tool_usage=summary.get("tool_usage"),
                step="token_usage",
            )

        except StructuredOutputException as e:
            self.logger.log(
                "WARNING",
                "Structured output validation failed after retries",
                error=str(e),
                step="structured_output_failed",
            )
            return reply({"plan": None, "agent_help": None})
        except Exception as e:
            self.logger.log(
                "ERROR",
                "Error during agent execution",
                error=str(e),
                error_type=type(e).__name__,
                step="agent_execution",
            )
            raise

        parsed: ResultPayload | None = getattr(result, "structured_output", None)

        if parsed is None:
            self.logger.log(
                "WARNING", "No structured output returned by agent", step="completion_check"
            )
            return reply({"plan": None, "agent_help": None})

        if parsed.plan is None:
            self.logger.log(
                "WARNING",
                "Agent completed without a plan",
                step="completion_check",
            )

        self.logger.log(
            "DEBUG",
            "Structured output received",
            raw_payload=parsed.model_dump(),
            step="structured_output_received",
        )

        # `completed` is intentionally not part of the generated Task schema (a freshly
        # generated plan is always incomplete). Set it here so the output shape the frontend
        # consumes is unchanged, without spending output tokens on it during generation.
        plan_dict = parsed.plan.model_dump() if parsed.plan else None
        if plan_dict:
            for step in plan_dict.get("steps", []):
                for task in step.get("tasks", []):
                    task["completed"] = False

        # `agent_help` is no longer generated — it is not consumed by any downstream caller.
        # Return None as a dummy to preserve the output dict shape without spending tokens.
        return reply({"plan": plan_dict, "agent_help": None})
