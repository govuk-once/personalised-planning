import { NestedStack, type NestedStackProps } from "aws-cdk-lib";
import type * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type * as lambda from "aws-cdk-lib/aws-lambda";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { gatewayUrlOf, serviceGraphGateway } from "./gateway.js";
import { mcpFunction } from "./mcp-function.js";

type ServiceGraphProps = NestedStackProps & {
  settings: CloneSettings;
};

export class ServiceGraphStack extends NestedStack {
  readonly mcp: lambda.Function;
  readonly gateway: agentcore.Gateway;
  readonly gatewayUrl: string;

  constructor(scope: Construct, id: string, props: ServiceGraphProps) {
    super(scope, id, {
      description: `${props.settings.name}: service graph`,
    });

    this.mcp = mcpFunction(this, props.settings);
    this.gateway = serviceGraphGateway(this, props.settings, this.mcp);
    this.gatewayUrl = gatewayUrlOf(this.gateway);
  }
}
