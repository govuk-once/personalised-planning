import { join } from "node:path";

import { AssetHashType, DockerImage } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { buildSync, type Format } from "esbuild";

import { SERVICE_GRAPH_DIR, SERVICE_GRAPH_SERVER } from "../settings/paths.js";
import { ESBUILD_TARGET, NODE_IMAGE } from "../shared/lambda-platform.js";

type Bundle = {
  entry: string;
  output: string;
  format: Format;
};

const BUNDLES: Bundle[] = [
  {
    entry: "src/lambda-handler.ts",
    output: "dist/lambda-handler.js",
    format: "cjs",
  },
  {
    entry: SERVICE_GRAPH_SERVER,
    output: "dist/graph-server.mjs",
    format: "esm",
  },
];

function bundleOne(outputDir: string, bundle: Bundle): void {
  const outfile = join(outputDir, bundle.output);

  buildSync({
    absWorkingDir: SERVICE_GRAPH_DIR,
    entryPoints: [bundle.entry],
    outfile,
    bundle: true,
    platform: "node",
    target: ESBUILD_TARGET,
    format: bundle.format,
    logLevel: "warning",
  });
}

function bundleInto(outputDir: string): boolean {
  for (const bundle of BUNDLES) {
    bundleOne(outputDir, bundle);
  }

  return true;
}

export function mcpBundle(): lambda.Code {
  const image = DockerImage.fromRegistry(NODE_IMAGE);

  return lambda.Code.fromAsset(SERVICE_GRAPH_DIR, {
    assetHashType: AssetHashType.OUTPUT,
    bundling: {
      image,
      local: {
        tryBundle: bundleInto,
      },
    },
  });
}
