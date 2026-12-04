import type { OneType, ServerSchema } from "./schema-types.js";

function isNotNull(option: ServerSchema): boolean {
  return option.type !== "null";
}

function typesOtherThanNull(schema: ServerSchema): ServerSchema[] {
  const options = schema.anyOf ?? [schema];

  return options.filter(isNotNull);
}

function onlyType(schema: ServerSchema): OneType | undefined {
  const kept = typesOtherThanNull(schema);
  const [only] = kept;

  if (kept.length !== 1) {
    return undefined;
  }

  if (typeof only?.type !== "string") {
    return undefined;
  }

  return {
    ...only,
    type: only.type,
  };
}

export function withoutNull(schema: ServerSchema): OneType {
  const only = onlyType(schema);

  if (!only) {
    const text = JSON.stringify(schema);
    const problem = `A gateway can't offer a choice of types: ${text}`;

    throw new Error(problem);
  }

  return {
    ...only,
    description: schema.description ?? only.description,
  };
}
