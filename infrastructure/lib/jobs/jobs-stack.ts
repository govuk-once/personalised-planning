import { NestedStack, type NestedStackProps } from "aws-cdk-lib";
import type * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import type { NodejsFunction } from "aws-cdk-lib/aws-lambda-nodejs";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { apiFunction } from "./api-function.js";
import { jobsTable } from "./jobs-table.js";
import { type Agents, workerFunction } from "./worker-function.js";

type JobsProps = NestedStackProps & {
  settings: CloneSettings;
  agents: Agents;
};

export class JobsStack extends NestedStack {
  readonly table: dynamodb.Table;
  readonly api: NodejsFunction;
  readonly worker: NodejsFunction;

  constructor(scope: Construct, id: string, props: JobsProps) {
    const { settings, agents } = props;

    super(scope, id, {
      description: `${settings.name}: jobs`,
    });

    this.table = jobsTable(this, settings);
    this.worker = workerFunction(this, settings, this.table, agents);
    this.api = apiFunction(this, settings, this.table, this.worker);
  }
}
