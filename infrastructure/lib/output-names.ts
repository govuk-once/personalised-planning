export const APPLICATION_OUTPUTS = [
  "WebsiteUrl",
  "AmplifyUrl",
  "SiteUser",
  "SitePassword",
  "AmplifyAppId",
  "WebsiteBranch",
  "WebsiteLogGroup",
  "RumAppMonitor",
  "RumLogGroup",
  "SourceMapsBucket",
  "VisitsAlarm",
  "ApiFunction",
  "WorkerFunction",
  "JobsTable",
  "PlannerRuntimeId",
  "PlannerRuntimeArn",
  "ConversationRuntimeId",
  "ConversationRuntimeArn",
  "GatewayId",
  "GatewayUrl",
  "SessionDashboard",
  "TraceMap",
  "SourceCommit",
] as const;

export const FIREWALL_OUTPUTS = ["FirewallArn", "FirewallLogGroup"] as const;

export type OutputName = (typeof APPLICATION_OUTPUTS)[number];

export type FirewallOutputName = (typeof FIREWALL_OUTPUTS)[number];
