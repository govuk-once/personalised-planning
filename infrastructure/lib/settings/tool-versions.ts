import { readFileSync } from "node:fs";

type Manifest = {
  devDependencies: {
    pnpm: string;
  };
};

const url = new URL("../../package.json", import.meta.url);
const text = readFileSync(url, "utf8");
const manifest = JSON.parse(text) as Manifest;

export const PNPM_VERSION = manifest.devDependencies.pnpm;
