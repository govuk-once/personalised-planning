import assert from "node:assert/strict";
import { test } from "node:test";

import { cloneSettings } from "../lib/settings/clone-settings.js";
import { checkSettingNames } from "../lib/settings/name-checks.js";
import { TEST_ACCOUNT, TEST_REPOSITORY } from "./synth.js";

function settingsFor(given: Record<string, string>) {
  const values: Record<string, string> = {
    repository: TEST_REPOSITORY,
    ...given,
  };
  const read = (key: string) => values[key];

  return cloneSettings(read, TEST_ACCOUNT);
}

test("a name AWS would reject, or one like another clone's, is refused", () => {
  const longest = "a".repeat(20);
  const tooLong = "a".repeat(21);
  const good = ["abc", "clone-primary", "a1-b2", "main", longest];
  const bad = ["", "ab", "Clone", "1clone", "clone--a", "clone-", tooLong];
  const odd = ["clone_a", "clöne", "clone-firewall", "abc-service-graph"];

  for (const name of good) {
    const settings = settingsFor({
      name,
    });
    const prefix = `pp-${name}`;

    assert.equal(settings.prefix, prefix);
  }

  for (const name of [...bad, ...odd]) {
    assert.throws(() => settingsFor({ name }), Error, name);
  }
});

test("a misspelt, empty or malformed setting is refused", () => {
  const malformed = {
    repository: [
      "https://gitlab.com/someone/repository",
      "https://github.com/someone",
      "https://github.com/someone/repository.git?x",
    ],
    branch: ["feature x", "fix;login"],
    conversationTurns: ["0", "05", "1.5", "-3", "five"],
    agentModel: ["anthropic.claude-sonnet-5", "eu.amazon.nova-pro-v1:0"],
  };

  for (const [key, values] of Object.entries(malformed)) {
    for (const value of values) {
      const given = {
        name: "clone-primary",
        [key]: value,
      };
      const setting = `${key}=${value}`;

      assert.throws(() => settingsFor(given), Error, setting);
    }
  }

  for (const misspelt of ["conversationturns", "conversation-turns"]) {
    assert.throws(() => checkSettingNames(["name", misspelt]), Error, misspelt);
  }

  assert.doesNotThrow(() => checkSettingNames(["name", "aws:cdk:enable"]));
  assert.doesNotThrow(() =>
    checkSettingNames(["@aws-cdk/core:checkSecretUsage"]),
  );
});
