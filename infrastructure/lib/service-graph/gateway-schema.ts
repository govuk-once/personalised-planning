import { mapValues } from "../shared/records.js";
import { withoutNull } from "./one-type.js";
import type { GatewaySchema, ServerSchema } from "./schema-types.js";

function describe(schema: ServerSchema): string | undefined {
  if (!schema.enum) {
    return schema.description;
  }

  const values = schema.enum.join(", ");
  const choices = `One of: ${values}.`;

  if (!schema.description) {
    return choices;
  }

  return `${schema.description} ${choices}`;
}

function gatewayItems(schema: ServerSchema): GatewaySchema | undefined {
  if (!schema.items) {
    return undefined;
  }

  return gatewaySchema(schema.items);
}

function gatewayProperties(schema: ServerSchema) {
  if (!schema.properties) {
    return undefined;
  }

  return mapValues(schema.properties, gatewaySchema);
}

export function gatewaySchema(schema: ServerSchema): GatewaySchema {
  const plain = withoutNull(schema);
  const description = describe(plain);
  const items = gatewayItems(plain);
  const properties = gatewayProperties(plain);

  return {
    type: plain.type,
    description,
    items,
    properties,
    required: plain.required,
  };
}
