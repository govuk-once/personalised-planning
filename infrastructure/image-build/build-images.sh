#!/usr/bin/env bash

set -euo pipefail

log_in() {
  aws ecr get-login-password --region "$AWS_DEFAULT_REGION" |
    docker login --username AWS --password-stdin "$REGISTRY"
}

pull_from_mirror() {
  local image="$1"
  local mirrored="$MIRROR/$image"

  if docker pull "$mirrored"; then
    docker tag "$mirrored" "$image"
  else
    echo "Not on the mirror: $image"
  fi
}

is_pushed() {
  local name="$1"

  aws ecr describe-images --repository-name "$name" \
    --image-ids "imageTag=$IMAGE_TAG" > /dev/null 2>&1
}

push_unless_there() {
  local repository="$1"
  local name="${repository#*/}"

  if is_pushed "$name"; then
    echo "$name already has $IMAGE_TAG"
    return
  fi

  docker push "$repository:$IMAGE_TAG"
}

read -r -a BASE <<< "$BASE_IMAGES"

log_in

for image in "${BASE[@]}"; do
  pull_from_mirror "$image"
done

docker build -f "$PLANNER_DOCKERFILE" -t "$PLANNER_REPOSITORY:$IMAGE_TAG" .
docker build -f "$CONVERSATION_DOCKERFILE" -t "$CONVERSATION_REPOSITORY:$IMAGE_TAG" .

push_unless_there "$PLANNER_REPOSITORY"
push_unless_there "$CONVERSATION_REPOSITORY"
