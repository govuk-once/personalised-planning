import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { INFRASTRUCTURE_DIR } from "#lib/settings/paths.js";

import { serverTools } from "./server-tools.ts";

const FILE = join(
  INFRASTRUCTURE_DIR,
  "lib",
  "service-graph",
  "tool-schemas.json",
);

const tools = await serverTools();
const json = JSON.stringify(tools, null, 2);
const text = `${json}\n`;
const done = `Wrote ${tools.length} tools to ${FILE}`;

writeFileSync(FILE, text);

console.log(done);
