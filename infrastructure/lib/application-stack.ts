import { Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";

import { AgentsStack } from "./agents/agents-stack.js";
import { applicationOutputs } from "./application-outputs.js";
import { HostingStack, type Website } from "./hosting/hosting-stack.js";
import {
  passSiteParameters,
  siteParameters,
} from "./hosting/site-parameters.js";
import { JobsStack } from "./jobs/jobs-stack.js";
import { observeSessions } from "./observability/observe-sessions.js";
import { shareWithPreviews } from "./previews/shared-site.js";
import { ServiceGraphStack } from "./service-graph/service-graph-stack.js";
import type { CloneSettings } from "./settings/clone-settings.js";
import { traceDeliveryPolicy } from "./shared/trace-delivery-policy.js";

type ApplicationProps = StackProps & {
  settings: CloneSettings;
};

export class ApplicationStack extends Stack {
  readonly serviceGraph: ServiceGraphStack;
  readonly jobs: JobsStack;
  readonly website: Website;

  constructor(scope: Construct, id: string, props: ApplicationProps) {
    const { settings } = props;

    super(scope, id, props);

    const tracePolicy = traceDeliveryPolicy(this, settings);
    const given = siteParameters(this);

    const serviceGraph = new ServiceGraphStack(this, "ServiceGraph", {
      settings,
    });

    const agents = new AgentsStack(this, "Agents", {
      settings,
      gateway: serviceGraph.gateway,
      gatewayUrl: serviceGraph.gatewayUrl,
    });

    const jobs = new JobsStack(this, "Jobs", {
      settings,
      agents,
    });

    const hosting = new HostingStack(this, "Hosting", {
      settings,
      api: jobs.api,
    });

    passSiteParameters(given, hosting);
    serviceGraph.node.addDependency(tracePolicy);
    agents.node.addDependency(tracePolicy);

    this.serviceGraph = serviceGraph;
    this.jobs = jobs;
    this.website = hosting.website;

    const parts = {
      serviceGraph,
      agents,
      jobs,
      hosting,
    };

    const sessions = observeSessions(this, settings, {
      ...parts,
      website: hosting.website,
    });

    shareWithPreviews(this, settings, {
      website: hosting.website,
      apiName: jobs.api.functionName,
    });

    applicationOutputs(this, {
      ...parts,
      settings,
      sitePassword: given.sitePassword.valueAsString,
      sessions,
    });
  }
}
