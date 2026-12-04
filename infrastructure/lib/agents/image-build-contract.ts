export type RequestType = "Create" | "Update" | "Delete";

export type ImageBuildProperties = {
  ProjectName: string;
  ImageTag: string;
  Repositories: string[];
};

export type ImageBuildData = {
  BuildId?: string;
  ImageTag: string;
};

export const IMAGE_TAG_ATTRIBUTE: keyof ImageBuildData = "ImageTag";

export const IMAGE_TAG_VARIABLE = "IMAGE_TAG";
