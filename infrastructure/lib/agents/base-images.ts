import { readFileSync } from "node:fs";
import { join } from "node:path";

import { AGENT_DIR } from "../settings/paths.js";

export const DOCKERFILES = {
  planner: "Dockerfile",
  conversation: "Dockerfile.chat",
};

type From = {
  image: string;
  stage?: string;
};

function isWord(word: string): boolean {
  const isFlag = word.startsWith("--");

  return word !== "" && !isFlag;
}

function wordsOf(line: string): string[] {
  const spaced = line.trim().replaceAll("\t", " ");
  const words = spaced.split(" ");

  return words.filter(isWord);
}

function fromOf(line: string): From | undefined {
  const [instruction, image, as, stage] = wordsOf(line);
  const isFrom = instruction?.toUpperCase() === "FROM";
  const namesStage = as?.toUpperCase() === "AS";

  if (!isFrom || !image) {
    return undefined;
  }

  if (!namesStage) {
    return {
      image,
    };
  }

  return {
    image,
    stage,
  };
}

function isFromLine(from: From | undefined): from is From {
  return from !== undefined;
}

function stageOf(from: From): string | undefined {
  return from.stage;
}

function imageOf(from: From): string {
  return from.image;
}

function baseImagesOf(dockerfile: string): string[] {
  const lines = dockerfile.split("\n");
  const maybeFroms = lines.map(fromOf);
  const froms = maybeFroms.filter(isFromLine);

  function isImage(from: From): boolean {
    const index = froms.indexOf(from);
    const earlier = froms.slice(0, index);
    const stages = earlier.map(stageOf);

    return !stages.includes(from.image);
  }

  const images = froms.filter(isImage);

  return images.map(imageOf);
}

function readDockerfile(name: string): string {
  const path = join(AGENT_DIR, name);

  return readFileSync(path, "utf8");
}

export function agentBaseImages(): string[] {
  const dockerfiles = Object.values(DOCKERFILES);
  const contents = dockerfiles.map(readDockerfile);
  const images = contents.flatMap(baseImagesOf);
  const unique = new Set(images);

  return [...unique];
}
