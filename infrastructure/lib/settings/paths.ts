import { fileURLToPath } from "node:url";

const REPOSITORY_ROOT = new URL("../../../", import.meta.url);

function inRepository(path: string): string {
  const url = new URL(path, REPOSITORY_ROOT);

  return fileURLToPath(url);
}

export const REPOSITORY_DIR = inRepository(".");
export const AGENT_DIR = inRepository("agent");
export const BACKEND_DIR = inRepository("backend");
export const SERVICE_GRAPH_DIR = inRepository("mcp-servers/service-graph");
export const INFRASTRUCTURE_DIR = inRepository("infrastructure");
export const FRONTEND_DIR = inRepository("frontend");
export const WEBSITE_BUILD_DIR = inRepository("infrastructure/website-build");
export const IMAGE_BUILD_DIR = inRepository("infrastructure/image-build");

export const SERVICE_GRAPH_SERVER = "src/graph-server.ts";
