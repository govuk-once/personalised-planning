import { RemovalPolicy, Stack } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { sourceMapsBucketName } from "../settings/resource-names.js";

function rumMayRead(
  bucket: s3.Bucket,
  monitorArn: string,
): iam.PolicyStatement {
  const account = Stack.of(bucket).account;
  const rum = new iam.ServicePrincipal("rum.amazonaws.com");
  const objects = bucket.arnForObjects("*");

  return new iam.PolicyStatement({
    principals: [rum],
    actions: ["s3:GetObject", "s3:ListBucket"],
    resources: [bucket.bucketArn, objects],
    conditions: {
      StringEquals: {
        "aws:SourceAccount": account,
        "aws:SourceArn": monitorArn,
      },
    },
  });
}

export function sourceMapsBucket(
  scope: Construct,
  settings: CloneSettings,
  monitorArn: string,
): s3.Bucket {
  const account = Stack.of(scope).account;
  const bucketName = sourceMapsBucketName(settings.prefix, account);

  const bucket = new s3.Bucket(scope, "SourceMaps", {
    bucketName,
    blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    encryption: s3.BucketEncryption.S3_MANAGED,
    enforceSSL: true,
    removalPolicy: RemovalPolicy.DESTROY,
    autoDeleteObjects: true,
  });

  const statement = rumMayRead(bucket, monitorArn);

  bucket.addToResourcePolicy(statement);

  return bucket;
}
