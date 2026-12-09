import { settingNames } from "./defaults.js";
import { FIREWALL_SUFFIX, SERVICE_GRAPH } from "./resource-names.js";
import { isCloneName, isSettingName } from "./setting-shapes.js";

function refuseName(name: string, reason: string): never {
  const problem = `"${name}" can't be a clone name: ${reason}`;

  throw new Error(problem);
}

export function isReserved(name: string): boolean {
  const firewallLike = name.endsWith(FIREWALL_SUFFIX);
  const serviceGraphLike = name.includes(SERVICE_GRAPH);

  return firewallLike || serviceGraphLike;
}

export function checkedName(name: string | undefined): string {
  if (!name) {
    throw new Error("Name the clone: add -c name=<name>, e.g. clone-primary");
  }

  if (!isCloneName(name)) {
    refuseName(
      name,
      "use 3 to 20 lowercase letters, digits and single hyphens, " +
        "starting with a letter"
    );
  }

  if (isReserved(name)) {
    const endings = `end in ${FIREWALL_SUFFIX} or contain ${SERVICE_GRAPH}`;
    const reason = `other clones' resources ${endings}`;

    refuseName(name, reason);
  }

  return name;
}

export function checkedAddress(name: string, address: string): string {
  const longer = `${name}-`;
  const isOwn = address === name || address.startsWith(longer);

  if (!isCloneName(address) || !isOwn) {
    const problem = `"${address}" can't be ${name}'s address: use ${name}, or ${longer} and more`;

    throw new Error(problem);
  }

  return address;
}

export function checkSettingNames(given: string[]): void {
  const settings = settingNames();
  const known = ["name", ...settings];

  function isUnknown(key: string): boolean {
    return !known.includes(key);
  }

  const asSettings = given.filter(isSettingName);
  const unknown = asSettings.filter(isUnknown);

  if (unknown.length > 0) {
    const named = unknown.join(", ");
    const all = known.join(", ");
    const problem = `Not a setting: ${named}. The settings are ${all}`;

    throw new Error(problem);
  }
}
