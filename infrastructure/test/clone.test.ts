import assert from "node:assert/strict";
import { test } from "node:test";

import { VPN_ADDRESSES } from "../lib/firewall/vpn-addresses.js";
import { TARGET_NAME } from "../lib/service-graph/gateway.js";
import { DEFAULTS } from "../lib/settings/defaults.js";
import { LOG_RETENTION_DAYS } from "../lib/settings/retention.js";
import {
  groupNameOf,
  hasColon,
  isUnlogged,
  physicalNames,
  startsJob,
} from "./resource-facts.js";
import { resourcesOf, synthClone, theOne } from "./synth.js";

const primary = synthClone("clone-primary");
const secondary = synthClone("clone-secondary");

test("every Lambda logs to a group kept a year and deleted with the clone", () => {
  const groups = resourcesOf(primary, "AWS::Logs::LogGroup");
  const functions = resourcesOf(primary, "AWS::Lambda::Function");
  const unlogged = functions.filter(isUnlogged);
  const names = groups.map(groupNameOf);
  const refused = names.filter(hasColon);

  assert.ok(groups.length > 15);
  assert.deepEqual(unlogged, []);
  assert.deepEqual(refused, []);

  for (const group of groups) {
    assert.equal(group.Properties?.RetentionInDays, LOG_RETENTION_DAYS);
    assert.equal(group.DeletionPolicy, "Delete");
  }
});

test("the website is behind a password and the VPN-only firewall; no Lambda is public", () => {
  const urls = resourcesOf(primary, "AWS::Lambda::Url");
  const apis = resourcesOf(primary, "AWS::ApiGateway::RestApi");
  const gateway = theOne(primary, "AWS::BedrockAgentCore::Gateway");
  const app = theOne(primary, "AWS::Amplify::App");
  const auth = app.Properties?.BasicAuthConfig as Record<string, unknown>;
  const firewall = theOne(primary, "AWS::WAFv2::WebACL");
  const vpns = theOne(primary, "AWS::WAFv2::IPSet");
  const rules = JSON.stringify(firewall.Properties?.Rules);
  const allowsVpns = rules.includes(
    '"IPSetReferenceStatement":{"Arn":{"Fn::GetAtt":["VpnAddresses","Arn"]}}',
  );
  const allowsCountries = rules.includes("GeoMatchStatement");
  const calls = resourcesOf(primary, "Custom::AWS");
  const build = calls.find(startsJob);

  assert.deepEqual(urls, []);
  assert.deepEqual(apis, []);
  assert.equal(gateway.Properties?.AuthorizerType, "AWS_IAM");
  assert.equal(auth.EnableBasicAuth, true);
  assert.deepEqual(firewall.Properties?.DefaultAction, {
    Block: {},
  });
  assert.deepEqual(vpns.Properties?.Addresses, VPN_ADDRESSES);
  assert.ok(allowsVpns);
  assert.ok(!allowsCountries);
  assert.ok(build?.DependsOn?.includes("FirewallOnWebsite"));
});

test("two clones share no resource name", () => {
  const sharedOnPurpose = [DEFAULTS.branch, TARGET_NAME];
  const primaryResources = resourcesOf(primary);
  const secondaryResources = resourcesOf(secondary);
  const first = primaryResources.flatMap(physicalNames);
  const second = secondaryResources.flatMap(physicalNames);

  function isShared(name: string): boolean {
    return second.includes(name);
  }

  function isUnexpected(name: string): boolean {
    return !sharedOnPurpose.includes(name);
  }

  const shared = first.filter(isShared);
  const unexpected = shared.filter(isUnexpected);

  assert.ok(first.length > 30);
  assert.deepEqual(unexpected, []);
});
