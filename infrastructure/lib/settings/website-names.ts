import { dashed } from "./names.js";

export function websiteAppName(prefix: string): string {
  return prefix;
}

export function serviceRoleName(prefix: string): string {
  return dashed(prefix, "amplify-service");
}

export function firewallName(prefix: string): string {
  return dashed(prefix, "website");
}

export function vpnAddressesName(prefix: string): string {
  return dashed(prefix, "vpn");
}
