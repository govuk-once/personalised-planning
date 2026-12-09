import { readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

import { MCP_PATH, PORTS } from "./ports.js";
import { answer, reportFailure } from "./gateway-server.js";
import { RUN_FILE } from "./run-files.js";
import { loadServiceGraph } from "./service-graph-lambda.js";

const text = readFileSync(RUN_FILE, "utf8");
const run = JSON.parse(text) as {
  serviceGraph: string;
};
const lambda = await loadServiceGraph(run.serviceGraph);

function onRequest(request: IncomingMessage, response: ServerResponse): void {
  const answering = answer(lambda, request, response);

  function onFailure(error: unknown): void {
    reportFailure(error);
    response.destroy();
  }

  answering.catch(onFailure);
}

const http = createServer(onRequest);

function listening(): void {
  const address = `http://localhost:${PORTS.gateway}${MCP_PATH}`;
  const message = `Gateway stand-in on ${address}`;

  console.log(message);
}

http.listen(PORTS.gateway, "127.0.0.1", listening);
