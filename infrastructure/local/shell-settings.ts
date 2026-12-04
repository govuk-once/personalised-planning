import { DOCKERFILES } from "#lib/agents/base-images.js";
import { AGENT_DIR } from "#lib/settings/paths.js";
import { APP_REGION } from "#lib/settings/regions.js";

import { shellAssignments } from "../scripts/src/shell-values.ts";
import { MCP_PATH, PORTS } from "./ports.ts";
import { LOCAL_OUT, RUN_FILE } from "./run-files.ts";

function portVariable([part, port]: [string, number]): [string, number] {
  const name = `${part.toUpperCase()}_PORT`;

  return [name, port];
}

const entries = Object.entries(PORTS);
const ports = entries.map(portVariable);
const portValues = Object.fromEntries(ports);
const portNumbers = Object.values(PORTS);
const portList = portNumbers.map(String);

const settings = {
  APP_REGION,
  AGENT_DIR,
  PLANNER_DOCKERFILE: DOCKERFILES.planner,
  CONVERSATION_DOCKERFILE: DOCKERFILES.conversation,
  LOCAL_OUT,
  LOCAL_RUN_FILE: RUN_FILE,
  MCP_PATH,
  LOCAL_PORTS: portList,
  ...portValues,
};

const text = shellAssignments(settings);

console.log(text);
