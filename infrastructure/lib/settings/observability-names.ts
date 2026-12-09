import { dashed } from "./names.js";

export function traceGroupName(prefix: string): string {
  return prefix;
}

export function sessionDashboardName(prefix: string): string {
  return dashed(prefix, "sessions");
}
