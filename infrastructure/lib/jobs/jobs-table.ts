import { RemovalPolicy } from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import type { Construct } from "constructs";

import { PARTITION_KEY, SORT_KEY, TTL_ATTRIBUTE } from "#backend/table.js";

import type { CloneSettings } from "../settings/clone-settings.js";
import { jobsTableName } from "../settings/resource-names.js";

export function jobsTable(
  scope: Construct,
  settings: CloneSettings,
): dynamodb.Table {
  return new dynamodb.Table(scope, "Jobs", {
    tableName: jobsTableName(settings.prefix),
    partitionKey: {
      name: PARTITION_KEY,
      type: dynamodb.AttributeType.STRING,
    },
    sortKey: {
      name: SORT_KEY,
      type: dynamodb.AttributeType.STRING,
    },
    billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
    timeToLiveAttribute: TTL_ATTRIBUTE,
    encryption: dynamodb.TableEncryption.DEFAULT,
    pointInTimeRecoverySpecification: {
      pointInTimeRecoveryEnabled: false,
    },
    deletionProtection: false,
    removalPolicy: RemovalPolicy.DESTROY,
  });
}
