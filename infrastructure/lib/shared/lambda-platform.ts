import * as lambda from "aws-cdk-lib/aws-lambda";

import { DOCKER_LIBRARY } from "../settings/registries.js";

export const NODE_RUNTIME = lambda.Runtime.NODEJS_26_X;

export const ESBUILD_TARGET = "node26";

export const NODE_IMAGE = `${DOCKER_LIBRARY}/node:26`;

export const ARCHITECTURE = lambda.Architecture.ARM_64;
