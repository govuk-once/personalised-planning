# shellcheck shell=bash

new_parts() {
  case "$1" in
    frontend) echo "the website" ;;
    everything) echo "the website, backend, agents and service graph" ;;
  esac
}

shared_parts() {
  case "$1" in
    frontend) echo "the backend, agents, service graph, firewall and password" ;;
    everything) echo "the firewall and password" ;;
  esac
}

took() {
  echo "$((SECONDS / 60)) min $((SECONDS % 60)) s"
}

summary_of() {
  local name="$2" kind="$3" commit="$4"

  case "$1" in
    ready)
      printf "### Preview \`%s\` is ready\n\n" "$name"
      printf -- "- New: %s\n" "$(new_parts "$kind")"
      printf -- "- From \`previews\`: %s\n" "$(shared_parts "$kind")"
      printf -- "- Commit \`%s\`, %s\n" "${commit:0:7}" "$(took)"
      ;;
    deleted) printf "### Preview \`%s\` was deleted\n" "$name" ;;
    absent) printf "### No preview to delete\n" ;;
    *) printf "### The preview failed: the log says why\n" ;;
  esac
}

summarise() {
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
    summary_of "$@" >> "$GITHUB_STEP_SUMMARY"
  fi
}
