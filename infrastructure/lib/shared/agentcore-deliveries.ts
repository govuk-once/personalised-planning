import * as logs from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

type Source = {
  scope: Construct;
  name: string;
  resourceArn: string;
};

function deliverySource(
  source: Source,
  logType: string,
): logs.CfnDeliverySource {
  const id = `${logType}Source`;
  const kind = logType.toLowerCase();

  return new logs.CfnDeliverySource(source.scope, id, {
    name: `${source.name}-${kind}`,
    logType,
    resourceArn: source.resourceArn,
  });
}

function connect(
  source: Source,
  from: logs.CfnDeliverySource,
  to: logs.CfnDeliveryDestination,
): logs.CfnDelivery {
  const id = `${from.logType}Delivery`;

  return new logs.CfnDelivery(source.scope, id, {
    deliverySourceName: from.ref,
    deliveryDestinationArn: to.attrArn,
  });
}

export function deliverTraces(source: Source): logs.CfnDelivery {
  const from = deliverySource(source, "TRACES");

  const to = new logs.CfnDeliveryDestination(
    source.scope,
    "TracesDestination",
    {
      name: `${source.name}-traces`,
      deliveryDestinationType: "XRAY",
    },
  );

  return connect(source, from, to);
}

export function deliverLogs(
  source: Source,
  logType: string,
  logGroup: logs.ILogGroup,
): logs.CfnDelivery {
  const from = deliverySource(source, logType);
  const id = `${logType}Destination`;
  const kind = logType.toLowerCase();

  const to = new logs.CfnDeliveryDestination(source.scope, id, {
    name: `${source.name}-${kind}`,
    deliveryDestinationType: "CWL",
    destinationResourceArn: logGroup.logGroupArn,
  });

  return connect(source, from, to);
}
