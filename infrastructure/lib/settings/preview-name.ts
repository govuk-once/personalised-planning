import { createHash } from "node:crypto";

import { checkedName } from "./name-checks.js";
import { MAIN_SITE, PREVIEWS_SITE } from "./names.js";
import { isBranchName, isCloneName } from "./setting-shapes.js";

export const HAND_MADE_PREFIX = "clone";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const KEPT = `${LETTERS}0123456789`;
const LONGEST = 20;
const HASH_LENGTH = 6;

function refuse(branch: string, reason: string): never {
  const problem = `Branch "${branch}" can't have a preview: ${reason}`;

  throw new Error(problem);
}

function keptOrHyphen(character: string): string {
  if (KEPT.includes(character)) {
    return character;
  }

  return "-";
}

function isWord(word: string): boolean {
  return word !== "";
}

function isLetter(character: string): boolean {
  return LETTERS.includes(character);
}

function plainWords(branch: string): string {
  const lower = branch.toLowerCase();
  const characters = [...lower].map(keptOrHyphen);
  const hyphenated = characters.join("");
  const words = hyphenated.split("-").filter(isWord);
  const plain = words.join("-");
  const first = [...plain].findIndex(isLetter);

  if (first === -1) {
    return "branch";
  }

  return plain.slice(first);
}

function withoutLastHyphen(text: string): string {
  if (text.endsWith("-")) {
    return text.slice(0, -1);
  }

  return text;
}

function shortened(branch: string): string {
  const room = LONGEST - HASH_LENGTH - 1;
  const words = plainWords(branch);
  const start = words.slice(0, room);
  const kept = withoutLastHyphen(start);
  const digest = createHash("sha256").update(branch).digest("hex");
  const hash = digest.slice(0, HASH_LENGTH);

  return `${kept}-${hash}`;
}

function nameFor(branch: string): string {
  if (isCloneName(branch)) {
    return branch;
  }

  return shortened(branch);
}

export function previewName(branch: string): string {
  if (!isBranchName(branch)) {
    refuse(branch, "use letters, digits, . _ - and / only");
  }

  const name = nameFor(branch);

  if (name === MAIN_SITE || name === PREVIEWS_SITE) {
    const reason = `${name} is a long-lived copy`;

    refuse(branch, reason);
  }

  if (name.startsWith(HAND_MADE_PREFIX)) {
    const reason = `names starting "${HAND_MADE_PREFIX}" are for clones made by hand`;

    refuse(branch, reason);
  }

  return checkedName(name);
}
