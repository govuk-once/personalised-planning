import * as cloudwatch from "aws-cdk-lib/aws-cloudwatch";

import * as queries from "./session-queries.js";

import type { SessionLogs } from "./session-logs.js";

const FULL_WIDTH = 24;

type Table = {
  title: string;
  logGroups: string[];
  query: string[];
  height: number;
};

function table(props: Table): cloudwatch.LogQueryWidget {
  return new cloudwatch.LogQueryWidget({
    title: props.title,
    logGroupNames: props.logGroups,
    queryLines: props.query,
    width: FULL_WIDTH,
    height: props.height,
  });
}

export function sessionTables(
  logs: SessionLogs,
  account: string,
): cloudwatch.IWidget[][] {
  const jobLogs = [logs.api, logs.worker];
  const turnLogs = [logs.website, ...jobLogs];
  const agentLogs = [logs.conversation, logs.planner];
  const everyPart = [...turnLogs, ...agentLogs, logs.serviceGraph];

  const turns = table({
    title: "Turns",
    logGroups: turnLogs,
    query: queries.turnsQuery(),
    height: 10,
  });

  const browser = table({
    title: "Browser",
    logGroups: [logs.browser],
    query: queries.browserQuery(),
    height: 8,
  });

  const dynamoDb = table({
    title: "DynamoDB",
    logGroups: jobLogs,
    query: queries.dynamoDbQuery(),
    height: 8,
  });

  const errors = table({
    title: "Errors",
    logGroups: everyPart,
    query: queries.problemsQuery(account),
    height: 4,
  });

  const agentSteps = table({
    title: "Agent timing",
    logGroups: [logs.spans, ...agentLogs],
    query: queries.agentStepsQuery(),
    height: 6,
  });

  const claudeCalls = table({
    title: "Claude calls",
    logGroups: [logs.claudeCalls],
    query: queries.claudeCallsQuery(),
    height: 8,
  });

  return [
    [turns],
    [browser],
    [dynamoDb],
    [errors],
    [agentSteps],
    [claudeCalls],
  ];
}
