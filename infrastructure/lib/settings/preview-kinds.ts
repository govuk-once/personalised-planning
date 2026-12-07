import { MAIN_SITE, PREVIEWS_SITE } from "./names.js";
import { HAND_MADE_PREFIX } from "./preview-name.js";

export const PREVIEW_KINDS = ["frontend", "everything"] as const;

export type PreviewKind = (typeof PREVIEW_KINDS)[number];

export type Preview = PreviewKind | "";

function isKind(value: string): value is PreviewKind {
  const kinds: readonly string[] = PREVIEW_KINDS;

  return kinds.includes(value);
}

function isLongLived(name: string): boolean {
  const named = name === MAIN_SITE || name === PREVIEWS_SITE;

  return named || name.startsWith(HAND_MADE_PREFIX);
}

export function checkedPreview(
  name: string,
  value: string | undefined,
): Preview {
  if (value === undefined) {
    return "";
  }

  if (!isKind(value)) {
    const kinds = PREVIEW_KINDS.join(" or ");
    const problem = `preview is ${kinds}, not "${value}"`;

    throw new Error(problem);
  }

  if (isLongLived(name)) {
    const problem = `${name} is a long-lived copy, not a preview`;

    throw new Error(problem);
  }

  return value;
}
