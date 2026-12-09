export type ShellValue = string | number | readonly string[];

function quoted(text: string): string {
  const escaped = text.replaceAll("'", String.raw`'\''`);

  return `'${escaped}'`;
}

function assignment([name, value]: [string, ShellValue]): string {
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value);
    const shown = quoted(text);

    return `${name}=${shown}`;
  }

  const items = value.map(quoted);
  const list = items.join(" ");

  return `${name}=(${list})`;
}

export function shellAssignments(values: Record<string, ShellValue>): string {
  const entries = Object.entries(values);
  const lines = entries.map(assignment);

  return lines.join("\n");
}
