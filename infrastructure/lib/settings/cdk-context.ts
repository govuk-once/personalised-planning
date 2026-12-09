import { readFileSync } from "node:fs";

export function cdkJsonContext(): Record<string, unknown> {
  const url = new URL("../../cdk.json", import.meta.url);
  const text = readFileSync(url, "utf8");
  const cdkJson = JSON.parse(text) as {
    context: Record<string, unknown>;
  };

  return cdkJson.context;
}
