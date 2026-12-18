export type ServerSchema = {
  type?: string | string[];
  description?: string;
  enum?: string[];
  anyOf?: ServerSchema[];
  items?: ServerSchema;
  properties?: Record<string, ServerSchema>;
  required?: string[];
};

export type GatewaySchema = {
  type: string;
  description?: string;
  items?: GatewaySchema;
  properties?: Record<string, GatewaySchema>;
  required?: string[];
};

export type OneType = ServerSchema & {
  type: string;
};
