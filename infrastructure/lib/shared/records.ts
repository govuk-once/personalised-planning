export function mapValues<From, To>(
  record: Record<string, From>,
  change: (value: From) => To,
): Record<string, To> {
  const entries = Object.entries(record);

  function changeEntry([key, value]: [string, From]): [string, To] {
    const changed = change(value);

    return [key, changed];
  }

  const changedEntries = entries.map(changeEntry);

  return Object.fromEntries(changedEntries);
}
