import assert from "node:assert/strict";
import { test } from "node:test";

import { REDIRECT_RULE } from "../lib/firewall/default-domain-redirect.js";
import { VPN_RULE } from "../lib/firewall/web-acl-rules.js";
import { synthClone, theOne } from "./synth.js";

const primary = synthClone("clone-primary");
const address = "clone-primary.development.pp.once.service.gov.uk";

type Rule = {
  Name: string;
  Priority: number;
  Action?: unknown;
};

type Subdomain = {
  Prefix: string;
};

function prefixOf(subdomain: Subdomain): string {
  return subdomain.Prefix;
}

function isRedirect(rule: Rule): boolean {
  return rule.Name === REDIRECT_RULE;
}

function isVpnRule(rule: Rule): boolean {
  return rule.Name === VPN_RULE;
}

test("the website has its own address, which RUM accepts", () => {
  const domain = theOne(primary, "AWS::Amplify::Domain");
  const subdomains = domain.Properties?.SubDomainSettings as Subdomain[];
  const prefixes = subdomains.map(prefixOf);
  const monitor = theOne(primary, "AWS::RUM::AppMonitor");

  assert.equal(domain.Properties?.DomainName, address);
  assert.deepEqual(prefixes, [""]);
  assert.deepEqual(monitor.Properties?.DomainList, [address]);
});

test("the firewall sends the VPNs from amplifyapp.com to that address", () => {
  const firewall = theOne(primary, "AWS::WAFv2::WebACL");
  const rules = firewall.Properties?.Rules as Rule[];
  const redirect = rules.find(isRedirect);
  const vpns = rules.find(isVpnRule);
  const action = JSON.stringify(redirect?.Action);
  const found = action.includes('"ResponseCode":302');
  const location = `"Value":"https://${address}/"`;
  const toAddress = action.includes(location);
  const first = (redirect?.Priority ?? 9) < (vpns?.Priority ?? 0);

  assert.ok(found);
  assert.ok(toAddress);
  assert.ok(first);
});
