import * as wafv2 from "aws-cdk-lib/aws-wafv2";
import type { Construct } from "constructs";

import type { CloneSettings } from "../settings/clone-settings.js";
import { vpnAddressesName } from "../settings/website-names.js";

// Provided by the platform team.
export const VPN_ADDRESSES = [
  "217.196.229.80/32",
  "217.196.229.81/32",
  "51.149.8.0/25",
  "51.149.8.128/29",
  "159.254.101.75/32",
  "159.254.101.107/32",
  "164.137.3.89/32",
  "164.137.3.121/32",
];

export function vpnAddresses(
  scope: Construct,
  settings: CloneSettings
): wafv2.CfnIPSet {
  return new wafv2.CfnIPSet(scope, "VpnAddresses", {
    name: vpnAddressesName(settings.prefix),
    description: "VPN egress addresses",
    scope: "CLOUDFRONT",
    ipAddressVersion: "IPV4",
    addresses: VPN_ADDRESSES,
  });
}
