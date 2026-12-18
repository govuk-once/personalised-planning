import { NestedStack, type NestedStackProps } from "aws-cdk-lib";
import type * as agentcore from "aws-cdk-lib/aws-bedrockagentcore";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import {
  conversationEnvironment,
  plannerEnvironment,
} from "./agent-environment.js";
import { grantAgent } from "./agent-permissions.js";
import { agentRuntime } from "./agent-runtime.js";
import { agentSettings } from "./agent-settings.js";
import { agentSource, imageBuildScripts } from "./agent-source.js";
import { imageBuild } from "./image-build.js";
import { IMAGE_TAG_ATTRIBUTE } from "./image-build-contract.js";
import { imageBuildProject } from "./image-build-project.js";
import { imageRecipe, imageTagOf } from "./image-recipe.js";
import { imageRepositories } from "./image-repositories.js";

type AgentsProps = NestedStackProps & {
  settings: CloneSettings;
  gateway: agentcore.Gateway;
  gatewayUrl: string;
};

export class AgentsStack extends NestedStack {
  readonly planner: agentcore.Runtime;
  readonly conversation: agentcore.Runtime;

  constructor(scope: Construct, id: string, props: AgentsProps) {
    const { settings, gateway, gatewayUrl } = props;

    super(scope, id, {
      description: `${settings.name}: agents`,
    });

    const source = agentSource(this);
    const scripts = imageBuildScripts(this);
    const recipe = imageRecipe();
    const sources = {
      agentsHash: source.assetHash,
      scriptsHash: scripts.assetHash,
    };
    const tag = imageTagOf(sources, recipe);
    const repositories = imageRepositories(this, settings);
    const project = imageBuildProject(this, {
      settings,
      source,
      scripts,
      repositories,
      recipe,
    });
    const images = imageBuild(this, {
      settings,
      project,
      repositories,
      imageTag: tag,
    });
    const imageTag = images.getAttString(IMAGE_TAG_ATTRIBUTE);
    const secret = agentSettings(this, settings, gatewayUrl);

    this.planner = agentRuntime(this, {
      settings,
      agent: "planner",
      description: "Writes the plan",
      repository: repositories.planner,
      imageTag,
      environment: plannerEnvironment(settings, secret.secretName),
    });

    this.conversation = agentRuntime(this, {
      settings,
      agent: "conversation",
      description: "Asks the questions",
      repository: repositories.conversation,
      imageTag,
      environment: conversationEnvironment(settings, secret.secretName),
    });

    const access = {
      model: settings.agentModel,
      secret,
      gateway,
    };

    grantAgent(this.planner, access);
    grantAgent(this.conversation, access);
  }
}
