import {
  DescribeImagesCommand,
  ECRClient,
  ImageNotFoundException,
} from "@aws-sdk/client-ecr";

const ecr = new ECRClient({});

async function hasImage(repositoryName: string, imageTag: string) {
  const command = new DescribeImagesCommand({
    repositoryName,
    imageIds: [
      {
        imageTag,
      },
    ],
  });

  try {
    await ecr.send(command);

    return true;
  } catch (error) {
    if (error instanceof ImageNotFoundException) {
      return false;
    }

    throw error;
  }
}

export async function isBuilt(repositories: string[], imageTag: string) {
  function lookUp(repositoryName: string) {
    return hasImage(repositoryName, imageTag);
  }

  const lookups = repositories.map(lookUp);
  const found = await Promise.all(lookups);

  return found.every(Boolean);
}
