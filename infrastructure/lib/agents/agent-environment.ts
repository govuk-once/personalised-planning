import type { CloneSettings } from "../settings/clone-settings.js";

function shared(settings: CloneSettings, secretName: string) {
  return {
    ANTHROPIC_MODEL: settings.agentModel,
    CLAUDE_CODE_ENABLE_TELEMETRY: "1",
    CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: "1",
    OTEL_TRACES_EXPORTER: "otlp",
    OTEL_METRICS_EXPORTER: "otlp",
    OTEL_LOGS_EXPORTER: "otlp",
    AGENT_SETTINGS_SECRET: secretName,
  };
}

export function plannerEnvironment(
  settings: CloneSettings,
  secretName: string,
): Record<string, string> {
  return shared(settings, secretName);
}

export function conversationEnvironment(
  settings: CloneSettings,
  secretName: string,
): Record<string, string> {
  const environment = shared(settings, secretName);

  return {
    ...environment,
    CHAT_MAX_ASSISTANT_TURNS: settings.conversationTurns,
  };
}
